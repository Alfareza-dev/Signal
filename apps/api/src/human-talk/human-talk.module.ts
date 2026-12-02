import { Module } from '@nestjs/common';
import { HumanTalkController } from './human-talk.controller';
import { HumanTalkService } from './human-talk.service';

@Module({
  controllers: [HumanTalkController],
  providers: [HumanTalkService],
})
export class HumanTalkModule {}
