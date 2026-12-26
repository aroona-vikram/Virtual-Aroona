import { Controller, Get } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse } from '@nestjs/swagger';

@ApiTags('health')
@Controller()
export class HealthController {
  @Get('health')
  @ApiOperation({
    summary: 'Backend health check',
    description: 'Returns HTTP 200 when the service is running. Used by load balancers, Render health probes, and docker-compose.',
  })
  @ApiResponse({
    status: 200,
    description: 'Service is healthy.',
    schema: { example: { status: 'ok' } },
  })
  health() {
    return { status: 'ok' };
  }
}
