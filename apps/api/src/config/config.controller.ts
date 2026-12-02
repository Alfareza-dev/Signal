import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import {
  CreateAccountDto,
  TestLlmDto,
  UpdateAccountDto,
  UpdateSettingsDto,
  UpdateThresholdDto,
} from './config.dto';
import { ConfigService } from './config.service';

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

  @Post('settings/test-llm')
  testLlmConnection(@Body() dto: TestLlmDto) {
    return this.configService.testLlmConnection(dto);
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
