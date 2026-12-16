import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import {
  AuthenticatedRequest,
  requireActorId,
} from '../prisma/ownership.service';
import {
  CreateAccountDto,
  CreateSocialAccountSlotDto,
  ListLlmModelsDto,
  RemoteLoginStartDto,
  SocialConnectDto,
  TestLlmDto,
  UpdateAccountDto,
  UpdateSettingsDto,
  UpdateSocialAccountSlotDto,
  UpdateThresholdDto,
} from './config.dto';
import { ConfigService } from './config.service';
import { RemoteLoginService } from './remote-login.service';

@UseGuards(JwtAuthGuard)
@Controller()
export class ConfigController {
  constructor(
    private readonly configService: ConfigService,
    private readonly remoteLogin: RemoteLoginService
  ) {}

  @Get('settings')
  getSettings(@Req() req: AuthenticatedRequest) {
    return this.configService.getSettings(requireActorId(req));
  }

  @Patch('settings')
  updateSettings(
    @Req() req: AuthenticatedRequest,
    @Body() dto: UpdateSettingsDto
  ) {
    return this.configService.updateSettings(requireActorId(req), dto);
  }

  @Get('config')
  getConfig(@Req() req: AuthenticatedRequest) {
    return this.configService.getSettings(requireActorId(req));
  }

  @Patch('config')
  updateConfig(
    @Req() req: AuthenticatedRequest,
    @Body() dto: UpdateSettingsDto
  ) {
    return this.configService.updateSettings(requireActorId(req), dto);
  }

  @Delete('settings/ai-cache')
  clearAiCache(@Req() req: AuthenticatedRequest) {
    return this.configService.clearAiCache(requireActorId(req));
  }

  @Post('settings/test-llm')
  testLlmConnection(
    @Req() req: AuthenticatedRequest,
    @Body() dto: TestLlmDto
  ) {
    return this.configService.testLlmConnection(requireActorId(req), dto);
  }

  @Post('config/ai/test')
  testAiConnection(
    @Req() req: AuthenticatedRequest,
    @Body() dto: TestLlmDto
  ) {
    return this.configService.testLlmConnection(requireActorId(req), dto);
  }

  @Post('settings/llm-models')
  listLlmModels(
    @Req() req: AuthenticatedRequest,
    @Body() dto: ListLlmModelsDto
  ) {
    return this.configService.listLlmModels(requireActorId(req), dto);
  }

  @Get('settings/social-accounts')
  listSocialAccounts(
    @Req() req: AuthenticatedRequest,
    @Query('platform') platform?: string
  ) {
    return this.configService.listSocialAccounts(requireActorId(req), platform);
  }

  @Post('settings/social-accounts')
  createSocialAccountSlot(
    @Req() req: AuthenticatedRequest,
    @Body() dto: CreateSocialAccountSlotDto
  ) {
    return this.configService.createSocialAccountSlot(requireActorId(req), dto);
  }

  @Patch('settings/social-accounts/:id')
  updateSocialAccountSlot(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() dto: UpdateSocialAccountSlotDto
  ) {
    return this.configService.updateSocialAccountSlot(
      requireActorId(req),
      id,
      dto
    );
  }

  @Delete('settings/social-accounts/:id')
  deleteSocialAccountSlot(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string
  ) {
    return this.configService.deleteSocialAccountSlot(requireActorId(req), id);
  }

  @Post('settings/social-connect')
  connectSocialAccount(
    @Req() req: AuthenticatedRequest,
    @Body() dto: SocialConnectDto
  ) {
    return this.configService.connectSocialAccount(requireActorId(req), dto);
  }

  @Post('settings/social-remote-login')
  startRemoteLogin(
    @Req() req: AuthenticatedRequest,
    @Body() dto: RemoteLoginStartDto
  ) {
    return this.remoteLogin.start(requireActorId(req), dto.platform, {
      accountId: dto.accountId,
      label: dto.label,
    });
  }

  @Get('settings/social-remote-login/:sessionId/stream')
  async streamRemoteLogin(
    @Req() req: AuthenticatedRequest,
    @Param('sessionId') sessionId: string,
    @Res() res: Response
  ) {
    const userId = requireActorId(req);
    // 404 before any SSE headers when the caller does not own the session.
    await this.remoteLogin.requireOwnedMeta(userId, sessionId);

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const safeWrite = (chunk: string) => {
      if (res.writableEnded || res.destroyed) return;
      res.write(chunk);
    };
    safeWrite(`: connected\n\n`);
    let unsubscribe: (() => void) | null = null;
    try {
      unsubscribe = await this.remoteLogin.subscribe(userId, sessionId, (raw) => {
        safeWrite(`data: ${raw}\n\n`);
      });
    } catch {
      if (!res.writableEnded) res.end();
      return;
    }

    const keepalive = setInterval(() => safeWrite(`: ping\n\n`), 15_000);
    // res 'close' fires when the client disconnects; req 'close' can fire as
    // soon as the (empty) GET body has been read.
    res.on('close', () => {
      clearInterval(keepalive);
      unsubscribe?.();
      if (!res.writableEnded) res.end();
    });
  }

  @Post('settings/social-remote-login/:sessionId/input')
  sendRemoteLoginInput(
    @Req() req: AuthenticatedRequest,
    @Param('sessionId') sessionId: string,
    @Body() body: { events?: unknown }
  ) {
    return this.remoteLogin.sendInput(
      requireActorId(req),
      sessionId,
      body?.events
    );
  }

  @Post('settings/social-remote-login/:sessionId/cancel')
  cancelRemoteLogin(
    @Req() req: AuthenticatedRequest,
    @Param('sessionId') sessionId: string
  ) {
    return this.remoteLogin.cancel(requireActorId(req), sessionId);
  }

  @Post('settings/social-disconnect/:platform')
  disconnectSocialAccount(
    @Req() req: AuthenticatedRequest,
    @Param('platform') platform: string,
    @Query('accountId') accountId?: string
  ) {
    return this.configService.disconnectSocialAccount(
      requireActorId(req),
      platform,
      accountId
    );
  }

  @Post('settings/social-test/:platform')
  testSocialSession(
    @Req() req: AuthenticatedRequest,
    @Param('platform') platform: string,
    @Query('accountId') accountId?: string
  ) {
    return this.configService.testSocialSession(
      requireActorId(req),
      platform,
      accountId
    );
  }

  @Get('thresholds')
  getThresholds(@Req() req: AuthenticatedRequest) {
    return this.configService.getThresholds(requireActorId(req));
  }

  @Patch('thresholds')
  updateThresholds(
    @Req() req: AuthenticatedRequest,
    @Body() dto: UpdateThresholdDto
  ) {
    return this.configService.updateThresholds(requireActorId(req), dto);
  }

  @Get(['config/monitored-accounts/search', 'monitored-accounts/search'])
  searchMonitoredAccounts(
    @Req() req: AuthenticatedRequest,
    @Query('platform') platform?: string,
    @Query('q') q?: string
  ) {
    return this.configService.searchMonitoredAccountCandidates(
      requireActorId(req),
      platform,
      q
    );
  }

  @Get('monitored-accounts')
  listMonitoredAccounts(@Req() req: AuthenticatedRequest) {
    return this.configService.listMonitoredAccounts(requireActorId(req));
  }

  @Post('monitored-accounts')
  createMonitoredAccount(
    @Req() req: AuthenticatedRequest,
    @Body() dto: CreateAccountDto
  ) {
    return this.configService.createMonitoredAccount(requireActorId(req), dto);
  }

  @Patch('monitored-accounts/:id')
  updateMonitoredAccount(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() dto: UpdateAccountDto
  ) {
    return this.configService.updateMonitoredAccount(
      requireActorId(req),
      id,
      dto
    );
  }

  @Delete('monitored-accounts/:id')
  deleteMonitoredAccount(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string
  ) {
    return this.configService.deleteMonitoredAccount(requireActorId(req), id);
  }
}

@Controller('config/avatar-proxy')
export class AvatarProxyController {
  constructor(private readonly configService: ConfigService) {}

  @Get()
  async proxyAvatar(
    @Query('url') url: string | undefined,
    @Res() res: Response
  ) {
    if (!url) {
      throw new BadRequestException('Parameter url wajib diisi.');
    }
    const result = await this.configService.proxyAvatarImage(url);
    if (!result) {
      throw new NotFoundException('Avatar tidak tersedia atau domain tidak diizinkan.');
    }
    res.setHeader('Content-Type', result.contentType);
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    // Konten dari CDN pihak ketiga (bisa image/svg+xml): jangan izinkan skrip
    // berjalan jika URL proxy dibuka langsung di origin API.
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    res.send(result.buffer);
  }
}
