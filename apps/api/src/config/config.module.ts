import { forwardRef, Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { AvatarProxyController, ConfigController } from './config.controller';
import { ConfigService } from './config.service';

@Module({
  imports: [forwardRef(() => AuthModule)],
  controllers: [ConfigController, AvatarProxyController],
  providers: [ConfigService],
  exports: [ConfigService],
})
export class ConfigModule {}
