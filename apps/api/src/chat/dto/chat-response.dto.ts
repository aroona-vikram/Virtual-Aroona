import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class ChatResponseDto {
  @ApiProperty({
    description: 'The RAG-grounded answer generated from the knowledge base.',
    example: "I've been working professionally for over 5 years, primarily in full-stack development with a focus on AI automation.",
  })
  answer: string;

  @ApiProperty({
    description: 'Document titles from the knowledge base that were used to generate this answer.',
    type: [String],
    example: ['Professional Identity', 'Technical Skills'],
  })
  sources: string[];

  @ApiProperty({
    description: 'Session UUID — persist this client-side and send it back in `sessionId` on all subsequent requests to maintain conversation history.',
    example: '550e8400-e29b-41d4-a716-446655440000',
    format: 'uuid',
  })
  sessionId: string;

  @ApiProperty({
    description: 'True when the system detected low retrieval confidence (top similarity < 0.4) or an explicit user request for human contact. When true, show the handoff form.',
    example: false,
  })
  needsHandoff: boolean;

  @ApiPropertyOptional({
    description: "Reason for the handoff trigger. `'low_confidence'` means the knowledge base didn't have a confident answer; `'user_requested'` means the user explicitly asked to contact Aroona.",
    enum: ['low_confidence', 'user_requested'],
    nullable: true,
    example: null,
  })
  handoffReason: string | null;
}
