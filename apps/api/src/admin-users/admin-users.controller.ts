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
import { AdminUserItemDto } from '@signal/shared';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { SuperAdminGuard } from '../auth/super-admin.guard';
import {
  AdminResetPasswordDto,
  CreateAdminUserDto,
} from './admin-users.dto';
import { AdminUsersService } from './admin-users.service';

@UseGuards(JwtAuthGuard, SuperAdminGuard)
@Controller('admin/users')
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

  @Patch(':id/reset-password')
  resetUserPassword(
    @Param('id') id: string,
    @Body() dto: AdminResetPasswordDto
  ): Promise<AdminUserItemDto> {
    return this.adminUsersService.resetUserPassword(id, dto);
  }

  @Delete(':id')
  deleteUser(
    @Param('id') id: string,
    @Req() req: { user: { sub: string } }
  ) {
    return this.adminUsersService.deleteUser(id, req.user.sub);
  }
}
