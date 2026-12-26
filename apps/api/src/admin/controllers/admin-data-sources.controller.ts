import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  NotFoundException,
  Param,
  ParseIntPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiParam,
  ApiCookieAuth,
} from '@nestjs/swagger';
import { AdminAuthGuard } from '../guards/admin-auth.guard';
import { DbService } from '../../shared/db.service';

interface DataSourceRow {
  id: number;
  type: string;
  name: string;
  status: string;
  description: string;
  config: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

@ApiTags('admin-data-sources')
@ApiCookieAuth('aroona.sid')
@UseGuards(AdminAuthGuard)
@Controller('admin/data-sources')
export class AdminDataSourcesController {
  constructor(private readonly db: DbService) {}

  @Get()
  @ApiOperation({
    summary: 'List all data sources',
    description: 'Returns all configured and placeholder knowledge integrations (LinkedIn, GitHub, Blog RSS, Manual) with their connection status.',
  })
  @ApiResponse({
    status: 200,
    description: 'Array of data source records.',
    schema: {
      example: [
        { id: 1, type: 'linkedin', name: 'LinkedIn Profile', status: 'placeholder', description: 'Sync public profile from LinkedIn.', config: {}, created_at: '2026-08-01T10:00:00.000Z', updated_at: '2026-08-01T10:00:00.000Z' },
        { id: 4, type: 'manual',   name: 'Manual Entry',     status: 'connected',   description: 'Add knowledge manually.', config: {}, created_at: '2026-08-01T10:00:00.000Z', updated_at: '2026-08-01T10:00:00.000Z' },
      ],
    },
  })
  @ApiResponse({ status: 401, description: 'Not authenticated.' })
  async list() {
    const result = await this.db.query<DataSourceRow>(
      `SELECT id, type, name, status, description, config, created_at, updated_at
       FROM data_sources
       ORDER BY id`,
    );
    return result.rows;
  }

  @Post(':id/sync')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Trigger a data source sync (stub)',
    description: 'Placeholder endpoint — real OAuth sync logic will be implemented per integration. Currently returns a not-implemented message.',
  })
  @ApiParam({ name: 'id', description: 'Data source ID.', type: Number, example: 1 })
  @ApiResponse({
    status: 200,
    description: 'Sync acknowledged (placeholder response).',
    schema: { example: { ok: false, message: 'Sync for "LinkedIn Profile" is not yet implemented.' } },
  })
  @ApiResponse({ status: 401, description: 'Not authenticated.' })
  @ApiResponse({ status: 404, description: 'Data source not found.' })
  async sync(@Param('id', ParseIntPipe) id: number) {
    const result = await this.db.query<{ name: string }>(
      `SELECT name FROM data_sources WHERE id = $1`,
      [id],
    );
    if (!result.rows.length) throw new NotFoundException(`Data source ${id} not found`);

    return {
      ok: false,
      message: `Sync for "${result.rows[0].name}" is not yet implemented. This endpoint is a placeholder for future integration.`,
    };
  }
}
