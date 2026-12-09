import { Global, Module } from '@nestjs/common';
import { AiOrchestratorService } from './ai-orchestrator.service';
import { LlmClientService } from './llm-client.service';

@Global()
@Module({
  providers: [LlmClientService, AiOrchestratorService],
  exports: [LlmClientService, AiOrchestratorService],
})
export class AiModule {}
