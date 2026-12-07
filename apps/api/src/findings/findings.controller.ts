import {
  Body,
  Controller,
  Delete,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CreateFindingDto, UpdateFindingDto } from './findings.dto';
import { FindingsService } from './findings.service';

@UseGuards(JwtAuthGuard)
@Controller()
export class FindingsController {
  constructor(private readonly findingsService: FindingsService) {}

  @Post('versions/:versionId/findings')
  create(
    @Param('versionId') versionId: string,
    @Body() dto: CreateFindingDto
  ) {
    return this.findingsService.create(versionId, dto);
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
