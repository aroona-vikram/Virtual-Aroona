import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Put,
  UseGuards,
} from '@nestjs/common';
import { IsNotEmpty, IsString } from 'class-validator';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiBody,
  ApiCookieAuth,
  ApiProperty,
} from '@nestjs/swagger';
import { AdminAuthGuard } from '../guards/admin-auth.guard';
import { DbService } from '../../shared/db.service';

export class UpdateVoiceSystemPromptDto {
  @ApiProperty({
    description: 'The full system prompt for the voice channel. Should be tuned for spoken, conversational responses — no markdown, short sentences, first person.',
    example: 'You are Aroona Vikram speaking in first person on a voice call. Keep answers to 1-2 natural spoken sentences...',
  })
  @IsString()
  @IsNotEmpty()
  prompt: string;
}

@ApiTags('admin-voice-system-prompt')
@Controller('admin/voice-system-prompt')
export class AdminVoiceSystemPromptController {
  constructor(private readonly db: DbService) {}

  /**
   * GET /admin/voice-system-prompt
   * No AdminAuthGuard — the Python voice service calls this on startup
   * and on TTL refresh (server-to-server, no admin session).
   */
  @Get()
  @ApiOperation({
    summary: 'Get the voice system prompt',
    description:
      'Returns the current system prompt used for voice responses. ' +
      'This endpoint is intentionally unauthenticated — the Python voice service fetches it on startup and refreshes it every 5 minutes. ' +
      'In production, this endpoint is only reachable server-to-server behind the reverse proxy.',
  })
  @ApiResponse({
    status: 200,
    description: 'Current voice system prompt.',
    schema: { example: { prompt: 'You are Aroona Vikram speaking in first person...', updated_at: '2026-08-29T10:00:00.000Z' } },
  })
  async get() {
    const result = await this.db.query<{ value: string; updated_at: string }>(
      `SELECT value, updated_at FROM settings WHERE key = 'voice_system_prompt'`,
    );
    return {
      prompt: result.rows[0]?.value ?? '',
      updated_at: result.rows[0]?.updated_at ?? null,
    };
  }

  @UseGuards(AdminAuthGuard)
  @Put()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Update the voice system prompt',
    description: 'Replaces the live voice system prompt. The voice service picks up the change within 5 minutes (TTL cache) without restart.',
  })
  @ApiCookieAuth('aroona.sid')
  @ApiBody({ type: UpdateVoiceSystemPromptDto })
  @ApiResponse({ status: 200, description: 'Prompt saved.', schema: { example: { ok: true } } })
  @ApiResponse({ status: 400, description: 'Prompt is empty.' })
  @ApiResponse({ status: 401, description: 'Not authenticated.' })
  async update(@Body() body: UpdateVoiceSystemPromptDto) {
    await this.db.query(
      `INSERT INTO settings (key, value, updated_at)
       VALUES ('voice_system_prompt', $1, now())
       ON CONFLICT (key) DO UPDATE SET value = $1, updated_at = now()`,
      [body.prompt],
    );
    return { ok: true };
  }
}
