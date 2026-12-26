import { Body, Controller, Headers, HttpCode, HttpStatus, Post } from '@nestjs/common';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiHeader,
  ApiBody,
} from '@nestjs/swagger';
import { ChatService } from './chat.service';
import { ChatRequestDto } from './dto/chat-request.dto';
import { ChatResponseDto } from './dto/chat-response.dto';

@ApiTags('chat')
@Controller('chat')
export class ChatController {
  constructor(private readonly chatService: ChatService) {}

  @Post()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Ask Virtual Aroona a question',
    description:
      'RAG-powered endpoint used by both the text chat UI and the voice service. ' +
      'Embeds the question locally, performs pgvector cosine search, re-ranks chunks, ' +
      'and generates a grounded answer via OpenRouter. ' +
      'Pass `sessionId` from a previous response to enable multi-turn conversation history.',
  })
  @ApiBody({ type: ChatRequestDto })
  @ApiHeader({
    name: 'x-voice-system-prompt',
    description:
      'Voice service only — supplies a custom system prompt for the voice channel. ' +
      'When present, marks the request as a voice call and uses OPENROUTER_VOICE_MODEL.',
    required: false,
  })
  @ApiHeader({
    name: 'x-source',
    description: "Set to `'voice'` by the voice service to route to the voice model without supplying a custom prompt.",
    required: false,
  })
  @ApiResponse({ status: 200, description: 'Grounded answer with sources and session metadata.', type: ChatResponseDto })
  @ApiResponse({ status: 400, description: 'Validation error — question missing, too long, or sessionId not a valid UUID.' })
  @ApiResponse({ status: 500, description: 'Embedding or LLM call failed.' })
  async ask(
    @Body() body: ChatRequestDto,
    @Headers('x-voice-system-prompt') voiceSystemPrompt?: string,
    @Headers('x-source') sourceHeader?: string,
  ): Promise<ChatResponseDto> {
    const isVoice = Boolean(
      voiceSystemPrompt || (sourceHeader && sourceHeader.toLowerCase() === 'voice'),
    );
    return this.chatService.ask(
      body.question,
      body.sessionId,
      voiceSystemPrompt || undefined,
      isVoice,
      body.conversationHistory,
    );
  }
}
