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
  CreateMessageDto,
  CreatePointDto,
  ResolveMessageDto,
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
    @Req() req: AuthenticatedRequest,
    @Body() dto: CreatePointDto
  ) {
    return this.humanTalkService.createPoint(
      versionId,
      requireActorId(req),
      dto
    );
  }

  @Patch('points/:id')
  updatePoint(
    @Param('id') id: string,
    @Req() req: AuthenticatedRequest,
    @Body() dto: UpdatePointDto
  ) {
    return this.humanTalkService.updatePoint(id, requireActorId(req), dto);
  }

  @Delete('points/:id')
  deletePoint(@Param('id') id: string, @Req() req: AuthenticatedRequest) {
    return this.humanTalkService.deletePoint(id, requireActorId(req));
  }

  @Post('points/:id/messages')
  addMessage(
    @Param('id') id: string,
    @Req() req: AuthenticatedRequest,
    @Body() dto: CreateMessageDto
  ) {
    return this.humanTalkService.addMessage(id, requireActorId(req), dto);
  }

  @Post('points/:id/messages/:messageId/apply')
  applyRevision(
    @Param('id') id: string,
    @Param('messageId') messageId: string,
    @Req() req: AuthenticatedRequest
  ) {
    return this.humanTalkService.applyRevision(
      id,
      requireActorId(req),
      messageId
    );
  }

  @Post('points/:id/resolve')
  resolvePoint(
    @Param('id') id: string,
    @Req() req: AuthenticatedRequest,
    @Body() dto: ResolvePointDto
  ) {
    return this.humanTalkService.resolvePoint(id, requireActorId(req), dto);
  }

  @Patch('points/:id/messages/:messageId')
  resolveMessage(
    @Param('id') id: string,
    @Param('messageId') messageId: string,
    @Req() req: AuthenticatedRequest,
    @Body() dto: ResolveMessageDto
  ) {
    return this.humanTalkService.resolveMessage(
      id,
      messageId,
      requireActorId(req),
      { resolved: dto.resolved, text: dto.text }
    );
  }

  @Delete('points/:id/messages/:messageId')
  deleteMessage(
    @Param('id') id: string,
    @Param('messageId') messageId: string,
    @Req() req: AuthenticatedRequest
  ) {
    return this.humanTalkService.deleteMessage(
      id,
      messageId,
      requireActorId(req)
    );
  }
}
