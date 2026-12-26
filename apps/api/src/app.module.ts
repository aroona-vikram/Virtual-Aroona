import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { SharedModule } from './shared/shared.module';
import { ChatModule } from './chat/chat.module';
import { HandoffModule } from './handoff/handoff.module';
import { AdminModule } from './admin/admin.module';
import { HealthController } from './health.controller';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, envFilePath: '.env' }),
    SharedModule,
    ChatModule,
    HandoffModule,
    AdminModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
