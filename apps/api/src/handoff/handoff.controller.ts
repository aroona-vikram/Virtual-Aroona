import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
} from '@nestjs/common';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiBody,
  ApiProperty,
  ApiPropertyOptional,
} from '@nestjs/swagger';
import {
  IsEmail,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';
import { DbService } from '../shared/db.service';

export class CreateHandoffDto {
  @ApiProperty({
    description: 'Session ID of the conversation that triggered the handoff.',
    format: 'uuid',
    example: '550e8400-e29b-41d4-a716-446655440000',
  })
  @IsString()
  @IsUUID('4')
  sessionId: string;

  @ApiProperty({
    description: 'What caused the handoff.',
    enum: ['low_confidence', 'user_requested', 'proactive'],
    example: 'user_requested',
  })
  @IsString()
  @IsIn(['low_confidence', 'user_requested', 'proactive'])
  triggerReason: string;

  @ApiProperty({
    description: 'The exact question or statement that triggered the handoff.',
    maxLength: 1000,
    example: 'Can I speak to Aroona directly?',
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(1000)
  triggeringQuestion: string;

  @ApiProperty({
    description: "Contact's full name.",
    maxLength: 200,
    example: 'Jane Smith',
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  name: string;

  @ApiProperty({
    description: "Contact's email address.",
    maxLength: 320,
    example: 'jane.smith@company.com',
  })
  @IsEmail({}, { message: 'Please enter a valid email address' })
  @MaxLength(320)
  email: string;

  @ApiPropertyOptional({
    description: 'Optional message or context from the visitor.',
    maxLength: 2000,
    example: "I'm interested in discussing a senior engineer role.",
  })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  message?: string;
}

@ApiTags('handoff')
@Controller('handoff')
export class HandoffController {
  constructor(private readonly db: DbService) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: 'Submit a human follow-up request',
    description:
      "Stores the visitor's contact details so Aroona can follow up directly. " +
      'Triggered automatically by the chat UI when `needsHandoff` is true, ' +
      'or manually when the user clicks the contact button.',
  })
  @ApiBody({ type: CreateHandoffDto })
  @ApiResponse({ status: 201, description: 'Handoff request created successfully.', schema: { example: { ok: true } } })
  @ApiResponse({ status: 400, description: 'Validation error — invalid email, missing fields, or bad trigger reason.' })
  async create(@Body() body: CreateHandoffDto) {
    await this.db.query(
      `INSERT INTO handoff_requests
         (session_id, trigger_reason, triggering_question, contact_name, contact_email, message)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [
        body.sessionId,
        body.triggerReason,
        body.triggeringQuestion,
        body.name,
        body.email,
        body.message ?? null,
      ],
    );
    return { ok: true };
  }
}
