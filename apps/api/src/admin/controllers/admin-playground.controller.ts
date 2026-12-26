import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  UseGuards,
} from '@nestjs/common';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiBody,
  ApiCookieAuth,
  ApiProperty,
} from '@nestjs/swagger';
import { AdminAuthGuard } from '../guards/admin-auth.guard';
import { ChatService } from '../../chat/chat.service';

export class PlaygroundRequestDto {
  @ApiProperty({
    description: 'Question to test against the RAG pipeline.',
    maxLength: 1000,
    example: 'What JavaScript frameworks does Aroona know?',
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(1000)
  question: string;
}

@ApiTags('admin-playground')
@ApiCookieAuth('aroona.sid')
@UseGuards(AdminAuthGuard)
@Controller('admin/playground')
export class AdminPlaygroundController {
  constructor(private readonly chatService: ChatService) {}

  @Post('chat')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Test RAG retrieval',
    description:
      'Runs the full RAG pipeline and returns the answer alongside every retrieved chunk with its similarity score and content preview. ' +
      'Useful for debugging retrieval quality — you can see exactly which knowledge chunks were used and how relevant they were.',
  })
  @ApiBody({ type: PlaygroundRequestDto })
  @ApiResponse({
    status: 200,
    description: 'Answer and raw retrieval results.',
    schema: {
      example: {
        answer: "I've been working with React and TypeScript for about 4 years...",
        sources: ['Technical Skills', 'Frontend Experience'],
        chunks: [
          {
            doc_title: 'Technical Skills',
            similarity: '0.8734',
            preview: 'Aroona has 4 years of experience with React, TypeScript...',
            content: 'Full chunk content here...',
          },
        ],
      },
    },
  })
  @ApiResponse({ status: 400, description: 'Question is empty or too long.' })
  @ApiResponse({ status: 401, description: 'Not authenticated.' })
  async chat(@Body() body: PlaygroundRequestDto) {
    const { answer, chunks } = await this.chatService.runRag(body.question);
    return {
      answer,
      sources: [...new Set(chunks.map((c) => c.doc_title))],
      chunks: chunks.map((c) => ({
        doc_title: c.doc_title,
        similarity: Number(c.similarity).toFixed(4),
        preview: c.content.slice(0, 300) + (c.content.length > 300 ? '…' : ''),
        content: c.content,
      })),
    };
  }
}
