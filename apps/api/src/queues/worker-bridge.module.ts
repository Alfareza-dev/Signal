import { Global, Module } from '@nestjs/common';
import { WorkerBridgeService } from './worker-bridge.service';

@Global()
@Module({
  providers: [WorkerBridgeService],
  exports: [WorkerBridgeService],
})
export class WorkerBridgeModule {}
