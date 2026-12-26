import {
  Controller,
  DefaultValuePipe,
  Get,
  Param,
  ParseIntPipe,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiQuery,
  ApiParam,
  ApiCookieAuth,
} from '@nestjs/swagger';
import { AdminAuthGuard } from '../guards/admin-auth.guard';
import { DbService } from '../../shared/db.service';
import { LOW_CONFIDENCE_THRESHOLD } from '../../shared/constants';

interface ConversationRow {
  id: number;
  session_id: string;
  question: string;
  answer: string;
  sources: string[];
  retrieved_similarity_scores: Array<{ doc_title: string; similarity: number }>;
  created_at: string;
}

@ApiTags('admin-analytics')
@ApiCookieAuth('aroona.sid')
@UseGuards(AdminAuthGuard)
@Controller('admin/analytics')
export class AdminAnalyticsController {
  constructor(private readonly db: DbService) {}

  @Get('summary')
  @ApiOperation({
    summary: 'Chat analytics summary',
    description: 'Returns total conversations, unique sessions, and rolling 7-day and 30-day counts across all text-chat sessions.',
  })
  @ApiResponse({
    status: 200,
    description: 'Aggregate chat analytics.',
    schema: {
      example: {
        totalConversations: 248,
        uniqueSessions: 91,
        last7Days: 18,
        last30Days: 72,
      },
    },
  })
  @ApiResponse({ status: 401, description: 'Not authenticated — call POST /admin/login first.' })
  async summary() {
    const result = await this.db.query<{
      total_conversations: string;
      unique_sessions: string;
      last_7_days: string;
      last_30_days: string;
    }>(`
      SELECT
        COUNT(*)                                                          AS total_conversations,
        COUNT(DISTINCT session_id)                                        AS unique_sessions,
        COUNT(*) FILTER (WHERE created_at >= now() - INTERVAL '7 days')  AS last_7_days,
        COUNT(*) FILTER (WHERE created_at >= now() - INTERVAL '30 days') AS last_30_days
      FROM conversations
    `);

    const row = result.rows[0];
    return {
      totalConversations: parseInt(row.total_conversations, 10),
      uniqueSessions:     parseInt(row.unique_sessions, 10),
      last7Days:          parseInt(row.last_7_days, 10),
      last30Days:         parseInt(row.last_30_days, 10),
    };
  }

  @Get('conversations')
  @ApiOperation({
    summary: 'Paginated chat sessions',
    description:
      'Returns one row per unique session ID showing the first question asked, total message count, minimum retrieval similarity seen, and the timestamp of the most recent message.',
  })
  @ApiQuery({ name: 'page', required: false, type: Number, example: 1 })
  @ApiQuery({ name: 'limit', required: false, type: Number, example: 20, description: 'Max 100.' })
  @ApiResponse({
    status: 200,
    description: 'Paginated session list.',
    schema: {
      example: {
        total: 91,
        page: 1,
        limit: 20,
        sessions: [
          {
            session_id: '550e8400-e29b-41d4-a716-446655440000',
            first_question: 'What technologies does Aroona work with?',
            message_count: 4,
            min_similarity: 0.72,
            last_activity: '2026-08-29T10:00:00.000Z',
          },
        ],
      },
    },
  })
  @ApiResponse({ status: 401, description: 'Not authenticated.' })
  async conversations(
    @Query('page',  new DefaultValuePipe(1),  ParseIntPipe) page:  number,
    @Query('limit', new DefaultValuePipe(20), ParseIntPipe) limit: number,
  ) {
    const safeLimit = Math.min(limit, 100);
    const offset = (page - 1) * safeLimit;

    const [rows, countResult] = await Promise.all([
      this.db.query<{
        session_id: string;
        first_question: string;
        message_count: string;
        min_similarity: string | null;
        last_activity: string;
      }>(`
        WITH first_msgs AS (
          SELECT DISTINCT ON (session_id)
            session_id,
            question AS first_question
          FROM conversations
          ORDER BY session_id, created_at ASC
        ),
        session_agg AS (
          SELECT
            session_id,
            COUNT(*)                                                       AS message_count,
            MIN((retrieved_similarity_scores->0->>'similarity')::float)    AS min_similarity,
            MAX(created_at)                                                AS last_activity
          FROM conversations
          GROUP BY session_id
        )
        SELECT
          sa.session_id,
          fm.first_question,
          sa.message_count,
          sa.min_similarity,
          sa.last_activity
        FROM session_agg sa
        JOIN first_msgs fm USING (session_id)
        ORDER BY sa.last_activity DESC
        LIMIT $1 OFFSET $2
      `, [safeLimit, offset]),

      this.db.query<{ total: string }>(
        `SELECT COUNT(DISTINCT session_id) AS total FROM conversations`,
      ),
    ]);

    return {
      total: parseInt(countResult.rows[0].total, 10),
      page,
      limit: safeLimit,
      sessions: rows.rows.map((r) => ({
        session_id:     r.session_id,
        first_question: r.first_question,
        message_count:  parseInt(r.message_count, 10),
        min_similarity: r.min_similarity != null ? parseFloat(r.min_similarity) : null,
        last_activity:  r.last_activity,
      })),
    };
  }

  @Get('low-confidence')
  @ApiOperation({
    summary: 'Low-confidence queries',
    description: `Returns conversations where the top retrieved chunk similarity was below the low-confidence threshold (${LOW_CONFIDENCE_THRESHOLD}). These indicate knowledge gaps — questions the knowledge base does not cover well.`,
  })
  @ApiQuery({ name: 'page', required: false, type: Number, example: 1 })
  @ApiQuery({ name: 'limit', required: false, type: Number, example: 50, description: 'Max 100.' })
  @ApiResponse({
    status: 200,
    description: 'Low-confidence conversations sorted by lowest similarity first.',
    schema: {
      example: {
        threshold: 0.4,
        total: 12,
        page: 1,
        limit: 50,
        conversations: [
          {
            id: 77,
            session_id: '550e8400-e29b-41d4-a716-446655440000',
            question: 'What is your salary expectation?',
            top_similarity: 0.21,
            created_at: '2026-08-29T10:00:00.000Z',
          },
        ],
      },
    },
  })
  @ApiResponse({ status: 401, description: 'Not authenticated.' })
  async lowConfidence(
    @Query('page',  new DefaultValuePipe(1),  ParseIntPipe) page:  number,
    @Query('limit', new DefaultValuePipe(50), ParseIntPipe) limit: number,
  ) {
    const safeLimit = Math.min(limit, 100);
    const offset = (page - 1) * safeLimit;

    const [rows, countResult] = await Promise.all([
      this.db.query<{
        id: number;
        session_id: string;
        question: string;
        top_similarity: string;
        created_at: string;
      }>(`
        SELECT
          id,
          session_id,
          question,
          (retrieved_similarity_scores->0->>'similarity')::float AS top_similarity,
          created_at
        FROM conversations
        WHERE (retrieved_similarity_scores->0->>'similarity')::float < $1
        ORDER BY (retrieved_similarity_scores->0->>'similarity')::float ASC,
                 created_at DESC
        LIMIT $2 OFFSET $3
      `, [LOW_CONFIDENCE_THRESHOLD, safeLimit, offset]),

      this.db.query<{ total: string }>(`
        SELECT COUNT(*) AS total
        FROM conversations
        WHERE (retrieved_similarity_scores->0->>'similarity')::float < $1
      `, [LOW_CONFIDENCE_THRESHOLD]),
    ]);

    return {
      threshold: LOW_CONFIDENCE_THRESHOLD,
      total: parseInt(countResult.rows[0].total, 10),
      page,
      limit: safeLimit,
      conversations: rows.rows.map((r) => ({
        ...r,
        top_similarity: parseFloat(r.top_similarity as unknown as string),
      })),
    };
  }

  @Get('sessions/:sessionId')
  @ApiOperation({
    summary: 'Full conversation thread',
    description: 'Returns every message in a single session in chronological order, including retrieved sources and similarity scores.',
  })
  @ApiParam({ name: 'sessionId', description: 'UUID of the session to retrieve.', example: '550e8400-e29b-41d4-a716-446655440000' })
  @ApiResponse({
    status: 200,
    description: 'Full conversation thread.',
    schema: {
      example: {
        sessionId: '550e8400-e29b-41d4-a716-446655440000',
        messageCount: 3,
        messages: [],
      },
    },
  })
  @ApiResponse({ status: 401, description: 'Not authenticated.' })
  async sessionDetail(@Param('sessionId') sessionId: string) {
    const result = await this.db.query<ConversationRow>(`
      SELECT
        id, session_id, question, answer,
        sources, retrieved_similarity_scores, created_at
      FROM conversations
      WHERE session_id = $1
      ORDER BY created_at ASC
    `, [sessionId]);

    return {
      sessionId,
      messageCount: result.rows.length,
      messages: result.rows,
    };
  }
}
