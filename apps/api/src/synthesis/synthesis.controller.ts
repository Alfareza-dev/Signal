import { Body, Controller, Param, Post, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { ExtractSynthesisDto } from './synthesis.dto';
import { SynthesisService } from './synthesis.service';

@UseGuards(JwtAuthGuard)
@Controller('versions/:versionId')
export class SynthesisController {
  constructor(private readonly synthesisService: SynthesisService) {}

  @Post('clusters/run')
  runLocalClustering(@Param('versionId') versionId: string) {
    return this.synthesisService.runLocalClustering(versionId);
  }

  @Post('synthesis/extract')
  extractAndSynthesize(
    @Param('versionId') versionId: string,
    @Body() dto: ExtractSynthesisDto
  ) {
    return this.synthesisService.extractAndSynthesize(versionId, dto);
  }
}
