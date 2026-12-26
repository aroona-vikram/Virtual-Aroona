import {
  Controller,
  Get,
  Post,
  Body,
  Param,
  Query,
  UseGuards,
  DefaultValuePipe,
  ParseIntPipe,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { IsString, IsIn } from 'class-validator';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiQuery,
  ApiParam,
  ApiBody,
  ApiCookieAuth,
  ApiProperty,
} from '@nestjs/swagger';
import { AdminAuthGuard } from '../guards/admin-auth.guard';
import { InternalSecretGuard } from '../guards/internal-secret.guard';
import { DbService } from '../../shared/db.service';
import { SessionAnalyticsSchedulerService } from '../../shared/session-analytics-scheduler.service';

export class TriggerSessionAnalysisDto {
  @ApiProperty({
    description: 'Session UUID to analyze.',
    example: '550e8400-e29b-41d4-a716-446655440000',
  })
  @IsString()
  sessionId: string;

  @ApiProperty({
    description: 'Channel the session came from.',
    enum: ['voice', 'chat'],
    example: 'voice',
  })
  @IsIn(['voice', 'chat'])
  source: 'voice' | 'chat';
}

interface SessionAnalyticsRow {
  id: number;
  session_id: string;
  source: 'voice' | 'chat';
  summary: string;
  caller_intent: string;
  topics: string;
  interest_areas: string;
  sentiment: string;
  outcome: string;
  turn_count: number;
  session_duration_seconds: number;
  created_at: string;
}

@Controller()
export class AdminSessionAnalyticsController {
  constructor(
    private readonly db: DbService,
    private readonly schedulerService: SessionAnalyticsSchedulerService,
  ) {}

  @UseGuards(AdminAuthGuard)
  @Get('admin/session-analytics/summary')
  @ApiTags('admin-session-analytics')
  @ApiCookieAuth('aroona.sid')
  @ApiOperation({
    summary: 'Cross-channel analytics summary',
    description:
      'Returns aggregate metrics across both voice and chat sessions: total sessions, channel split, average turns and duration, top caller intents, and top discussed topics over the last 30 days.',
  })
  @ApiResponse({
    status: 200,
    description: 'Cross-channel analytics summary.',
    schema: {
      example: {
        total_sessions: 178,
        voice_sessions: 87,
        chat_sessions: 91,
        avg_turns_per_session: 4.2,
        avg_session_duration_minutes: 3.1,
        last_7_days: 22,
        last_30_days: 98,
        top_intents: [{ intent: 'recruiting_inquiry', count: 54 }],
        top_topics: [{ topic: 'React development', count: 38 }],
      },
    },
  })
  @ApiResponse({ status: 401, description: 'Not authenticated.' })
  async summary() {
    const basicStats = await this.db.query<{
      total_sessions: string; voice_sessions: string; chat_sessions: string;
      avg_turns: string; avg_duration_seconds: string; last_7_days: string; last_30_days: string;
    }>(`
      SELECT
        COUNT(*)                                                                    AS total_sessions,
        COUNT(*) FILTER (WHERE source = 'voice')                                   AS voice_sessions,
        COUNT(*) FILTER (WHERE source = 'chat')                                    AS chat_sessions,
        ROUND(AVG(turn_count))                                                     AS avg_turns,
        ROUND(AVG(session_duration_seconds))                                       AS avg_duration_seconds,
        COUNT(*) FILTER (WHERE created_at >= now() - INTERVAL '7 days')           AS last_7_days,
        COUNT(*) FILTER (WHERE created_at >= now() - INTERVAL '30 days')          AS last_30_days
      FROM session_analytics
    `);

    const intentStats = await this.db.query<{ intent: string; count: string }>(`
      SELECT caller_intent as intent, COUNT(*) as count
      FROM session_analytics
      WHERE created_at >= now() - INTERVAL '30 days'
      GROUP BY caller_intent ORDER BY count DESC LIMIT 5
    `);

    const topicStats = await this.db.query<{ topic: string; count: string }>(`
      SELECT topic, COUNT(*) as count
      FROM session_analytics, jsonb_array_elements_text(topics) AS topic
      WHERE created_at >= now() - INTERVAL '30 days'
      GROUP BY topic ORDER BY count DESC LIMIT 8
    `);

    const stats = basicStats.rows[0];
    return {
      total_sessions: parseInt(stats?.total_sessions || '0', 10),
      voice_sessions: parseInt(stats?.voice_sessions || '0', 10),
      chat_sessions:  parseInt(stats?.chat_sessions || '0', 10),
      avg_turns_per_session: parseFloat(stats?.avg_turns || '0'),
      avg_session_duration_minutes: Math.round((parseFloat(stats?.avg_duration_seconds || '0')) / 60 * 10) / 10,
      last_7_days:  parseInt(stats?.last_7_days || '0', 10),
      last_30_days: parseInt(stats?.last_30_days || '0', 10),
      top_intents: intentStats.rows.map(r => ({ intent: r.intent, count: parseInt(r.count, 10) })),
      top_topics:  topicStats.rows.map(r  => ({ topic:  r.topic,  count: parseInt(r.count, 10) })),
    };
  }

  @UseGuards(AdminAuthGuard)
  @Get('admin/session-analytics/sessions')
  @ApiTags('admin-session-analytics')
  @ApiCookieAuth('aroona.sid')
  @ApiOperation({
    summary: 'Paginated analyzed sessions',
    description: 'Returns sessions that have been analyzed, including LLM-generated summary, intent, topics, sentiment, and outcome. Optionally filter by channel.',
  })
  @ApiQuery({ name: 'page', required: false, type: Number, example: 1 })
  @ApiQuery({ name: 'limit', required: false, type: Number, example: 20, description: 'Max 100.' })
  @ApiQuery({ name: 'source', required: false, enum: ['voice', 'chat'], description: 'Filter by channel.' })
  @ApiResponse({ status: 200, description: 'Paginated analyzed sessions.' })
  @ApiResponse({ status: 401, description: 'Not authenticated.' })
  async sessions(
    @Query('page', new DefaultValuePipe(1), ParseIntPipe) page: number,
    @Query('limit', new DefaultValuePipe(20), ParseIntPipe) limit: number,
    @Query('source') source?: 'voice' | 'chat',
  ) {
    const safeLimit = Math.min(limit, 100);
    const offset = (page - 1) * safeLimit;

    const whereClause = source ? 'WHERE sa.source = $3' : '';
    const params: (number | string)[] = [safeLimit, offset];
    if (source) params.push(source);

    const [sessionsResult, countResult] = await Promise.all([
      this.db.query<SessionAnalyticsRow>(`
        SELECT sa.id, sa.session_id, sa.source, sa.summary, sa.caller_intent,
               sa.topics::text, sa.interest_areas::text, sa.sentiment, sa.outcome,
               sa.turn_count, sa.session_duration_seconds, sa.created_at
        FROM session_analytics sa ${whereClause}
        ORDER BY sa.created_at DESC
        LIMIT $1 OFFSET $2
      `, params),
      this.db.query<{ total: string }>(`
        SELECT COUNT(*) AS total FROM session_analytics sa ${whereClause}
      `, source ? [source] : []),
    ]);

    return {
      sessions: sessionsResult.rows.map(row => ({
        ...row,
        topics: JSON.parse(row.topics || '[]'),
        interest_areas: JSON.parse(row.interest_areas || '[]'),
        session_duration_minutes: Math.round(row.session_duration_seconds / 60 * 10) / 10,
      })),
      total: parseInt(countResult.rows[0]?.total || '0', 10),
      page,
      limit: safeLimit,
      has_more: (page * safeLimit) < parseInt(countResult.rows[0]?.total || '0', 10),
    };
  }

  @UseGuards(AdminAuthGuard)
  @Get('admin/session-analytics/sessions/:sessionId')
  @ApiTags('admin-session-analytics')
  @ApiCookieAuth('aroona.sid')
  @ApiOperation({
    summary: 'Analyzed session detail',
    description: 'Returns the full analytics record for a session plus the complete turn history from the appropriate source table (voice_turns or conversations).',
  })
  @ApiParam({ name: 'sessionId', description: 'Session UUID.', example: '550e8400-e29b-41d4-a716-446655440000' })
  @ApiResponse({ status: 200, description: 'Analytics record plus full turn history.' })
  @ApiResponse({ status: 401, description: 'Not authenticated.' })
  async sessionDetail(@Param('sessionId') sessionId: string) {
    const analyticsResult = await this.db.query<SessionAnalyticsRow>(
      'SELECT * FROM session_analytics WHERE session_id = $1', [sessionId]
    );
    if (analyticsResult.rows.length === 0) return { error: 'Session analytics not found' };

    const analytics = analyticsResult.rows[0];
    const source = analytics.source;
    let turnsResult;

    if (source === 'voice') {
      turnsResult = await this.db.query<{ question: string; answer: string; stt_raw?: string; latency_ms?: number; created_at: string }>(
        'SELECT question, answer, stt_raw, latency_ms, created_at FROM voice_turns WHERE session_id = $1 ORDER BY created_at ASC',
        [sessionId]
      );
    } else {
      turnsResult = await this.db.query<{ question: string; answer: string; created_at: string }>(
        'SELECT question, answer, created_at FROM conversations WHERE session_id = $1 ORDER BY created_at ASC',
        [sessionId]
      );
    }

    return {
      analytics: {
        ...analytics,
        topics: JSON.parse(analytics.topics || '[]'),
        interest_areas: JSON.parse(analytics.interest_areas || '[]'),
        session_duration_minutes: Math.round(analytics.session_duration_seconds / 60 * 10) / 10,
      },
      turns: turnsResult.rows,
    };
  }

  @UseGuards(AdminAuthGuard)
  @Get('admin/session-analytics/intents')
  @ApiTags('admin-session-analytics')
  @ApiCookieAuth('aroona.sid')
  @ApiOperation({
    summary: 'Intent breakdown over time',
    description: 'Returns daily caller intent counts grouped by date. Useful for trending who is visiting and why.',
  })
  @ApiQuery({ name: 'days', required: false, type: Number, example: 30, description: 'Lookback window in days. Max 90.' })
  @ApiResponse({ status: 200, description: 'Intent breakdown grouped by date.' })
  @ApiResponse({ status: 401, description: 'Not authenticated.' })
  async intentBreakdown(@Query('days', new DefaultValuePipe(30), ParseIntPipe) days: number) {
    const safeDays = Math.min(days, 90);
    const result = await this.db.query<{ date: string; intent: string; count: string }>(`
      SELECT DATE(created_at) as date, caller_intent as intent, COUNT(*) as count
      FROM session_analytics
      WHERE created_at >= now() - INTERVAL '${safeDays} days'
      GROUP BY DATE(created_at), caller_intent
      ORDER BY date DESC, count DESC
    `);

    const grouped = result.rows.reduce((acc, row) => {
      if (!acc[row.date]) acc[row.date] = {};
      acc[row.date][row.intent] = parseInt(row.count, 10);
      return acc;
    }, {} as Record<string, Record<string, number>>);

    return { intent_breakdown: grouped, days: safeDays };
  }

  @UseGuards(AdminAuthGuard)
  @Get('admin/session-analytics/topics')
  @ApiTags('admin-session-analytics')
  @ApiCookieAuth('aroona.sid')
  @ApiOperation({
    summary: 'Top topics analysis',
    description: 'Returns the most discussed topics extracted from all analyzed sessions, with counts and source channel breakdown.',
  })
  @ApiQuery({ name: 'days', required: false, type: Number, example: 30, description: 'Lookback window in days. Max 90.' })
  @ApiResponse({
    status: 200,
    description: 'Top topics with counts and source channels.',
    schema: {
      example: {
        topics: [{ topic: 'React development', count: 38, sources: ['voice', 'chat'] }],
        days: 30,
      },
    },
  })
  @ApiResponse({ status: 401, description: 'Not authenticated.' })
  async topicAnalysis(@Query('days', new DefaultValuePipe(30), ParseIntPipe) days: number) {
    const safeDays = Math.min(days, 90);
    const result = await this.db.query<{ topic: string; count: string; sources: string }>(`
      SELECT topic, COUNT(*) as count, json_agg(DISTINCT source) as sources
      FROM session_analytics, jsonb_array_elements_text(topics) AS topic
      WHERE created_at >= now() - INTERVAL '${safeDays} days'
      GROUP BY topic ORDER BY count DESC LIMIT 20
    `);

    return {
      topics: result.rows.map(row => ({
        topic: row.topic,
        count: parseInt(row.count, 10),
        sources: JSON.parse(row.sources),
      })),
      days: safeDays,
    };
  }

  @UseGuards(InternalSecretGuard)
  @Post('admin/trigger-session-analysis')
  @HttpCode(HttpStatus.OK)
  @ApiTags('admin-session-analytics')
  @ApiOperation({
    summary: 'Trigger immediate session analysis',
    description:
      'Fires an async session analysis job immediately. Called by the voice and chat services on session end. ' +
      'Requires the X-Internal-Token header matching the INTERNAL_API_SECRET environment variable.',
  })
  @ApiBody({ type: TriggerSessionAnalysisDto })
  @ApiResponse({ status: 200, description: 'Analysis job queued.', schema: { example: { ok: true } } })
  @ApiResponse({ status: 401, description: 'Missing or invalid X-Internal-Token header.' })
  async triggerSessionAnalysis(@Body() body: TriggerSessionAnalysisDto) {
    this.schedulerService.triggerSessionAnalysis(body.sessionId, body.source);
    return { ok: true };
  }
}
