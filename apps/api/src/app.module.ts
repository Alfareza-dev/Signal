import { Module } from '@nestjs/common';
import { AdminUsersModule } from './admin-users/admin-users.module';
import { AiModule } from './ai/ai.module';
import { AuthModule } from './auth/auth.module';
import { ConfigModule } from './config/config.module';
import { FindingsModule } from './findings/findings.module';
import { EventsModule } from './events/events.module';
import { HealthModule } from './health/health.module';
import { HumanTalkModule } from './human-talk/human-talk.module';
import { KeywordsModule } from './keywords/keywords.module';
import { MoscowModule } from './moscow/moscow.module';
import { PrismaModule } from './prisma/prisma.module';
import { ProjectsModule } from './projects/projects.module';
import { WorkerBridgeModule } from './queues/worker-bridge.module';
import { SynthesisModule } from './synthesis/synthesis.module';
import { VersionsModule } from './versions/versions.module';

@Module({
  imports: [
    PrismaModule,
    EventsModule,
    WorkerBridgeModule,
    AiModule,
    HealthModule,
    AuthModule,
    AdminUsersModule,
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
