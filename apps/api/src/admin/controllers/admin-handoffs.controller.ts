import {
  Body,
  Controller,
  DefaultValuePipe,
  Get,
  HttpCode,
  HttpStatus,
  NotFoundException,
  Param,
  ParseIntPipe,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { IsIn } from 'class-validator';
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
import { DbService } from '../../shared/db.service';

export class UpdateStatusDto {
  @ApiProperty({
    description: 'New status for the handoff request.',
    enum: ['new', 'contacted', 'resolved'],
    example: 'contacted',
  })
  @IsIn(['new', 'contacted', 'resolved'])
  status: string;
}

interface HandoffRow {
  id: number;
  session_id: string;
  trigger_reason: string;
  triggering_question: string;
  contact_name: string | null;
  contact_email: string | null;
  message: string | null;
  status: string;
  created_at: string;
}

@ApiTags('admin-handoffs')
@ApiCookieAuth('aroona.sid')
@UseGuards(AdminAuthGuard)
@Controller('admin/handoffs')
export class AdminHandoffsController {
  constructor(private readonly db: DbService) {}

  @Get()
  @ApiOperation({
    summary: 'List handoff requests',
    description:
      'Paginated list of human follow-up requests sorted by status priority (new → contacted → resolved) then by most recent first. Optionally filter by status.',
  })
  @ApiQuery({ name: 'page', required: false, type: Number, example: 1 })
  @ApiQuery({ name: 'limit', required: false, type: Number, example: 50, description: 'Max 200.' })
  @ApiQuery({ name: 'status', required: false, enum: ['new', 'contacted', 'resolved'], description: 'Filter by status.' })
  @ApiResponse({
    status: 200,
    description: 'Paginated handoff requests.',
    schema: {
      example: {
        total: 5,
        page: 1,
        limit: 50,
        handoffs: [{
          id: 1,
          session_id: '550e8400-e29b-41d4-a716-446655440000',
          trigger_reason: 'user_requested',
          triggering_question: 'Can I speak to Aroona?',
          contact_name: 'Jane Smith',
          contact_email: 'jane@company.com',
          message: "I'd like to discuss a role.",
          status: 'new',
          created_at: '2026-08-29T10:00:00.000Z',
        }],
      },
    },
  })
  @ApiResponse({ status: 401, description: 'Not authenticated.' })
  async list(
    @Query('page',   new DefaultValuePipe(1),   ParseIntPipe) page:   number,
    @Query('limit',  new DefaultValuePipe(50),  ParseIntPipe) limit:  number,
    @Query('status') status?: string,
  ) {
    const safeLimit = Math.min(limit, 200);
    const offset = (page - 1) * safeLimit;

    const whereClause = status ? `WHERE status = $3` : '';
    const params: unknown[] = status
      ? [safeLimit, offset, status]
      : [safeLimit, offset];

    const [rows, countResult] = await Promise.all([
      this.db.query<HandoffRow>(
        `SELECT id, session_id, trigger_reason, triggering_question,
                contact_name, contact_email, message, status, created_at
         FROM handoff_requests
         ${whereClause}
         ORDER BY
           CASE status WHEN 'new' THEN 0 WHEN 'contacted' THEN 1 ELSE 2 END,
           created_at DESC
         LIMIT $1 OFFSET $2`,
        params,
      ),
      this.db.query<{ total: string }>(
        `SELECT COUNT(*) AS total FROM handoff_requests ${whereClause}`,
        status ? [status] : [],
      ),
    ]);

    return {
      total: parseInt(countResult.rows[0].total, 10),
      page,
      limit: safeLimit,
      handoffs: rows.rows,
    };
  }

  @Put(':id')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Update handoff request status',
    description: "Updates the status of a handoff request as Aroona works through the follow-up queue. Transitions: new → contacted → resolved.",
  })
  @ApiParam({ name: 'id', description: 'Handoff request ID.', type: Number, example: 1 })
  @ApiBody({ type: UpdateStatusDto })
  @ApiResponse({ status: 200, description: 'Status updated.', schema: { example: { ok: true } } })
  @ApiResponse({ status: 400, description: 'Invalid status value.' })
  @ApiResponse({ status: 401, description: 'Not authenticated.' })
  @ApiResponse({ status: 404, description: 'Handoff request not found.' })
  async updateStatus(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: UpdateStatusDto,
  ) {
    const result = await this.db.query(
      `UPDATE handoff_requests SET status = $1 WHERE id = $2`,
      [body.status, id],
    );
    if (result.rowCount === 0) {
      throw new NotFoundException(`Handoff request ${id} not found`);
    }
    return { ok: true };
  }
}
