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
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import {
  AuthenticatedRequest,
  requireActorId,
} from '../prisma/ownership.service';
import {
  CreateProjectDto,
  ImportBackupDto,
  UpdateProjectDto,
} from './projects.dto';
import { ProjectsService } from './projects.service';

@UseGuards(JwtAuthGuard)
@Controller('projects')
export class ProjectsController {
  constructor(private readonly projectsService: ProjectsService) {}

  @Get()
  findAll(@Req() req: AuthenticatedRequest) {
    return this.projectsService.findAll(requireActorId(req));
  }

  @Post()
  create(@Req() req: AuthenticatedRequest, @Body() dto: CreateProjectDto) {
    return this.projectsService.create(requireActorId(req), dto);
  }

  @Post('import-backup')
  importBackup(
    @Req() req: AuthenticatedRequest,
    @Body() dto: ImportBackupDto
  ) {
    return this.projectsService.importBackup(requireActorId(req), dto);
  }

  @Patch(':id')
  update(
    @Param('id') id: string,
    @Req() req: AuthenticatedRequest,
    @Body() dto: UpdateProjectDto
  ) {
    return this.projectsService.update(id, requireActorId(req), dto);
  }

  @Delete(':id')
  remove(@Param('id') id: string, @Req() req: AuthenticatedRequest) {
    return this.projectsService.remove(id, requireActorId(req));
  }
}
