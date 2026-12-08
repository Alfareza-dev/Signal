import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import {
  CreateAccountDto,
  ListLlmModelsDto,
  SocialConnectDto,
  TestLlmDto,
  UpdateAccountDto,
  UpdateSettingsDto,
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

  @Delete('settings/ai-cache')
  clearAiCache() {
    return this.configService.clearAiCache();
  }

  @Post('settings/test-llm')
  testLlmConnection(@Body() dto: TestLlmDto) {
    return this.configService.testLlmConnection(dto);
  }

  @Post('settings/llm-models')
  listLlmModels(@Body() dto: ListLlmModelsDto) {
    return this.configService.listLlmModels(dto);
  }

  @Post('settings/social-connect')
  connectSocialAccount(@Body() dto: SocialConnectDto) {
    return this.configService.connectSocialAccount(dto);
  }

  @Post('settings/social-disconnect/:platform')
  disconnectSocialAccount(@Param('platform') platform: string) {
    return this.configService.disconnectSocialAccount(platform);
  }

  @Post('settings/social-test/:platform')
  testSocialSession(@Param('platform') platform: string) {
    return this.configService.testSocialSession(platform);
  }

  @Get('thresholds')
  getThresholds() {
    return this.configService.getThresholds();
  }

  @Patch('thresholds')
  updateThresholds(@Body() dto: UpdateThresholdDto) {
    return this.configService.updateThresholds(dto);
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
