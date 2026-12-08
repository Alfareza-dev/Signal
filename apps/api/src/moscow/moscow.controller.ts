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
import { CreateMoscowItemDto, UpdateMoscowItemDto } from './moscow.dto';
import { MoscowService } from './moscow.service';

@UseGuards(JwtAuthGuard)
@Controller()
export class MoscowController {
  constructor(private readonly moscowService: MoscowService) {}

  @Post('versions/:versionId/moscow')
  create(
    @Param('versionId') versionId: string,
    @Req() req: AuthenticatedRequest,
    @Body() dto: CreateMoscowItemDto
  ) {
    return this.moscowService.create(versionId, requireActorId(req), dto);
  }

  @Patch('moscow/:id')
  update(
    @Param('id') id: string,
    @Req() req: AuthenticatedRequest,
    @Body() dto: UpdateMoscowItemDto
  ) {
    return this.moscowService.update(id, requireActorId(req), dto);
  }

  @Delete('moscow/:id')
  remove(@Param('id') id: string, @Req() req: AuthenticatedRequest) {
    return this.moscowService.remove(id, requireActorId(req));
  }
}
