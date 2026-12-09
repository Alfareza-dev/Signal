import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { AvatarProxyController, ConfigController } from './config.controller';
import { ConfigService } from './config.service';

@Module({
  imports: [AuthModule],
  controllers: [ConfigController, AvatarProxyController],
  providers: [ConfigService],
  exports: [ConfigService],
})
export class ConfigModule {}
