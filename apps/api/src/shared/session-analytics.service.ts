import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DbService } from './db.service';

export interface SessionTurn {
  question: string;
  answer: string;
  created_at: string;
}

export interface SessionAnalytics {
  session_id: string;
  source: 'voice' | 'chat';
  summary: string;
  caller_intent: string;
  topics: string[];
  interest_areas: string[];
  sentiment: string;
  outcome: string;
  turn_count: number;
  session_duration_seconds: number;
}

@Injectable()
export class SessionAnalyticsService {
  private readonly logger = new Logger(SessionAnalyticsService.name);

  constructor(
    private readonly db: DbService,
    private readonly config: ConfigService,
  ) {}

  /**
   * Analyze a session and store results in session_analytics table
   * Works for both voice and chat sessions by normalizing the data source
   */
  async analyzeSession(sessionId: string, source: 'voice' | 'chat'): Promise<void> {
    try {
      // Check if session already has analytics to avoid duplicate work
      const existingAnalysis = await this.db.query(
        'SELECT id FROM session_analytics WHERE session_id = $1',
        [sessionId]
      );

      if (existingAnalysis.rows.length > 0) {
        this.logger.debug(`Session ${sessionId} already has analytics, skipping`);
        return;
      }

      // Fetch turns from appropriate table based on source
      const turns = await this.fetchSessionTurns(sessionId, source);
      
      if (turns.length === 0) {
        this.logger.warn(`No turns found for session ${sessionId} (source: ${source})`);
        return;
      }

      // Calculate session duration
      const sessionDuration = this.calculateSessionDuration(turns);

      // Generate LLM analysis
      const analysis = await this.generateAnalysis(turns, source);

      // Store results
      await this.storeAnalysis(sessionId, source, analysis, turns.length, sessionDuration);

      this.logger.log(`Session analysis completed for ${sessionId} (${source}): ${turns.length} turns, ${analysis.topics.length} topics`);

    } catch (error) {
      this.logger.error(`Failed to analyze session ${sessionId}:`, error);
      // Don't throw - analytics should never block other operations
    }
  }

  /**
   * Fetch session turns from the appropriate table based on source
   */
  private async fetchSessionTurns(sessionId: string, source: 'voice' | 'chat'): Promise<SessionTurn[]> {
    if (source === 'voice') {
      const result = await this.db.query<{
        question: string;
        answer: string;
        created_at: string;
      }>(
        'SELECT question, answer, created_at FROM voice_turns WHERE session_id = $1 ORDER BY created_at ASC',
        [sessionId]
      );
      return result.rows;
    } else {
      const result = await this.db.query<{
        question: string;
        answer: string;
        created_at: string;
      }>(
        'SELECT question, answer, created_at FROM conversations WHERE session_id = $1 ORDER BY created_at ASC',
        [sessionId]
      );
      return result.rows;
    }
  }

  /**
   * Calculate session duration from first to last turn
   */
  private calculateSessionDuration(turns: SessionTurn[]): number {
    if (turns.length === 0) return 0;
    
    const firstTurn = new Date(turns[0].created_at);
    const lastTurn = new Date(turns[turns.length - 1].created_at);
    
    return Math.max(0, Math.floor((lastTurn.getTime() - firstTurn.getTime()) / 1000));
  }

  /**
   * Generate LLM analysis of the session
   */
  private async generateAnalysis(turns: SessionTurn[], source: 'voice' | 'chat'): Promise<Omit<SessionAnalytics, 'session_id' | 'source' | 'turn_count' | 'session_duration_seconds'>> {
    const conversation = turns
      .map(turn => `Human: ${turn.question}\nAroona: ${turn.answer}`)
      .join('\n\n');

    const analysisPrompt = this.buildAnalysisPrompt(conversation, source);

    try {
      const response = await this.callLLMForAnalysis(analysisPrompt);
      return this.parseAnalysisResponse(response);
    } catch (error) {
      this.logger.error('LLM analysis failed, using fallback', error);
      return this.generateFallbackAnalysis(turns, source);
    }
  }

  /**
   * Build the analysis prompt for the LLM
   */
  private buildAnalysisPrompt(conversation: string, source: 'voice' | 'chat'): string {
    const channel = source === 'voice' ? 'voice call' : 'text chat';
    
    return `Analyze this ${channel} conversation with Virtual Aroona (an AI representing software engineer Aroona Vikram). Provide a JSON response with the following fields:

{
  "summary": "Brief 1-2 sentence summary of what was discussed",
  "caller_intent": "Primary reason the person initiated contact (e.g., 'recruiting_inquiry', 'technical_discussion', 'career_advice', 'project_collaboration', 'general_interest')",
  "topics": ["array", "of", "key", "topics", "discussed"],
  "interest_areas": ["specific", "technical", "or", "business", "areas", "of", "interest"],
  "sentiment": "overall_conversational_tone (e.g., 'professional', 'curious', 'enthusiastic', 'skeptical', 'casual')",
  "outcome": "session_result (e.g., 'information_provided', 'contact_requested', 'follow_up_needed', 'conversation_ended', 'technical_deep_dive')"
}

Guidelines:
- Keep analysis factual and based only on the conversation content
- Topics should be specific (e.g., "React development", "AI automation") not generic ("technology")
- Sentiment describes the conversational tone, not personal judgment about the caller
- Interest areas should reflect what the caller seemed most engaged with
- Caller intent should be the primary motivation that emerges from the questions asked

Conversation:
${conversation}

Respond with valid JSON only:`;
  }

  /**
   * Call LLM for analysis
   */
  private async callLLMForAnalysis(prompt: string): Promise<string> {
    const model = this.config.get<string>('OPENROUTER_MODEL', 'deepseek/deepseek-chat');
    const apiKey = this.config.getOrThrow<string>('OPENROUTER_API_KEY');

    const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        messages: [
          { role: 'system', content: 'You are an expert conversation analyst. Always respond with valid JSON.' },
          { role: 'user', content: prompt }
        ],
        max_tokens: 800,
        temperature: 0.3,
      }),
    });

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`OpenRouter API error (${response.status}): ${errorText}`);
    }

    const data = await response.json();
    const content = data.choices?.[0]?.message?.content;
    
    if (!content) {
      throw new Error('Empty response from OpenRouter API');
    }

    return content;
  }

  /**
   * Parse the LLM response into structured analytics
   */
  private parseAnalysisResponse(response: string): Omit<SessionAnalytics, 'session_id' | 'source' | 'turn_count' | 'session_duration_seconds'> {
    try {
      // Try to extract JSON from the response
      const jsonMatch = response.match(/\{[\s\S]*\}/);
      const jsonStr = jsonMatch ? jsonMatch[0] : response;
      
      const parsed = JSON.parse(jsonStr);

      return {
        summary: this.sanitizeString(parsed.summary) || 'Conversation with Aroona about professional background',
        caller_intent: this.sanitizeString(parsed.caller_intent) || 'general_interest',
        topics: Array.isArray(parsed.topics) ? parsed.topics.map(t => this.sanitizeString(t)).filter(Boolean) : [],
        interest_areas: Array.isArray(parsed.interest_areas) ? parsed.interest_areas.map(a => this.sanitizeString(a)).filter(Boolean) : [],
        sentiment: this.sanitizeString(parsed.sentiment) || 'professional',
        outcome: this.sanitizeString(parsed.outcome) || 'information_provided',
      };
    } catch (error) {
      this.logger.warn('Failed to parse analysis response, using fallback', error);
      throw error; // Re-throw to trigger fallback analysis
    }
  }

  /**
   * Generate fallback analysis when LLM fails
   */
  private generateFallbackAnalysis(turns: SessionTurn[], source: 'voice' | 'chat'): Omit<SessionAnalytics, 'session_id' | 'source' | 'turn_count' | 'session_duration_seconds'> {
    const channel = source === 'voice' ? 'voice call' : 'text chat';
    
    // Simple keyword-based topic extraction
    const allText = turns.map(t => `${t.question} ${t.answer}`).join(' ').toLowerCase();
    const topics: string[] = [];
    
    const topicKeywords = {
      'AI and Machine Learning': ['ai', 'artificial intelligence', 'machine learning', 'ml', 'automation'],
      'React Development': ['react', 'javascript', 'frontend', 'typescript'],
      'Backend Development': ['backend', 'api', 'database', 'server', 'nestjs'],
      'Career Experience': ['experience', 'work', 'job', 'career', 'years'],
      'Technical Skills': ['skills', 'technologies', 'programming', 'development'],
    };

    for (const [topic, keywords] of Object.entries(topicKeywords)) {
      if (keywords.some(keyword => allText.includes(keyword))) {
        topics.push(topic);
      }
    }

    return {
      summary: `${turns.length}-turn ${channel} conversation about Aroona's professional background`,
      caller_intent: 'general_interest',
      topics: topics.length > 0 ? topics : ['Professional Background'],
      interest_areas: topics.slice(0, 3), // Use first few topics as interest areas
      sentiment: 'professional',
      outcome: 'information_provided',
    };
  }

  /**
   * Store analysis results in database
   */
  private async storeAnalysis(
    sessionId: string,
    source: 'voice' | 'chat',
    analysis: Omit<SessionAnalytics, 'session_id' | 'source' | 'turn_count' | 'session_duration_seconds'>,
    turnCount: number,
    sessionDurationSeconds: number
  ): Promise<void> {
    await this.db.query(
      `INSERT INTO session_analytics 
       (session_id, source, summary, caller_intent, topics, interest_areas, sentiment, outcome, turn_count, session_duration_seconds)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [
        sessionId,
        source,
        analysis.summary,
        analysis.caller_intent,
        JSON.stringify(analysis.topics),
        JSON.stringify(analysis.interest_areas),
        analysis.sentiment,
        analysis.outcome,
        turnCount,
        sessionDurationSeconds,
      ]
    );
  }

  /**
   * Find stale sessions that need analysis
   */
  async findStaleSessionsForAnalysis(): Promise<{ session_id: string; source: 'voice' | 'chat' }[]> {
    try {
      // Check if DB is initialized
      if (!this.db) {
        this.logger.warn('Database service not initialized yet');
        return [];
      }
      
      const inactivityMinutes = this.config.get<number>('SESSION_INACTIVITY_THRESHOLD_MINUTES', 30);
      const cutoffTime = new Date(Date.now() - inactivityMinutes * 60 * 1000).toISOString();

    // Find chat sessions that are stale
    const staleChatSessions = await this.db.query<{ session_id: string }>(
      `SELECT DISTINCT c.session_id
       FROM conversations c
       LEFT JOIN session_analytics sa ON c.session_id = sa.session_id
       WHERE sa.session_id IS NULL
         AND c.created_at < $1
         AND EXISTS (
           SELECT 1 FROM conversations c2 
           WHERE c2.session_id = c.session_id 
           AND c2.created_at >= $1 - INTERVAL '24 hours'
         )`,
      [cutoffTime]
    );

    // Find voice sessions that are stale
    const staleVoiceSessions = await this.db.query<{ session_id: string }>(
      `SELECT DISTINCT vt.session_id
       FROM voice_turns vt
       LEFT JOIN session_analytics sa ON vt.session_id = sa.session_id
       WHERE sa.session_id IS NULL
         AND vt.created_at < $1
         AND EXISTS (
           SELECT 1 FROM voice_turns vt2 
           WHERE vt2.session_id = vt.session_id 
           AND vt2.created_at >= $1 - INTERVAL '24 hours'
         )`,
      [cutoffTime]
    );

    const results = [
      ...staleChatSessions.rows.map(row => ({ session_id: row.session_id, source: 'chat' as const })),
      ...staleVoiceSessions.rows.map(row => ({ session_id: row.session_id, source: 'voice' as const })),
    ];

    if (results.length > 0) {
      this.logger.log(`Found ${results.length} stale sessions for analysis`);
    }

    return results;
    } catch (error) {
      this.logger.error('Error finding stale sessions:', error);
      return [];
    }
  }

  /**
   * Sanitize string input to prevent injection and ensure reasonable length
   */
  private sanitizeString(input: any): string {
    if (typeof input !== 'string') return '';
    return input.trim().slice(0, 500); // Reasonable length limit
  }
}