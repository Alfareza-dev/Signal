import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import {
  AutoTriageFindingsDto,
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
    return this.findingsService.exportCsv(versionId, {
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
    @Body() dto: CreateFindingDto
  ) {
    return this.findingsService.create(versionId, dto);
  }

  @Post('versions/:versionId/findings/bulk-status')
  bulkUpdateStatus(
    @Param('versionId') versionId: string,
    @Body() dto: BulkUpdateFindingsStatusDto
  ) {
    return this.findingsService.bulkUpdateStatus(
      versionId,
      dto.findingIds,
      dto.status
    );
  }

  @Post('versions/:versionId/findings/auto-triage')
  autoTriage(
    @Param('versionId') versionId: string,
    @Body() dto: AutoTriageFindingsDto
  ) {
    return this.findingsService.autoTriage(versionId, dto.mode);
  }

  @Patch('findings/:id')
  update(
    @Param('id') id: string,
    @Body() dto: UpdateFindingDto,
    @Query('versionId') versionId?: string
  ) {
    return this.findingsService.update(id, dto, versionId);
  }

  @Delete('findings/:id')
  remove(@Param('id') id: string, @Query('versionId') versionId?: string) {
    return this.findingsService.remove(id, versionId);
  }
}
