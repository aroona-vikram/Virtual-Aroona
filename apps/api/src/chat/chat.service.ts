import {
  Injectable,
  InternalServerErrorException,
  Logger,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'crypto';
import { DbService } from '../shared/db.service';
import { EmbeddingService } from '../shared/embedding.service';
import { ChatResponseDto } from './dto/chat-response.dto';
import { LOW_CONFIDENCE_THRESHOLD, HANDOFF_PHRASES } from '../shared/constants';

export interface KnowledgeChunk {
  doc_title: string;
  content: string;
  similarity: number;
}

@Injectable()
export class ChatService {
  private readonly logger = new Logger(ChatService.name);

  constructor(
    private readonly config: ConfigService,
    private readonly db: DbService,
    private readonly embedding: EmbeddingService,
  ) {}

  async ask(
    question: string,
    sessionId?: string,
    systemPromptOverride?: string,
    isVoice = false,
    conversationHistory?: Array<{question: string; answer: string}>,
  ): Promise<ChatResponseDto> {
    const resolvedSessionId =
      sessionId && sessionId.trim() ? sessionId.trim() : randomUUID();

    const { answer, chunks } = await this.runRag(
      question, 
      systemPromptOverride, 
      isVoice, 
      conversationHistory
    );
    const sources = [...new Set(chunks.map((c) => c.doc_title))];

    // Determine whether to trigger a handoff
    const topSimilarity = chunks.length > 0 ? Number(chunks[0].similarity) : 1;
    const isLowConfidence = topSimilarity < LOW_CONFIDENCE_THRESHOLD;
    const isUserRequested = this.detectHandoffIntent(question);

    const needsHandoff = isLowConfidence || isUserRequested;
    const handoffReason: string | null = isUserRequested
      ? 'user_requested'
      : isLowConfidence
        ? 'low_confidence'
        : null;

    // Fire-and-forget logging — only log text chats to conversations table (voice logs to voice_turns via /voice/log-turn)
    if (!isVoice && !systemPromptOverride) {
      this.logConversation(resolvedSessionId, question, answer, sources, chunks).catch(
        (err) => this.logger.error('Failed to log conversation', err),
      );
    }

    return { answer, sources, sessionId: resolvedSessionId, needsHandoff, handoffReason };
  }

  /**
   * Core RAG pipeline — shared by the public /chat endpoint and the admin playground.
   * An optional systemPromptOverride lets the voice service supply its own prompt
   * while still using the same knowledge base (pgvector chunks).
   * Returns the generated answer and raw retrieved chunks with similarity scores.
   */
  async runRag(
    question: string,
    systemPromptOverride?: string,
    isVoice = false,
    conversationHistory?: Array<{question: string; answer: string}>,
  ): Promise<{ answer: string; chunks: KnowledgeChunk[] }> {    
    // Step 1: Query normalization - Enhanced query with conversation history for better context
    let enhancedQuery = question;
    if (conversationHistory && conversationHistory.length > 0) {
      const recentContext = conversationHistory
        .slice(-2) // Use last 2 turns for context
        .map(turn => `Previous Q: ${turn.question}\nPrevious A: ${turn.answer}`)
        .join('\n');
      enhancedQuery = `${recentContext}\n\nCurrent question: ${question}`;
    }

    // Step 2: Embedding
    let queryEmbedding: number[];
    try {
      queryEmbedding = await this.embedding.embedQuery(enhancedQuery);
    } catch (err) {
      this.logger.error('Embedding failed', err);
      throw new InternalServerErrorException(
        'Failed to generate question embedding. Please try again.',
      );
    }

    // Step 3: pgvector cosine search - Get top 5 candidates
    let candidateChunks: KnowledgeChunk[];
    try {
      candidateChunks = await this.retrieveTopChunks(queryEmbedding, 5);
    } catch (err) {
      this.logger.error('Database retrieval failed', err);
      throw new InternalServerErrorException(
        'Failed to retrieve knowledge from the database. Please try again.',
      );
    }

    // Step 4: Metadata / relevance filtering & Step 5: Select best 3
    const chunks = await this.filterAndRankChunks(candidateChunks, question, isVoice);

    const systemPrompt = systemPromptOverride?.trim()
      ? systemPromptOverride.trim()
      : await this.getSystemPrompt();

    // Unified token budget — text and voice calls previously branched here
    // with identical values; kept explicit and identical on purpose.
    const maxTokens = 400;

    let answer: string;
    try {
      answer = await this.callOpenRouter(question, chunks, systemPrompt, maxTokens, isVoice);
    } catch (err) {
      this.logger.error('OpenRouter call failed', err);
      throw new InternalServerErrorException(
        'Failed to generate answer from the AI model. Please try again.',
      );
    }

    return { answer, chunks };
  }

  /**
   * Keyword-based handoff intent detection.
   * Simple and fast — good enough for this use case without needing an NLP model.
   */
  private detectHandoffIntent(question: string): boolean {
    const lower = question.toLowerCase();
    return HANDOFF_PHRASES.some((phrase) => lower.includes(phrase));
  }

  private async logConversation(
    sessionId: string,
    question: string,
    answer: string,
    sources: string[],
    chunks: KnowledgeChunk[],
  ): Promise<void> {
    const similarityScores = chunks.map((c) => ({
      doc_title: c.doc_title,
      similarity: Number(c.similarity),
    }));

    await this.db.query(
      `INSERT INTO conversations
         (session_id, question, answer, sources, retrieved_similarity_scores)
       VALUES ($1, $2, $3, $4, $5)`,
      [
        sessionId,
        question,
        answer,
        JSON.stringify(sources),
        JSON.stringify(similarityScores),
      ],
    );
  }

  private async getSystemPrompt(): Promise<string> {
    try {
      const result = await this.db.query<{ value: string }>(
        `SELECT value FROM settings WHERE key = 'system_prompt'`,
      );
      return result.rows[0]?.value ?? '';
    } catch {
      this.logger.warn('Could not read system prompt from DB — using empty string');
      return '';
    }
  }

  private async retrieveTopChunks(
    queryEmbedding: number[],
    topK: number,
  ): Promise<KnowledgeChunk[]> {
    const result = await this.db.query<KnowledgeChunk>(
      `SELECT doc_title, content, 1 - (embedding <=> $1::vector) AS similarity
       FROM knowledge_chunks
       ORDER BY embedding <=> $1::vector
       LIMIT $2`,
      [JSON.stringify(queryEmbedding), topK],
    );
    return result.rows;
  }

  /**
   * Step 4 & 5: Metadata/relevance filtering and intelligent chunk selection
   * This method implements sophisticated filtering logic beyond just cosine similarity
   */
  private async filterAndRankChunks(
    candidates: KnowledgeChunk[],
    question: string,
    isVoice: boolean,
  ): Promise<KnowledgeChunk[]> {
    const questionLower = question.toLowerCase();
    
    // Define relevance scoring criteria
    const scoredChunks = candidates.map(chunk => {
      let relevanceScore = chunk.similarity; // Base similarity score
      
      // Keyword matching boost
      const titleWords = chunk.doc_title.toLowerCase().split(' ');
      const contentWords = chunk.content.toLowerCase();
      
      // Boost for title keyword matches (stronger signal)
      if (titleWords.some(word => questionLower.includes(word) || word.includes(questionLower.split(' ')[0]))) {
        relevanceScore += 0.1;
      }
      
      // Context-specific boosting based on question type
      if (questionLower.includes('experience') || questionLower.includes('years')) {
        if (chunk.doc_title.includes('Professional Identity') || 
            chunk.doc_title.includes('Role at') ||
            contentWords.includes('experience') || 
            contentWords.includes('years')) {
          relevanceScore += 0.15;
        }
      }
      
      if (questionLower.includes('skill') || questionLower.includes('technology')) {
        if (chunk.doc_title.includes('Technical Skills') || 
            chunk.doc_title.includes('Frontend') || 
            chunk.doc_title.includes('Backend') ||
            contentWords.includes('react') || 
            contentWords.includes('typescript') ||
            contentWords.includes('node.js')) {
          relevanceScore += 0.12;
        }
      }
      
      if (questionLower.includes('project') || questionLower.includes('work')) {
        if (chunk.doc_title.includes('WorkStack') || 
            chunk.doc_title.includes('Role at') || 
            chunk.doc_title.includes('Conversational AI') ||
            contentWords.includes('project') || 
            contentWords.includes('development')) {
          relevanceScore += 0.12;
        }
      }
      
      // Voice-specific adjustments
      if (isVoice) {
        // Prefer chunks with concrete, specific information for voice responses
        if (chunk.content.length < 500 && 
            (contentWords.includes('concrete') || 
             contentWords.includes('specific') || 
             /\d+/.test(chunk.content))) { // Contains numbers
          relevanceScore += 0.08;
        }
        
        // Slightly demote very long chunks for voice
        if (chunk.content.length > 800) {
          relevanceScore -= 0.05;
        }
      }
      
      // Diversity penalty: slightly reduce score for very similar chunks
      const similarChunks = candidates.filter(other => 
        other !== chunk && 
        other.doc_title.split(' ').some(word => 
          chunk.doc_title.toLowerCase().includes(word.toLowerCase())
        )
      );
      if (similarChunks.length > 1) {
        relevanceScore -= 0.03;
      }
      
      return {
        ...chunk,
        relevanceScore,
        originalSimilarity: chunk.similarity
      };
    });
    
    // Sort by relevance score and take top 3
    const selectedChunks = scoredChunks
      .sort((a, b) => b.relevanceScore - a.relevanceScore)
      .slice(0, 3)
      .map(chunk => ({
        doc_title: chunk.doc_title,
        content: chunk.content,
        similarity: chunk.originalSimilarity // Keep original similarity for compatibility
      }));
    
    // Log the filtering decision for debugging
    this.logger.debug(`Filtered ${candidates.length} candidates to ${selectedChunks.length} chunks for question: "${question}"`);
    
    return selectedChunks;
  }

  private async callOpenRouter(
    question: string,
    contextChunks: KnowledgeChunk[],
    systemPrompt: string,
    maxTokens = 400,
    isVoice = false,
  ): Promise<string> {
    const context = contextChunks
      .map((c) => `[${c.doc_title}]\n${c.content}`)
      .join('\n\n---\n\n');

    // Use non-reasoning models for voice to prevent chain-of-thought leaks
    const model = isVoice 
      ? this.config.get<string>('OPENROUTER_VOICE_MODEL', 'meta-llama/llama-3.1-8b-instruct:free')
      : this.config.get<string>('OPENROUTER_MODEL', 'deepseek/deepseek-chat');

    // Add extra constraints for voice to prevent hallucination, but allow reasonable inference
    const finalSystemPrompt = isVoice 
      ? `${systemPrompt}\n\nFor voice responses: Answer naturally based on the provided context. You can make reasonable connections and inferences from the context (like calculating duration from dates). Only say you don't have information if the context truly provides no relevant details to answer the question.`
      : systemPrompt;

    const requestBody: any = {
      model: model,
      messages: [
        { role: 'system', content: finalSystemPrompt },
        {
          role: 'user',
          content: `Context:\n${context}\n\nQuestion: ${question}`,
        },
      ],
      max_tokens: maxTokens,
      temperature: isVoice ? 0.7 : 0.7, // Slightly higher temperature for voice to allow reasonable inference
    };

    // Explicitly exclude reasoning for voice paths to prevent chain-of-thought leaks
    // if (isVoice) {
    //   requestBody.reasoning = { exclude: true };
    // }

    const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.config.getOrThrow<string>('OPENROUTER_API_KEY')}`,
      },
      body: JSON.stringify(requestBody),
    });

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`OpenRouter request failed (${res.status}): ${errText}`);
    }

    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };

    let rawResponse = data.choices?.[0]?.message?.content ?? '[No response returned]';

    // Defensive stripping of leaked reasoning blocks, even with exclude: true
    rawResponse = this.stripLeakedReasoning(rawResponse);

    // If stripping reasoning leaves empty response, use fallback
    if (!rawResponse.trim() || rawResponse === '[No response returned]') {
      return isVoice 
        ? "I don't have those specific details in my knowledge base. Please contact me directly for that information."
        : "I don't have enough information to answer that question accurately.";
    }

    return rawResponse;
  }

  /**
   * Defensive removal of leaked reasoning blocks from LLM responses
   * Handles various reasoning wrapper formats that might leak through
   */
  private stripLeakedReasoning(text: string): string {
    let cleaned = text;

    // Remove <think>...</think> blocks (common reasoning wrapper)
    cleaned = cleaned.replace(/<think>.*?<\/think>/gs, '').trim();

    // Remove <reasoning>...</reasoning> blocks
    cleaned = cleaned.replace(/<reasoning>.*?<\/reasoning>/gs, '').trim();

    // Remove blocks starting with reasoning indicators
    cleaned = cleaned.replace(/^(Let me think|I need to|First,?\s+(let me|I'll|we)|So\s+we\s+need)/gmi, '');

    // Remove internal reasoning phrases that sometimes leak
    const reasoningPatterns = [
      /^(Looking at the context|Based on the provided context|From the context provided)/gmi,
      /^(The context (says|indicates|shows|mentions))/gmi,
      /^(We need to|Let's|I should)/gmi,
    ];

    for (const pattern of reasoningPatterns) {
      cleaned = cleaned.replace(pattern, '');
    }

    // Clean up any resulting empty lines or extra whitespace
    cleaned = cleaned.replace(/^\s*\n+/gm, '').trim();

    return cleaned;
  }
}
