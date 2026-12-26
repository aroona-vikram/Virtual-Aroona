import { Module } from '@nestjs/common';
import { ChatController } from './chat.controller';
import { ChatService } from './chat.service';

// DbService and EmbeddingService are provided globally by SharedModule — no import needed here.
@Module({
  controllers: [ChatController],
  providers: [ChatService],
  exports: [ChatService], // exported so AdminModule can use runRag() for the playground
})
export class ChatModule {}
