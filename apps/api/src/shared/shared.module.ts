import { Global, Module } from '@nestjs/common';
import { DbService } from './db.service';
import { EmbeddingService } from './embedding.service';
import { SessionAnalyticsService } from './session-analytics.service';
import { SessionAnalyticsSchedulerService } from './session-analytics-scheduler.service';

/**
 * Global module — DbService and EmbeddingService are available app-wide
 * without re-importing SharedModule in every feature module.
 */
@Global()
@Module({
  providers: [
    DbService, 
    EmbeddingService, 
    SessionAnalyticsService,
    SessionAnalyticsSchedulerService,
  ],
  exports: [
    DbService, 
    EmbeddingService, 
    SessionAnalyticsService,
    SessionAnalyticsSchedulerService,
  ],
})
export class SharedModule {}
