import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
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
    @Body() dto: CreateKeywordDto
  ) {
    return this.keywordsService.create(versionId, dto);
  }

  @Get('projects/:projectId/keywords')
  findByProject(@Param('projectId') projectId: string) {
    return this.keywordsService.findByProject(projectId);
  }

  @Get('keywords/:id')
  findOne(@Param('id') id: string) {
    return this.keywordsService.findOne(id);
  }

  @Get('keywords/:id/logs')
  findLogs(@Param('id') id: string) {
    return this.keywordsService.getLogs(id);
  }

  @Patch('keywords/:id')
  update(@Param('id') id: string, @Body() dto: UpdateKeywordDto) {
    return this.keywordsService.update(id, dto);
  }

  @Delete('keywords/:id')
  remove(@Param('id') id: string) {
    return this.keywordsService.remove(id);
  }

  @Post('keywords/:id/sync')
  syncKeyword(@Param('id') id: string, @Body() dto?: SyncKeywordDto) {
    return this.keywordsService.syncKeyword(id, Boolean(dto?.clearRaw));
  }

  @Post('keywords/:id/retry-source')
  retrySource(
    @Param('id') id: string,
    @Body() dto: RetryKeywordSourceDto
  ) {
    return this.keywordsService.retrySource(
      id,
      dto.source as
        | 'X / Twitter'
        | 'Instagram'
        | 'TikTok'
        | 'Threads'
        | 'Play Store'
        | 'Jurnal (OpenAlex)',
      Boolean(dto.clearRaw)
    );
  }

  @Post('keywords/:id/stop')
  stopKeyword(@Param('id') id: string) {
    return this.keywordsService.stopKeyword(id);
  }

  @Post('projects/:projectId/keywords/stop-all')
  stopAllForProject(@Param('projectId') projectId: string) {
    return this.keywordsService.stopAllForProject(projectId);
  }

  @Post('versions/:versionId/sync-all')
  syncAll(@Param('versionId') versionId: string) {
    return this.keywordsService.syncAll(versionId);
  }
}
