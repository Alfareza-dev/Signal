import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  AdminResetPasswordResponseDto,
  AdminUserItemDto,
} from '@signal/shared';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { SuperAdminGuard } from '../auth/super-admin.guard';
import {
  AdminResetPasswordDto,
  CreateAdminUserDto,
  UpdateUserBanDto,
} from './admin-users.dto';
import { AdminUsersService } from './admin-users.service';

@UseGuards(JwtAuthGuard, SuperAdminGuard)
@Controller(['admin/users', 'users'])
export class AdminUsersController {
  constructor(private readonly adminUsersService: AdminUsersService) {}

  @Get()
  listUsers(): Promise<AdminUserItemDto[]> {
    return this.adminUsersService.listUsers();
  }

  @Post()
  createUser(@Body() dto: CreateAdminUserDto): Promise<AdminUserItemDto> {
    return this.adminUsersService.createUser(dto);
  }

  @Post(':id/reset-password')
  resetUserPasswordPost(
    @Param('id') id: string,
    @Body() dto: AdminResetPasswordDto,
    @Req() req: { user: { sub: string } }
  ): Promise<AdminResetPasswordResponseDto> {
    return this.adminUsersService.resetUserPassword(id, dto, req.user.sub);
  }

  @Patch(':id/reset-password')
  resetUserPassword(
    @Param('id') id: string,
    @Body() dto: AdminResetPasswordDto,
    @Req() req: { user: { sub: string } }
  ): Promise<AdminResetPasswordResponseDto> {
    return this.adminUsersService.resetUserPassword(id, dto, req.user.sub);
  }

  @Patch([':id/ban', ':id/status'])
  updateUserBanStatus(
    @Param('id') id: string,
    @Body() dto: UpdateUserBanDto,
    @Req() req: { user: { sub: string } }
  ): Promise<AdminUserItemDto> {
    return this.adminUsersService.setUserBanStatus(id, dto, req.user.sub);
  }

  @Delete(':id')
  deleteUser(
    @Param('id') id: string,
    @Req() req: { user: { sub: string } }
  ) {
    return this.adminUsersService.deleteUser(id, req.user.sub);
  }
}
