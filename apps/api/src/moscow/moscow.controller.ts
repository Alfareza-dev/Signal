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
import { CreateMoscowItemDto, UpdateMoscowItemDto } from './moscow.dto';
import { MoscowService } from './moscow.service';

@UseGuards(JwtAuthGuard)
@Controller()
export class MoscowController {
  constructor(private readonly moscowService: MoscowService) {}

  @Post('versions/:versionId/moscow')
  create(
    @Param('versionId') versionId: string,
    @Body() dto: CreateMoscowItemDto
  ) {
    return this.moscowService.create(versionId, dto);
  }

  @Patch('moscow/:id')
  update(@Param('id') id: string, @Body() dto: UpdateMoscowItemDto) {
    return this.moscowService.update(id, dto);
  }

  @Delete('moscow/:id')
  remove(@Param('id') id: string) {
    return this.moscowService.remove(id);
  }
}
