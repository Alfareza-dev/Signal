import { forwardRef, Module } from '@nestjs/common';
import { JwtModule, JwtSignOptions } from '@nestjs/jwt';
import { ConfigModule } from '../config/config.module';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { JwtAuthGuard } from './jwt-auth.guard';
import { getRequiredJwtSecret } from './jwt-secret';
import { LoginRateLimitGuard } from './login-rate-limit.guard';
import { SuperAdminGuard } from './super-admin.guard';

@Module({
  imports: [
    forwardRef(() => ConfigModule),
    JwtModule.registerAsync({
      global: true,
      useFactory: () => ({
        secret: getRequiredJwtSecret(),
        signOptions: {
          expiresIn: (process.env.JWT_EXPIRES_IN || '7d') as JwtSignOptions['expiresIn'],
        },
      }),
    }),
  ],
  controllers: [AuthController],
  providers: [AuthService, JwtAuthGuard, SuperAdminGuard, LoginRateLimitGuard],
  exports: [AuthService, JwtAuthGuard, SuperAdminGuard],
})
export class AuthModule {}
