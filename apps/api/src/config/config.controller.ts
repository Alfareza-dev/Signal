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
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import {
  CreateAccountDto,
  CreateSocialAccountSlotDto,
  ListLlmModelsDto,
  SocialConnectDto,
  TestLlmDto,
  UpdateAccountDto,
  UpdateSettingsDto,
  UpdateSocialAccountSlotDto,
  UpdateThresholdDto,
} from './config.dto';
import { ConfigService } from './config.service';

@UseGuards(JwtAuthGuard)
@Controller()
export class ConfigController {
  constructor(private readonly configService: ConfigService) {}

  @Get('settings')
  getSettings() {
    return this.configService.getSettings();
  }

  @Patch('settings')
  updateSettings(@Body() dto: UpdateSettingsDto) {
    return this.configService.updateSettings(dto);
  }

  @Get('config')
  getConfig() {
    return this.configService.getSettings();
  }

  @Patch('config')
  updateConfig(@Body() dto: UpdateSettingsDto) {
    return this.configService.updateSettings(dto);
  }

  @Delete('settings/ai-cache')
  clearAiCache() {
    return this.configService.clearAiCache();
  }

  @Post('settings/test-llm')
  testLlmConnection(@Body() dto: TestLlmDto) {
    return this.configService.testLlmConnection(dto);
  }

  @Post('config/ai/test')
  testAiConnection(@Body() dto: TestLlmDto) {
    return this.configService.testLlmConnection(dto);
  }

  @Post('settings/llm-models')
  listLlmModels(@Body() dto: ListLlmModelsDto) {
    return this.configService.listLlmModels(dto);
  }

  @Get('settings/social-accounts')
  listSocialAccounts(@Query('platform') platform?: string) {
    return this.configService.listSocialAccounts(platform);
  }

  @Post('settings/social-accounts')
  createSocialAccountSlot(@Body() dto: CreateSocialAccountSlotDto) {
    return this.configService.createSocialAccountSlot(dto);
  }

  @Patch('settings/social-accounts/:id')
  updateSocialAccountSlot(
    @Param('id') id: string,
    @Body() dto: UpdateSocialAccountSlotDto
  ) {
    return this.configService.updateSocialAccountSlot(id, dto);
  }

  @Delete('settings/social-accounts/:id')
  deleteSocialAccountSlot(@Param('id') id: string) {
    return this.configService.deleteSocialAccountSlot(id);
  }

  @Post('settings/social-connect')
  connectSocialAccount(@Body() dto: SocialConnectDto) {
    return this.configService.connectSocialAccount(dto);
  }

  @Post('settings/social-disconnect/:platform')
  disconnectSocialAccount(
    @Param('platform') platform: string,
    @Query('accountId') accountId?: string
  ) {
    return this.configService.disconnectSocialAccount(platform, accountId);
  }

  @Post('settings/social-test/:platform')
  testSocialSession(
    @Param('platform') platform: string,
    @Query('accountId') accountId?: string
  ) {
    return this.configService.testSocialSession(platform, accountId);
  }

  @Get('thresholds')
  getThresholds() {
    return this.configService.getThresholds();
  }

  @Patch('thresholds')
  updateThresholds(@Body() dto: UpdateThresholdDto) {
    return this.configService.updateThresholds(dto);
  }

  @Get(['config/monitored-accounts/search', 'monitored-accounts/search'])
  searchMonitoredAccounts(
    @Query('platform') platform?: string,
    @Query('q') q?: string
  ) {
    return this.configService.searchMonitoredAccountCandidates(platform, q);
  }

  @Get('monitored-accounts')
  listMonitoredAccounts() {
    return this.configService.listMonitoredAccounts();
  }

  @Post('monitored-accounts')
  createMonitoredAccount(@Body() dto: CreateAccountDto) {
    return this.configService.createMonitoredAccount(dto);
  }

  @Patch('monitored-accounts/:id')
  updateMonitoredAccount(
    @Param('id') id: string,
    @Body() dto: UpdateAccountDto
  ) {
    return this.configService.updateMonitoredAccount(id, dto);
  }

  @Delete('monitored-accounts/:id')
  deleteMonitoredAccount(@Param('id') id: string) {
    return this.configService.deleteMonitoredAccount(id);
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
    res.send(result.buffer);
  }
}
