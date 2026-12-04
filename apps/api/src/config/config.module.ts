import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { ConfigController } from './config.controller';
import { ConfigService } from './config.service';

@Module({
  imports: [AuthModule],
  controllers: [ConfigController],
  providers: [ConfigService],
})
export class ConfigModule {}
