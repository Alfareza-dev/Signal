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
  CreateKeywordDto,
  RetryKeywordSourceDto,
  SyncKeywordDto,
  UpdateKeywordDto,
} from './keywords.dto';
import { KeywordsService } from './keywords.service';

@UseGuards(JwtAuthGuard)
@Controller()
export class KeywordsController {
  constructor(private readonly keywordsService: KeywordsService) {}

  @Post('versions/:versionId/keywords')
  create(
    @Param('versionId') versionId: string,
    @Req() req: AuthenticatedRequest,
    @Body() dto: CreateKeywordDto
  ) {
    return this.keywordsService.create(versionId, requireActorId(req), dto);
  }

  @Get('projects/:projectId/keywords')
  findByProject(
    @Param('projectId') projectId: string,
    @Req() req: AuthenticatedRequest
  ) {
    return this.keywordsService.findByProject(projectId, requireActorId(req));
  }

  @Get('keywords/:id')
  findOne(@Param('id') id: string, @Req() req: AuthenticatedRequest) {
    return this.keywordsService.findOne(id, requireActorId(req));
  }

  @Get('keywords/:id/logs')
  findLogs(@Param('id') id: string, @Req() req: AuthenticatedRequest) {
    return this.keywordsService.getLogs(id, requireActorId(req));
  }

  @Patch('keywords/:id')
  update(
    @Param('id') id: string,
    @Req() req: AuthenticatedRequest,
    @Body() dto: UpdateKeywordDto
  ) {
    return this.keywordsService.update(id, requireActorId(req), dto);
  }

  @Delete('keywords/:id')
  remove(@Param('id') id: string, @Req() req: AuthenticatedRequest) {
    return this.keywordsService.remove(id, requireActorId(req));
  }

  @Post('keywords/:id/sync')
  syncKeyword(
    @Param('id') id: string,
    @Req() req: AuthenticatedRequest,
    @Body() dto?: SyncKeywordDto
  ) {
    return this.keywordsService.syncKeyword(
      id,
      requireActorId(req),
      Boolean(dto?.clearRaw)
    );
  }

  @Post('keywords/:id/retry-source')
  retrySource(
    @Param('id') id: string,
    @Req() req: AuthenticatedRequest,
    @Body() dto: RetryKeywordSourceDto
  ) {
    return this.keywordsService.retrySource(
      id,
      requireActorId(req),
      dto.source as
        | 'X / Twitter'
        | 'Instagram'
        | 'TikTok'
        | 'Threads'
        | 'Facebook'
        | 'Play Store'
        | 'Jurnal (OpenAlex)',
      Boolean(dto.clearRaw)
    );
  }

  @Post('keywords/:id/stop')
  stopKeyword(@Param('id') id: string, @Req() req: AuthenticatedRequest) {
    return this.keywordsService.stopKeyword(id, requireActorId(req));
  }

  @Post('projects/:projectId/keywords/stop-all')
  stopAllForProject(
    @Param('projectId') projectId: string,
    @Req() req: AuthenticatedRequest
  ) {
    return this.keywordsService.stopAllForProject(
      projectId,
      requireActorId(req)
    );
  }

  @Post('versions/:versionId/sync-all')
  syncAll(
    @Param('versionId') versionId: string,
    @Req() req: AuthenticatedRequest
  ) {
    return this.keywordsService.syncAll(versionId, requireActorId(req));
  }
}
