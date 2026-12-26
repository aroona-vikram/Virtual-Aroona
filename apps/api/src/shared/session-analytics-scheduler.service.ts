import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SessionAnalyticsService } from './session-analytics.service';

@Injectable()
export class SessionAnalyticsSchedulerService {
  private readonly logger = new Logger(SessionAnalyticsSchedulerService.name);
  private schedulerInterval: NodeJS.Timeout | null = null;
  private isProcessing = false;

  constructor(
    private readonly sessionAnalyticsService: SessionAnalyticsService,
    private readonly config: ConfigService,
  ) {}

  /**
   * Start the background scheduler for session analysis
   */
  async startScheduler(): Promise<void> {
    const intervalMinutes = this.config.get<number>('SESSION_ANALYTICS_INTERVAL_MINUTES', 15);
    const intervalMs = intervalMinutes * 60 * 1000;

    if (this.schedulerInterval) {
      this.logger.warn('Scheduler already running');
      return;
    }

    this.logger.log(`Starting session analytics scheduler (interval: ${intervalMinutes} minutes)`);

    // Run immediately on startup, then at intervals
    this.processStaleSessionsWithRetry();

    this.schedulerInterval = setInterval(() => {
      this.processStaleSessionsWithRetry();
    }, intervalMs);
  }

  /**
   * Stop the background scheduler
   */
  async stopScheduler(): Promise<void> {
    if (this.schedulerInterval) {
      clearInterval(this.schedulerInterval);
      this.schedulerInterval = null;
      this.logger.log('Session analytics scheduler stopped');
    }
  }

  /**
   * Process stale sessions with retry logic
   */
  private async processStaleSessionsWithRetry(): Promise<void> {
    if (this.isProcessing) {
      this.logger.debug('Previous session analysis still in progress, skipping this cycle');
      return;
    }

    this.isProcessing = true;

    try {
      // Ensure sessionAnalyticsService is available
      if (!this.sessionAnalyticsService) {
        this.logger.error('SessionAnalyticsService not initialized');
        return;
      }
      
      const staleSessions = await this.sessionAnalyticsService.findStaleSessionsForAnalysis();
      
      if (staleSessions.length === 0) {
        this.logger.debug('No stale sessions found for analysis');
        return;
      }

      this.logger.log(`Processing ${staleSessions.length} stale sessions for analysis`);

      const maxConcurrent = this.config.get<number>('SESSION_ANALYTICS_MAX_CONCURRENT', 3);
      const retryCount = this.config.get<number>('SESSION_ANALYTICS_RETRY_COUNT', 1);

      // Process sessions in batches to avoid overwhelming the LLM API
      for (let i = 0; i < staleSessions.length; i += maxConcurrent) {
        const batch = staleSessions.slice(i, i + maxConcurrent);
        
        await Promise.allSettled(
          batch.map(session => 
            this.processSessionWithRetry(session.session_id, session.source, retryCount)
          )
        );

        // Add small delay between batches to be API-friendly
        if (i + maxConcurrent < staleSessions.length) {
          await this.sleep(1000);
        }
      }

      this.logger.log(`Completed session analysis batch: ${staleSessions.length} sessions processed`);

    } catch (error) {
      this.logger.error('Error in session analysis scheduler:', error);
    } finally {
      this.isProcessing = false;
    }
  }

  /**
   * Process a single session with retry logic
   */
  private async processSessionWithRetry(
    sessionId: string, 
    source: 'voice' | 'chat', 
    retriesLeft: number
  ): Promise<void> {
    try {
      await this.sessionAnalyticsService.analyzeSession(sessionId, source);
    } catch (error) {
      if (retriesLeft > 0) {
        this.logger.warn(`Analysis failed for session ${sessionId}, retrying (${retriesLeft} attempts left)`);
        await this.sleep(2000); // Wait before retry
        return this.processSessionWithRetry(sessionId, source, retriesLeft - 1);
      } else {
        this.logger.error(`Failed to analyze session ${sessionId} after all retries:`, error);
        // Don't throw - continue processing other sessions
      }
    }
  }

  /**
   * Trigger immediate analysis of a specific session (for explicit session end events)
   */
  async triggerSessionAnalysis(sessionId: string, source: 'voice' | 'chat'): Promise<void> {
    this.logger.debug(`Triggering immediate analysis for session ${sessionId} (${source})`);
    
    // Run async, don't block the caller
    setImmediate(() => {
      this.sessionAnalyticsService.analyzeSession(sessionId, source).catch(error => {
        this.logger.error(`Failed to analyze session ${sessionId}:`, error);
      });
    });
  }

  /**
   * Utility method for delays
   */
  private sleep(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  /**
   * Get current scheduler status for monitoring
   */
  getStatus(): { running: boolean; processing: boolean } {
    return {
      running: this.schedulerInterval !== null,
      processing: this.isProcessing,
    };
  }
}