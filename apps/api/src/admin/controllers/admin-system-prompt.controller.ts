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

export class UpdateSystemPromptDto {
  @ApiProperty({
    description: 'The full system prompt text for the text chat interface.',
    example: 'You are Virtual Aroona. Answer questions about Aroona Vikram using only the provided context...',
  })
  @IsString()
  @IsNotEmpty()
  prompt: string;
}

@ApiTags('admin-system-prompt')
@ApiCookieAuth('aroona.sid')
@UseGuards(AdminAuthGuard)
@Controller('admin/system-prompt')
export class AdminSystemPromptController {
  constructor(private readonly db: DbService) {}

  @Get()
  @ApiOperation({
    summary: 'Get the chat system prompt',
    description: 'Returns the current system prompt used for text chat responses, along with its last-updated timestamp.',
  })
  @ApiResponse({
    status: 200,
    description: 'Current chat system prompt.',
    schema: { example: { prompt: 'You are Virtual Aroona...', updated_at: '2026-08-29T10:00:00.000Z' } },
  })
  @ApiResponse({ status: 401, description: 'Not authenticated.' })
  async get() {
    const result = await this.db.query<{ value: string; updated_at: string }>(
      `SELECT value, updated_at FROM settings WHERE key = 'system_prompt'`,
    );
    return {
      prompt: result.rows[0]?.value ?? '',
      updated_at: result.rows[0]?.updated_at ?? null,
    };
  }

  @Put()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Update the chat system prompt',
    description: 'Replaces the live chat system prompt. Changes take effect immediately on the next chat request — no restart required.',
  })
  @ApiBody({ type: UpdateSystemPromptDto })
  @ApiResponse({ status: 200, description: 'Prompt saved.', schema: { example: { ok: true } } })
  @ApiResponse({ status: 400, description: 'Prompt is empty.' })
  @ApiResponse({ status: 401, description: 'Not authenticated.' })
  async update(@Body() body: UpdateSystemPromptDto) {
    await this.db.query(
      `INSERT INTO settings (key, value, updated_at)
       VALUES ('system_prompt', $1, now())
       ON CONFLICT (key) DO UPDATE SET value = $1, updated_at = now()`,
      [body.prompt],
    );
    return { ok: true };
  }
}
