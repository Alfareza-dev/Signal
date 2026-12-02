import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { TestLlmResponseDto } from '@signal/shared';
import { LlmClientService } from '../ai/llm-client.service';
import { PrismaService } from '../prisma/prisma.service';
import {
  CreateAccountDto,
  TestLlmDto,
  UpdateAccountDto,
  UpdateSettingsDto,
  UpdateThresholdDto,
} from './config.dto';

@Injectable()
export class ConfigService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly llmClient: LlmClientService
  ) {}

  async getSettings() {
    const existing = await this.prisma.workspaceSetting.findUnique({
      where: { id: 'default' },
    });
    if (existing) return existing;

    return this.prisma.workspaceSetting.create({
      data: {
        id: 'default',
        enabledSources: {
          twitter: true,
          instagram: true,
          tiktok: true,
          threads: true,
          playStore: true,
          openAlex: true,
        },
        scraperProvider: 'builtin',
        apifyApiToken: '',
        sessionCookies: {},
        pdfSections: {
          keywords: true,
          empathySummary: true,
          humanTalkAccuracy: true,
          researchNotes: true,
          evidenceQuotes: true,
        },
      },
    });
  }

  async updateSettings(dto: UpdateSettingsDto) {
    await this.getSettings();
    const data: Prisma.WorkspaceSettingUpdateInput = {
      ...dto,
      enabledSources: dto.enabledSources as Prisma.InputJsonValue | undefined,
      sessionCookies: dto.sessionCookies as Prisma.InputJsonValue | undefined,
      pdfSections: dto.pdfSections as Prisma.InputJsonValue | undefined,
    };
    return this.prisma.workspaceSetting.update({
      where: { id: 'default' },
      data,
    });
  }

  async getThresholds() {
    const existing = await this.prisma.thresholdConfig.findUnique({
      where: { id: 'default' },
    });
    if (existing) return existing;

    return this.prisma.thresholdConfig.create({
      data: {
        id: 'default',
        scoreThreshold: 10,
        parameters: [],
      },
    });
  }

  async updateThresholds(dto: UpdateThresholdDto) {
    await this.getThresholds();
    return this.prisma.thresholdConfig.update({
      where: { id: 'default' },
      data: {
        scoreThreshold: dto.scoreThreshold,
        parameters: dto.parameters as Prisma.InputJsonValue | undefined,
      },
    });
  }

  async listMonitoredAccounts() {
    return this.prisma.monitoredAccount.findMany({
      orderBy: { createdAt: 'desc' },
    });
  }

  async createMonitoredAccount(dto: CreateAccountDto) {
    const normalizedHandle = dto.handle.startsWith('@')
      ? dto.handle.trim()
      : `@${dto.handle.trim()}`;

    return this.prisma.monitoredAccount.create({
      data: {
        handle: normalizedHandle,
        platform: dto.platform,
        category: dto.category,
        active: dto.active ?? true,
        lastChecked: new Date().toISOString().slice(0, 10),
      },
    });
  }

  async updateMonitoredAccount(id: string, dto: UpdateAccountDto) {
    const existing = await this.prisma.monitoredAccount.findUnique({
      where: { id },
    });
    if (!existing) {
      throw new NotFoundException(`Akun pantauan ${id} tidak ditemukan.`);
    }

    return this.prisma.monitoredAccount.update({
      where: { id },
      data: {
        handle: dto.handle,
        platform: dto.platform,
        category: dto.category,
        active: dto.active,
        lastChecked: dto.lastChecked,
      },
    });
  }

  async deleteMonitoredAccount(id: string) {
    const existing = await this.prisma.monitoredAccount.findUnique({
      where: { id },
    });
    if (!existing) {
      throw new NotFoundException(`Akun pantauan ${id} tidak ditemukan.`);
    }
    await this.prisma.monitoredAccount.delete({ where: { id } });
    return { deleted: true, id };
  }

  async testLlmConnection(dto: TestLlmDto): Promise<TestLlmResponseDto> {
    let saved: {
      llmProvider?: string;
      apiKey?: string;
      ollamaBaseUrl?: string;
      temperature?: number;
      maxOutputTokens?: number;
      strictStructuredJson?: boolean;
    } | null = null;

    try {
      saved = await this.prisma.workspaceSetting.findUnique({
        where: { id: 'default' },
      });
    } catch {
      // Allow testing LLM credentials even when PostgreSQL is offline!
    }

    return this.llmClient.testConnection({
      llmProvider: dto.llmProvider || saved?.llmProvider || 'gemini-flash-lite',
      apiKey: dto.apiKey !== undefined ? dto.apiKey : saved?.apiKey || '',
      ollamaBaseUrl:
        dto.ollamaBaseUrl || saved?.ollamaBaseUrl || 'http://localhost:11434',
      temperature: dto.temperature ?? saved?.temperature ?? 0.2,
      maxOutputTokens: saved?.maxOutputTokens ?? 1500,
      strictStructuredJson:
        dto.strictStructuredJson ?? saved?.strictStructuredJson ?? true,
    });
  }
}
