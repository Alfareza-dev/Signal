import { Global, Module } from '@nestjs/common';
import { AiBackgroundJobService } from './ai-background-job.service';
import { AiJobsController } from './ai-jobs.controller';
import { AiOrchestratorService } from './ai-orchestrator.service';
import { LlmClientService } from './llm-client.service';

@Global()
@Module({
  controllers: [AiJobsController],
  providers: [LlmClientService, AiOrchestratorService, AiBackgroundJobService],
  exports: [LlmClientService, AiOrchestratorService, AiBackgroundJobService],
})
export class AiModule {}
