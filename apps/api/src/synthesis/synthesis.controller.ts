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
import {
  CreateManualClusterDto,
  ExtractSynthesisDto,
  UpdateClusterDto,
} from './synthesis.dto';
import { SynthesisService } from './synthesis.service';

@UseGuards(JwtAuthGuard)
@Controller()
export class SynthesisController {
  constructor(private readonly synthesisService: SynthesisService) {}

  @Post('versions/:versionId/clusters/run')
  runLocalClustering(@Param('versionId') versionId: string) {
    return this.synthesisService.runLocalClustering(versionId);
  }

  @Post('versions/:versionId/clusters')
  createManualCluster(
    @Param('versionId') versionId: string,
    @Body() dto: CreateManualClusterDto
  ) {
    return this.synthesisService.createManualCluster(versionId, dto);
  }

  @Patch('clusters/:id')
  updateCluster(@Param('id') id: string, @Body() dto: UpdateClusterDto) {
    return this.synthesisService.updateCluster(id, dto);
  }

  @Delete('clusters/:id')
  deleteCluster(@Param('id') id: string) {
    return this.synthesisService.deleteCluster(id);
  }

  @Post('versions/:versionId/synthesis/extract')
  extractAndSynthesize(
    @Param('versionId') versionId: string,
    @Body() dto: ExtractSynthesisDto
  ) {
    return this.synthesisService.extractAndSynthesize(versionId, dto);
  }
}
