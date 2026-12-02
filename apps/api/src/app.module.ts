import { Module } from '@nestjs/common';
import { PrismaModule } from './prisma/prisma.module';
import { WorkerBridgeModule } from './queues/worker-bridge.module';
import { AiModule } from './ai/ai.module';
import { HealthModule } from './health/health.module';
import { AuthModule } from './auth/auth.module';
import { ConfigModule } from './config/config.module';
import { ProjectsModule } from './projects/projects.module';
import { VersionsModule } from './versions/versions.module';
import { KeywordsModule } from './keywords/keywords.module';
import { FindingsModule } from './findings/findings.module';
import { SynthesisModule } from './synthesis/synthesis.module';
import { HumanTalkModule } from './human-talk/human-talk.module';
import { MoscowModule } from './moscow/moscow.module';

@Module({
  imports: [
    PrismaModule,
    WorkerBridgeModule,
    AiModule,
    HealthModule,
    AuthModule,
    ConfigModule,
    ProjectsModule,
    VersionsModule,
    KeywordsModule,
    FindingsModule,
    SynthesisModule,
    HumanTalkModule,
    MoscowModule,
  ],
})
export class AppModule {}
