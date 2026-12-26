import {
  Body,
  Controller,
  DefaultValuePipe,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseIntPipe,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { IsNotEmpty, IsOptional, IsString } from 'class-validator';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiQuery,
  ApiParam,
  ApiBody,
  ApiCookieAuth,
  ApiProperty,
  ApiPropertyOptional,
} from '@nestjs/swagger';
import { AdminAuthGuard } from '../guards/admin-auth.guard';
import { DbService } from '../../shared/db.service';

export class LogTurnDto {
  @ApiProperty({ description: 'Session UUID from the voice service.', example: '550e8400-e29b-41d4-a716-446655440000' })
  @IsString() @IsNotEmpty() session_id: string;

  @ApiProperty({ description: 'The transcribed question.', example: 'How many years of experience does Aroona have?' })
  @IsString() @IsNotEmpty() question: string;

  @ApiProperty({ description: 'The generated answer spoken to the user.', example: "I've been working professionally for over 5 years." })
  @IsString() @IsNotEmpty() answer: string;

  @ApiPropertyOptional({ description: 'Raw STT transcript before cleaning.' })
  @IsOptional() @IsString() stt_raw?: string;

  @ApiPropertyOptional({ description: 'Total end-to-end latency in milliseconds.', example: 1240 })
  @IsOptional() latency_ms?: number;

  @ApiPropertyOptional({ description: 'STT-only latency in milliseconds.', example: 320 })
  @IsOptional() stt_ms?: number;

  @ApiPropertyOptional({ description: 'LLM call latency in milliseconds.', example: 680 })
  @IsOptional() llm_ms?: number;

  @ApiPropertyOptional({ description: 'TTS synthesis latency in milliseconds.', example: 240 })
  @IsOptional() tts_ms?: number;

  @ApiPropertyOptional({ description: 'STT confidence score (0–1) if available.' })
  @IsOptional() stt_confidence?: number;

  @ApiPropertyOptional({ description: 'Audio clip duration in milliseconds.' })
  @IsOptional() audio_duration_ms?: number;
}

interface VoiceTurnRow {
  id: number;
  session_id: string;
  question: string;
  answer: string;
  stt_raw: string | null;
  latency_ms: number;
  stt_ms: number;
  llm_ms: number;
  tts_ms: number;
  created_at: string;
}

@Controller()
export class AdminVoiceAnalyticsController {
  constructor(private readonly db: DbService) {}

  @Post('voice/log-turn')
  @HttpCode(HttpStatus.CREATED)
  @ApiTags('voice')
  @ApiOperation({
    summary: 'Log a voice turn (server-to-server)',
    description:
      'Called by the Python voice service after each completed turn to persist Q&A content and latency breakdown. ' +
      'No admin auth required — this is a server-to-server internal call.',
  })
  @ApiBody({ type: LogTurnDto })
  @ApiResponse({ status: 201, description: 'Turn logged.', schema: { example: { ok: true } } })
  @ApiResponse({ status: 400, description: 'Missing required fields.' })
  async logTurn(@Body() body: LogTurnDto) {
    await this.db.query(
      `INSERT INTO voice_turns (session_id, question, answer, stt_raw, latency_ms, stt_ms, llm_ms, tts_ms)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        body.session_id,
        body.question,
        body.answer,
        body.stt_raw ?? null,
        body.latency_ms ?? 0,
        body.stt_ms ?? 0,
        body.llm_ms ?? 0,
        body.tts_ms ?? 0,
      ],
    );
    return { ok: true };
  }

  @UseGuards(AdminAuthGuard)
  @Get('admin/voice-analytics/summary')
  @ApiTags('admin-voice-analytics')
  @ApiCookieAuth('aroona.sid')
  @ApiOperation({
    summary: 'Voice analytics summary',
    description: 'Returns total turns, unique sessions, 7/30-day counts, and average latency broken down by STT / LLM / TTS stages.',
  })
  @ApiResponse({
    status: 200,
    description: 'Voice analytics aggregate.',
    schema: {
      example: {
        totalTurns: 512,
        uniqueSessions: 87,
        last7Days: 42,
        last30Days: 190,
        avgLatencyMs: 1350,
        avgSttMs: 310,
        avgLlmMs: 820,
        avgTtsMs: 220,
      },
    },
  })
  @ApiResponse({ status: 401, description: 'Not authenticated.' })
  async summary() {
    const result = await this.db.query<{
      total_turns: string;
      unique_sessions: string;
      last_7_days: string;
      last_30_days: string;
      avg_latency_ms: string | null;
      avg_stt_ms: string | null;
      avg_llm_ms: string | null;
      avg_tts_ms: string | null;
    }>(`
      SELECT
        COUNT(*)                                                          AS total_turns,
        COUNT(DISTINCT session_id)                                        AS unique_sessions,
        COUNT(*) FILTER (WHERE created_at >= now() - INTERVAL '7 days')  AS last_7_days,
        COUNT(*) FILTER (WHERE created_at >= now() - INTERVAL '30 days') AS last_30_days,
        ROUND(AVG(latency_ms) FILTER (WHERE latency_ms > 0))              AS avg_latency_ms,
        ROUND(AVG(stt_ms) FILTER (WHERE stt_ms > 0))                      AS avg_stt_ms,
        ROUND(AVG(llm_ms) FILTER (WHERE llm_ms > 0))                      AS avg_llm_ms,
        ROUND(AVG(tts_ms) FILTER (WHERE tts_ms > 0))                      AS avg_tts_ms
      FROM voice_turns
    `);
    const row = result.rows[0];
    return {
      totalTurns:     parseInt(row.total_turns, 10),
      uniqueSessions: parseInt(row.unique_sessions, 10),
      last7Days:      parseInt(row.last_7_days, 10),
      last30Days:     parseInt(row.last_30_days, 10),
      avgLatencyMs:   row.avg_latency_ms ? parseInt(row.avg_latency_ms, 10) : 0,
      avgSttMs:       row.avg_stt_ms ? parseInt(row.avg_stt_ms, 10) : 0,
      avgLlmMs:       row.avg_llm_ms ? parseInt(row.avg_llm_ms, 10) : 0,
      avgTtsMs:       row.avg_tts_ms ? parseInt(row.avg_tts_ms, 10) : 0,
    };
  }

  @UseGuards(AdminAuthGuard)
  @Get('admin/voice-analytics/sessions')
  @ApiTags('admin-voice-analytics')
  @ApiCookieAuth('aroona.sid')
  @ApiOperation({
    summary: 'Paginated voice session list',
    description: 'Returns one row per unique voice session with turn count, average latency, and the first question asked.',
  })
  @ApiQuery({ name: 'page', required: false, type: Number, example: 1 })
  @ApiQuery({ name: 'limit', required: false, type: Number, example: 20, description: 'Max 100.' })
  @ApiResponse({
    status: 200,
    description: 'Paginated voice sessions.',
    schema: {
      example: {
        total: 87,
        page: 1,
        limit: 20,
        sessions: [{ session_id: '...', first_question: 'Tell me about Aroona.', turn_count: 6, last_activity: '2026-08-29T10:00:00.000Z', avg_latency_ms: 1280 }],
      },
    },
  })
  @ApiResponse({ status: 401, description: 'Not authenticated.' })
  async sessions(
    @Query('page',  new DefaultValuePipe(1),  ParseIntPipe) page:  number,
    @Query('limit', new DefaultValuePipe(20), ParseIntPipe) limit: number,
  ) {
    const safeLimit = Math.min(limit, 100);
    const offset    = (page - 1) * safeLimit;

    const [rows, countResult] = await Promise.all([
      this.db.query<{
        session_id: string;
        first_question: string;
        turn_count: string;
        last_activity: string;
        avg_latency_ms: string | null;
      }>(`
        WITH first_q AS (
          SELECT DISTINCT ON (session_id) session_id, question AS first_question
          FROM voice_turns ORDER BY session_id, created_at ASC
        ),
        agg AS (
          SELECT
            session_id,
            COUNT(*) AS turn_count,
            MAX(created_at) AS last_activity,
            ROUND(AVG(latency_ms) FILTER (WHERE latency_ms > 0)) AS avg_latency_ms
          FROM voice_turns GROUP BY session_id
        )
        SELECT agg.session_id, first_q.first_question, agg.turn_count, agg.last_activity, agg.avg_latency_ms
        FROM agg JOIN first_q USING (session_id)
        ORDER BY agg.last_activity DESC
        LIMIT $1 OFFSET $2
      `, [safeLimit, offset]),
      this.db.query<{ total: string }>(
        `SELECT COUNT(DISTINCT session_id) AS total FROM voice_turns`,
      ),
    ]);

    return {
      total: parseInt(countResult.rows[0].total, 10),
      page,
      limit: safeLimit,
      sessions: rows.rows.map((r) => ({
        session_id:     r.session_id,
        first_question: r.first_question,
        turn_count:     parseInt(r.turn_count, 10),
        last_activity:  r.last_activity,
        avg_latency_ms: r.avg_latency_ms ? parseInt(r.avg_latency_ms, 10) : 0,
      })),
    };
  }

  @UseGuards(AdminAuthGuard)
  @Get('admin/voice-analytics/sessions/:sessionId')
  @ApiTags('admin-voice-analytics')
  @ApiCookieAuth('aroona.sid')
  @ApiOperation({
    summary: 'Voice session detail',
    description: 'Returns every turn in a voice session with full Q&A content, raw STT transcript, and per-turn latency breakdowns.',
  })
  @ApiParam({ name: 'sessionId', description: 'Voice session UUID.', example: '550e8400-e29b-41d4-a716-446655440000' })
  @ApiResponse({ status: 200, description: 'Full turn list for the session.' })
  @ApiResponse({ status: 401, description: 'Not authenticated.' })
  async sessionDetail(@Param('sessionId') sessionId: string) {
    const result = await this.db.query<VoiceTurnRow>(
      `SELECT id, session_id, question, answer, stt_raw, latency_ms, stt_ms, llm_ms, tts_ms, created_at
       FROM voice_turns WHERE session_id = $1 ORDER BY created_at ASC`,
      [sessionId],
    );
    return { sessionId, turnCount: result.rows.length, turns: result.rows };
  }

  @UseGuards(AdminAuthGuard)
  @Get('admin/voice-analytics/unanswered')
  @ApiTags('admin-voice-analytics')
  @ApiCookieAuth('aroona.sid')
  @ApiOperation({
    summary: 'Unanswered voice turns',
    description: "Returns turns where the agent indicated it lacked information. Useful for identifying knowledge gaps specific to the voice channel.",
  })
  @ApiQuery({ name: 'page', required: false, type: Number, example: 1 })
  @ApiQuery({ name: 'limit', required: false, type: Number, example: 50, description: 'Max 100.' })
  @ApiResponse({ status: 200, description: 'Turns where agent lacked information.' })
  @ApiResponse({ status: 401, description: 'Not authenticated.' })
  async unanswered(
    @Query('page',  new DefaultValuePipe(1),  ParseIntPipe) page:  number,
    @Query('limit', new DefaultValuePipe(50), ParseIntPipe) limit: number,
  ) {
    const safeLimit = Math.min(limit, 100);
    const offset    = (page - 1) * safeLimit;

    const [rows, countResult] = await Promise.all([
      this.db.query<VoiceTurnRow>(`
        SELECT id, session_id, question, answer, stt_raw, latency_ms, stt_ms, llm_ms, tts_ms, created_at
        FROM voice_turns
        WHERE answer ILIKE '%don''t have%' OR answer ILIKE '%reach out%'
           OR answer ILIKE '%don''t know%' OR answer ILIKE '%contact Aroona%'
        ORDER BY created_at DESC
        LIMIT $1 OFFSET $2
      `, [safeLimit, offset]),
      this.db.query<{ total: string }>(`
        SELECT COUNT(*) AS total FROM voice_turns
        WHERE answer ILIKE '%don''t have%' OR answer ILIKE '%reach out%'
           OR answer ILIKE '%don''t know%' OR answer ILIKE '%contact Aroona%'
      `),
    ]);

    return {
      total: parseInt(countResult.rows[0].total, 10),
      page,
      limit: safeLimit,
      turns: rows.rows,
    };
  }
}
