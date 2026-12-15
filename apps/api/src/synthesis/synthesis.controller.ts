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
import {
  AutoPopulateEmpathyMapDto,
  ClusterBulkTriageDto,
  CreateManualClusterDto,
  ExtractSynthesisDto,
  ImportSynthesisJsonDto,
  RunLocalClusteringDto,
  UpdateClusterDto,
} from './synthesis.dto';
import { SynthesisService } from './synthesis.service';

@UseGuards(JwtAuthGuard)
@Controller()
export class SynthesisController {
  constructor(private readonly synthesisService: SynthesisService) {}

  @Post('versions/:versionId/clusters/run')
  runLocalClustering(
    @Param('versionId') versionId: string,
    @Req() req: AuthenticatedRequest,
    @Body() dto?: RunLocalClusteringDto
  ) {
    return this.synthesisService.runLocalClustering(
      versionId,
      requireActorId(req),
      dto
    );
  }

  @Post('versions/:versionId/clusters')
  createManualCluster(
    @Param('versionId') versionId: string,
    @Req() req: AuthenticatedRequest,
    @Body() dto: CreateManualClusterDto
  ) {
    return this.synthesisService.createManualCluster(
      versionId,
      requireActorId(req),
      dto
    );
  }

  @Patch('clusters/:id')
  updateCluster(
    @Param('id') id: string,
    @Req() req: AuthenticatedRequest,
    @Body() dto: UpdateClusterDto
  ) {
    return this.synthesisService.updateCluster(id, requireActorId(req), dto);
  }

  @Delete('clusters/:id')
  deleteCluster(@Param('id') id: string, @Req() req: AuthenticatedRequest) {
    return this.synthesisService.deleteCluster(id, requireActorId(req));
  }

  @Post('clusters/:id/triage')
  triageCluster(
    @Param('id') id: string,
    @Req() req: AuthenticatedRequest,
    @Body() dto: ClusterBulkTriageDto
  ) {
    return this.synthesisService.triageCluster(
      id,
      requireActorId(req),
      dto.status
    );
  }

  @Post('versions/:versionId/synthesis/extract')
  extractAndSynthesize(
    @Param('versionId') versionId: string,
    @Req() req: AuthenticatedRequest,
    @Body() dto: ExtractSynthesisDto
  ) {
    return this.synthesisService.extractAndSynthesize(
      versionId,
      requireActorId(req),
      dto
    );
  }

  @Post('versions/:versionId/synthesis/generate')
  generateSynthesis(
    @Param('versionId') versionId: string,
    @Req() req: AuthenticatedRequest,
    @Body() dto: ExtractSynthesisDto
  ) {
    return this.synthesisService.extractAndSynthesize(
      versionId,
      requireActorId(req),
      dto
    );
  }

  @Post('versions/:versionId/synthesis/import-json')
  importSynthesisJson(
    @Param('versionId') versionId: string,
    @Req() req: AuthenticatedRequest,
    @Body() dto: ImportSynthesisJsonDto
  ) {
    return this.synthesisService.importSynthesisJson(
      versionId,
      requireActorId(req),
      dto as Record<string, unknown>
    );
  }

  @Post('versions/:versionId/empathy-map/auto-populate')
  autoPopulateEmpathyMap(
    @Param('versionId') versionId: string,
    @Req() req: AuthenticatedRequest,
    @Body() dto?: AutoPopulateEmpathyMapDto
  ) {
    return this.synthesisService.autoPopulateEmpathyMap(
      versionId,
      requireActorId(req),
      dto
    );
  }

  @Delete('versions/:versionId/empathy-map/ai-drafts')
  clearEmpathyAiDrafts(
    @Param('versionId') versionId: string,
    @Req() req: AuthenticatedRequest
  ) {
    return this.synthesisService.clearEmpathyAiDrafts(
      versionId,
      requireActorId(req)
    );
  }
}
