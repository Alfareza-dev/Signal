import {
  Body,
  Controller,
  Delete,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CreateVersionDto, UpdateVersionDto } from './versions.dto';
import { VersionsService } from './versions.service';

@UseGuards(JwtAuthGuard)
@Controller()
export class VersionsController {
  constructor(private readonly versionsService: VersionsService) {}

  @Post('projects/:projectId/versions')
  create(
    @Param('projectId') projectId: string,
    @Body() dto: CreateVersionDto
  ) {
    return this.versionsService.create(projectId, dto);
  }

  @Patch('versions/:id')
  update(@Param('id') id: string, @Body() dto: UpdateVersionDto) {
    return this.versionsService.update(id, dto);
  }

  @Delete('versions/:id')
  remove(@Param('id') id: string) {
    return this.versionsService.remove(id);
  }
}
