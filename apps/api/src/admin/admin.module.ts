import { Module } from '@nestjs/common';
import { ChatModule } from '../chat/chat.module';
import { AdminAuthController } from './controllers/admin-auth.controller';
import { AdminKnowledgeController } from './controllers/admin-knowledge.controller';
import { AdminSystemPromptController } from './controllers/admin-system-prompt.controller';
import { AdminVoiceSystemPromptController } from './controllers/admin-voice-system-prompt.controller';
import { AdminVoiceAnalyticsController } from './controllers/admin-voice-analytics.controller';
import { AdminSessionAnalyticsController } from './controllers/admin-session-analytics.controller';
import { AdminDataSourcesController } from './controllers/admin-data-sources.controller';
import { AdminPlaygroundController } from './controllers/admin-playground.controller';
import { AdminAnalyticsController } from './controllers/admin-analytics.controller';
import { AdminHandoffsController } from './controllers/admin-handoffs.controller';

@Module({
  imports: [ChatModule],
  controllers: [
    AdminAuthController,
    AdminKnowledgeController,
    AdminSystemPromptController,
    AdminVoiceSystemPromptController,
    AdminVoiceAnalyticsController,
    AdminSessionAnalyticsController,
    AdminDataSourcesController,
    AdminPlaygroundController,
    AdminAnalyticsController,
    AdminHandoffsController,
  ],
})
export class AdminModule {}
