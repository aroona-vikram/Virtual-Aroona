import { Module } from '@nestjs/common';
import { HandoffController } from './handoff.controller';

// DbService is global (SharedModule) — no import needed here.
@Module({
  controllers: [HandoffController],
})
export class HandoffModule {}
