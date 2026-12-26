import { IsOptional, IsString, IsNotEmpty, IsUUID, MaxLength, IsArray, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class ConversationTurn {
  @ApiProperty({ description: 'The question asked in a previous turn', example: 'How many years of experience do you have?' })
  @IsString()
  @IsNotEmpty()
  question: string;

  @ApiProperty({ description: 'The answer given in a previous turn', example: 'I have over 5 years of experience in full-stack development.' })
  @IsString()
  @IsNotEmpty()
  answer: string;
}

export class ChatRequestDto {
  @ApiProperty({
    description: 'The question to ask Virtual Aroona. Answered using the RAG knowledge base.',
    example: 'What technologies does Aroona work with?',
    maxLength: 1000,
  })
  @IsString()
  @IsNotEmpty({ message: 'question must not be empty' })
  @MaxLength(1000, { message: 'question must be 1000 characters or fewer' })
  question: string;

  @ApiPropertyOptional({
    description: 'Session ID from a previous response. Omit on the first message of a new conversation — the backend will generate one and return it.',
    example: '550e8400-e29b-41d4-a716-446655440000',
    format: 'uuid',
  })
  @IsOptional()
  @IsString()
  @IsUUID('4', { message: 'sessionId must be a valid UUID v4 if provided' })
  sessionId?: string;

  @ApiPropertyOptional({
    description: 'Up to 6 previous Q&A turns for multi-turn conversation context. Improves retrieval accuracy for follow-up questions.',
    type: [ConversationTurn],
  })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ConversationTurn)
  conversationHistory?: ConversationTurn[];
}
