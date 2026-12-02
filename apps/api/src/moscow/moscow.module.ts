import { Module } from '@nestjs/common';
import { MoscowController } from './moscow.controller';
import { MoscowService } from './moscow.service';

@Module({
  controllers: [MoscowController],
  providers: [MoscowService],
})
export class MoscowModule {}
