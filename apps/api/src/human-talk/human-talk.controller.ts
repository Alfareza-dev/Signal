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
  CreateMessageDto,
  CreatePointDto,
  ResolvePointDto,
  UpdatePointDto,
} from './human-talk.dto';
import { HumanTalkService } from './human-talk.service';

@UseGuards(JwtAuthGuard)
@Controller()
export class HumanTalkController {
  constructor(private readonly humanTalkService: HumanTalkService) {}

  @Post('versions/:versionId/points')
  createPoint(
    @Param('versionId') versionId: string,
    @Body() dto: CreatePointDto
  ) {
    return this.humanTalkService.createPoint(versionId, dto);
  }

  @Patch('points/:id')
  updatePoint(@Param('id') id: string, @Body() dto: UpdatePointDto) {
    return this.humanTalkService.updatePoint(id, dto);
  }

  @Delete('points/:id')
  deletePoint(@Param('id') id: string) {
    return this.humanTalkService.deletePoint(id);
  }

  @Post('points/:id/messages')
  addMessage(@Param('id') id: string, @Body() dto: CreateMessageDto) {
    return this.humanTalkService.addMessage(id, dto);
  }

  @Post('points/:id/messages/:messageId/apply')
  applyRevision(
    @Param('id') id: string,
    @Param('messageId') messageId: string
  ) {
    return this.humanTalkService.applyRevision(id, messageId);
  }

  @Post('points/:id/resolve')
  resolvePoint(@Param('id') id: string, @Body() dto: ResolvePointDto) {
    return this.humanTalkService.resolvePoint(id, dto);
  }
}
