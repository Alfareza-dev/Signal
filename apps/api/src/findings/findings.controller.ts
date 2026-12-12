import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import {
  AuthenticatedRequest,
  requireActorId,
} from '../prisma/ownership.service';
import {
  AutoTriageFindingsDto,
  BulkUpdateFindingsAnalysisDto,
  BulkUpdateFindingsStatusDto,
  CreateFindingDto,
  UpdateFindingDto,
} from './findings.dto';
import { FindingsService } from './findings.service';

@UseGuards(JwtAuthGuard)
@Controller()
export class FindingsController {
  constructor(private readonly findingsService: FindingsService) {}

  @Get('versions/:versionId/findings/export')
  exportCsv(
    @Param('versionId') versionId: string,
    @Req() req: AuthenticatedRequest,
    @Query('anonymize') anonymize?: string,
    @Query('keywordId') keywordId?: string,
    @Query('status') status?: string,
    @Query('source') source?: string,
    @Query('q') q?: string,
    @Query('codes') codes?: string
  ) {
    const parsedCodes = codes
      ? codes
          .split(',')
          .map((c) => c.trim())
          .filter(Boolean)
      : undefined;
    return this.findingsService.exportCsv(versionId, requireActorId(req), {
      anonymize: anonymize === '1' || anonymize === 'true',
      keywordId,
      status,
      source,
      q,
      codes: parsedCodes,
    });
  }

  @Post('versions/:versionId/findings')
  create(
    @Param('versionId') versionId: string,
    @Req() req: AuthenticatedRequest,
    @Body() dto: CreateFindingDto
  ) {
    return this.findingsService.create(versionId, requireActorId(req), dto);
  }

  @Post('versions/:versionId/findings/bulk-status')
  bulkUpdateStatus(
    @Param('versionId') versionId: string,
    @Req() req: AuthenticatedRequest,
    @Body() dto: BulkUpdateFindingsStatusDto
  ) {
    return this.findingsService.bulkUpdateStatus(
      versionId,
      requireActorId(req),
      dto.findingIds,
      dto.status,
      dto.isIncludedInAnalysis
    );
  }

  @Post('versions/:versionId/findings/bulk-analysis')
  bulkUpdateAnalysis(
    @Param('versionId') versionId: string,
    @Req() req: AuthenticatedRequest,
    @Body() dto: BulkUpdateFindingsAnalysisDto
  ) {
    return this.findingsService.bulkUpdateAnalysis(
      versionId,
      requireActorId(req),
      dto.findingIds,
      dto.isIncludedInAnalysis
    );
  }

  @Post('versions/:versionId/findings/auto-triage')
  autoTriage(
    @Param('versionId') versionId: string,
    @Req() req: AuthenticatedRequest,
    @Body() dto: AutoTriageFindingsDto
  ) {
    return this.findingsService.autoTriage(
      versionId,
      requireActorId(req),
      dto.mode
    );
  }

  @Patch('findings/:id')
  update(
    @Param('id') id: string,
    @Req() req: AuthenticatedRequest,
    @Body() dto: UpdateFindingDto,
    @Query('versionId') versionId?: string
  ) {
    return this.findingsService.update(id, requireActorId(req), dto, versionId);
  }

  @Delete('findings/:id')
  remove(
    @Param('id') id: string,
    @Req() req: AuthenticatedRequest,
    @Query('versionId') versionId?: string
  ) {
    return this.findingsService.remove(id, requireActorId(req), versionId);
  }
}
