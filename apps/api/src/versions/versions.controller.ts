import {
  Body,
  Controller,
  Delete,
  Param,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import {
  AuthenticatedRequest,
  requireActorId,
} from '../prisma/ownership.service';
import { CreateVersionDto, UpdateVersionDto } from './versions.dto';
import { VersionsService } from './versions.service';

@UseGuards(JwtAuthGuard)
@Controller()
export class VersionsController {
  constructor(private readonly versionsService: VersionsService) {}

  @Post('projects/:projectId/versions')
  create(
    @Param('projectId') projectId: string,
    @Req() req: AuthenticatedRequest,
    @Body() dto: CreateVersionDto
  ) {
    return this.versionsService.create(projectId, requireActorId(req), dto);
  }

  @Patch('versions/:id')
  update(
    @Param('id') id: string,
    @Req() req: AuthenticatedRequest,
    @Body() dto: UpdateVersionDto
  ) {
    return this.versionsService.update(id, requireActorId(req), dto);
  }

  @Delete('versions/:id')
  remove(@Param('id') id: string, @Req() req: AuthenticatedRequest) {
    return this.versionsService.remove(id, requireActorId(req));
  }
}
