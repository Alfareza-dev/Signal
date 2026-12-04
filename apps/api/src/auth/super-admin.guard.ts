import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';

@Injectable()
export class SuperAdminGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest();
    if (!req.user || req.user.role !== 'super_admin') {
      throw new ForbiddenException(
        'Akses ditolak: hanya Super Admin yang diizinkan.'
      );
    }
    return true;
  }
}
