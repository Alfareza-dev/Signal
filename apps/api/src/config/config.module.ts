import { forwardRef, Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { AvatarProxyController, ConfigController } from './config.controller';
import { ConfigService } from './config.service';
import { RemoteLoginService } from './remote-login.service';

@Module({
  imports: [forwardRef(() => AuthModule)],
  controllers: [ConfigController, AvatarProxyController],
  providers: [ConfigService, RemoteLoginService],
  exports: [ConfigService],
})
export class ConfigModule {}
