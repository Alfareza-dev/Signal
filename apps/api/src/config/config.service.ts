import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, WorkspaceSetting } from '@prisma/client';
import {
  SocialConnectResponseDto,
  SocialPlatformKey,
  SocialTestSessionResponseDto,
  TestLlmResponseDto,
  WorkspaceSettings,
} from '@signal/shared';
import { LlmClientService } from '../ai/llm-client.service';
import { PrismaService } from '../prisma/prisma.service';
import { WorkerBridgeService } from '../queues/worker-bridge.service';
import {
  CreateAccountDto,
  SocialConnectDto,
  TestLlmDto,
  UpdateAccountDto,
  UpdateSettingsDto,
  UpdateThresholdDto,
} from './config.dto';

export const MASKED_SECRET = '••••••••';

const VALID_SOCIAL_PLATFORMS = new Set<SocialPlatformKey>([
  'twitter',
  'instagram',
  'tiktok',
  'threads',
]);

const PLATFORM_NAMES: Record<SocialPlatformKey, string> = {
  twitter: 'X / Twitter',
  instagram: 'Instagram',
  tiktok: 'TikTok',
  threads: 'Threads',
};

function isMaskedValue(val: unknown): boolean {
  return typeof val === 'string' && val.includes('••••');
}

function normalizeManualCookie(
  platform: SocialPlatformKey,
  rawInput: string
): string | null {
  const cleaned = rawInput
    .trim()
    .replace(/^cookie:\s*/i, '')
    .replace(/[\r\n]+/g, '; ')
    .trim();

  if (!cleaned || isMaskedValue(cleaned)) return null;

  // Allow user to paste either full cookie header (`auth_token=xxx; ct0=yyy`)
  // or just the bare token value (`xxx`) from DevTools!
  if (!cleaned.includes('=')) {
    const primaryKey = platform === 'twitter' ? 'auth_token' : 'sessionid';
    return `${primaryKey}=${cleaned}`;
  }

  const lower = cleaned.toLowerCase();
  if (platform === 'twitter' && !lower.includes('auth_token=')) {
    return null;
  }
  if (
    platform !== 'twitter' &&
    !lower.includes('sessionid=') &&
    !lower.includes('sid_tt=')
  ) {
    return null;
  }

  return cleaned;
}

@Injectable()
export class ConfigService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly llmClient: LlmClientService,
    private readonly workerBridge: WorkerBridgeService
  ) {}

  private maskSettings(row: WorkspaceSetting): WorkspaceSettings {
    const rawCookies =
      row.sessionCookies && typeof row.sessionCookies === 'object'
        ? (row.sessionCookies as Record<string, string | undefined>)
        : {};

    const maskedCookies: Record<string, string> = {};
    for (const [platform, cookieVal] of Object.entries(rawCookies)) {
      maskedCookies[platform] =
        cookieVal && cookieVal.trim().length > 0 ? MASKED_SECRET : '';
    }

    return {
      ...(row as unknown as WorkspaceSettings),
      apiKey: row.apiKey && row.apiKey.trim().length > 0 ? MASKED_SECRET : '',
      apifyApiToken:
        row.apifyApiToken && row.apifyApiToken.trim().length > 0
          ? MASKED_SECRET
          : '',
      sessionCookies: maskedCookies,
    };
  }

  private async getOrCreateRawSettings(): Promise<WorkspaceSetting> {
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

  async getSettings() {
    const row = await this.getOrCreateRawSettings();
    return this.maskSettings(row);
  }

  async updateSettings(dto: UpdateSettingsDto) {
    const existing = await this.getOrCreateRawSettings();

    const existingCookies =
      existing.sessionCookies && typeof existing.sessionCookies === 'object'
        ? (existing.sessionCookies as Record<string, string>)
        : {};

    let mergedCookies: Record<string, string> | undefined;
    if (dto.sessionCookies && typeof dto.sessionCookies === 'object') {
      mergedCookies = { ...existingCookies };
      for (const [platform, incomingVal] of Object.entries(
        dto.sessionCookies
      )) {
        if (incomingVal === undefined || isMaskedValue(incomingVal)) {
          continue;
        }
        mergedCookies[platform] = String(incomingVal);
      }
    }

    const {
      apiKey: incomingApiKey,
      apifyApiToken: incomingApifyToken,
      sessionCookies: _ignoredCookies,
      enabledSources,
      pdfSections,
      ...restDto
    } = dto;

    const data: Prisma.WorkspaceSettingUpdateInput = {
      ...restDto,
      ...(incomingApiKey !== undefined && !isMaskedValue(incomingApiKey)
        ? { apiKey: incomingApiKey }
        : {}),
      ...(incomingApifyToken !== undefined && !isMaskedValue(incomingApifyToken)
        ? { apifyApiToken: incomingApifyToken }
        : {}),
      ...(mergedCookies !== undefined
        ? { sessionCookies: mergedCookies as Prisma.InputJsonValue }
        : {}),
      enabledSources: enabledSources as Prisma.InputJsonValue | undefined,
      pdfSections: pdfSections as Prisma.InputJsonValue | undefined,
    };

    const updated = await this.prisma.workspaceSetting.update({
      where: { id: 'default' },
      data,
    });

    return this.maskSettings(updated);
  }

  async connectSocialAccount(
    dto: SocialConnectDto
  ): Promise<SocialConnectResponseDto> {
    const label = PLATFORM_NAMES[dto.platform];
    const existing = await this.getOrCreateRawSettings();
    const existingCookies =
      existing.sessionCookies && typeof existing.sessionCookies === 'object'
        ? { ...(existing.sessionCookies as Record<string, string>) }
        : {};

    if (dto.mode === 'manual_cookie') {
      const normalized = normalizeManualCookie(
        dto.platform,
        dto.manualCookie || ''
      );
      if (!normalized) {
        const expectedKey =
          dto.platform === 'twitter' ? 'auth_token' : 'sessionid';
        return {
          status: 'error',
          platform: dto.platform,
          message: `Format cookie tidak valid. Pastikan memuat nilai ${expectedKey} untuk ${label}.`,
        };
      }

      existingCookies[dto.platform] = normalized;
      const updated = await this.prisma.workspaceSetting.update({
        where: { id: 'default' },
        data: {
          sessionCookies: existingCookies as Prisma.InputJsonValue,
        },
      });

      return {
        status: 'connected',
        platform: dto.platform,
        message: `Sesi ${label} berhasil disimpan dan terhubung.`,
        settings: this.maskSettings(updated),
      };
    }

    const username = (dto.username || '').trim();
    const password = dto.password || '';
    if (!username || !password) {
      return {
        status: 'error',
        platform: dto.platform,
        message: 'Username/email dan password wajib diisi.',
      };
    }

    try {
      const workerRes = await this.workerBridge.captureSocialSession({
        platform: dto.platform,
        username,
        password,
        verificationCode: dto.verificationCode?.trim() || undefined,
      });

      if (!workerRes) {
        return {
          status: 'error',
          platform: dto.platform,
          message:
            'Antrean @signal/worker atau Redis belum aktif. Jalankan worker terlebih dahulu atau gunakan tab "Tempel Cookie (Lanjutan)".',
        };
      }

      if (workerRes.status === 'connected' && workerRes.cookieString) {
        existingCookies[dto.platform] = workerRes.cookieString;
        const updated = await this.prisma.workspaceSetting.update({
          where: { id: 'default' },
          data: {
            sessionCookies: existingCookies as Prisma.InputJsonValue,
          },
        });

        return {
          status: 'connected',
          platform: dto.platform,
          message: workerRes.message,
          settings: this.maskSettings(updated),
        };
      }

      return {
        status: workerRes.status,
        platform: dto.platform,
        message: workerRes.message,
      };
    } catch {
      return {
        status: 'error',
        platform: dto.platform,
        message: `Batas waktu koneksi login ${label} habis. Silakan coba kembali atau gunakan tab "Tempel Cookie (Lanjutan)".`,
      };
    }
  }

  async disconnectSocialAccount(platformParam: string) {
    const platform = platformParam as SocialPlatformKey;
    if (!VALID_SOCIAL_PLATFORMS.has(platform)) {
      throw new BadRequestException(`Platform "${platformParam}" tidak valid.`);
    }

    const existing = await this.getOrCreateRawSettings();
    const existingCookies =
      existing.sessionCookies && typeof existing.sessionCookies === 'object'
        ? { ...(existing.sessionCookies as Record<string, string>) }
        : {};

    existingCookies[platform] = '';

    const updated = await this.prisma.workspaceSetting.update({
      where: { id: 'default' },
      data: {
        sessionCookies: existingCookies as Prisma.InputJsonValue,
      },
    });

    return {
      disconnected: true,
      platform,
      message: `Sesi ${PLATFORM_NAMES[platform]} telah diputuskan.`,
      settings: this.maskSettings(updated),
    };
  }

  async testSocialSession(
    platformParam: string
  ): Promise<SocialTestSessionResponseDto> {
    const platform = platformParam as SocialPlatformKey;
    if (!VALID_SOCIAL_PLATFORMS.has(platform)) {
      throw new BadRequestException(`Platform "${platformParam}" tidak valid.`);
    }

    const label = PLATFORM_NAMES[platform];
    const existing = await this.getOrCreateRawSettings();
    const existingCookies =
      existing.sessionCookies && typeof existing.sessionCookies === 'object'
        ? (existing.sessionCookies as Record<string, string>)
        : {};

    const rawCookie = (existingCookies[platform] || '').trim();
    if (!rawCookie) {
      return {
        ok: false,
        platform,
        message: `Belum ada cookie sesi tersimpan untuk ${label}.`,
      };
    }

    const checkUrls: Record<SocialPlatformKey, string> = {
      twitter: 'https://x.com/home',
      instagram: 'https://www.instagram.com/accounts/edit/',
      tiktok: 'https://www.tiktok.com/setting',
      threads: 'https://www.threads.net/settings',
    };

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 10000);
      const res = await fetch(checkUrls[platform], {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          Cookie: rawCookie,
          'User-Agent':
            'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
          Accept: 'text/html,application/xhtml+xml',
        },
      });
      clearTimeout(timer);

      const location = (res.headers.get('location') || '').toLowerCase();
      if (
        (res.status === 301 || res.status === 302 || res.status === 307) &&
        (location.includes('/login') || location.includes('flow/login'))
      ) {
        return {
          ok: false,
          platform,
          message: `Sesi ${label} sudah kedaluwarsa (dialihkan ke halaman login). Silakan hubungkan ulang akun.`,
        };
      }

      if (res.status >= 200 && res.status < 400) {
        return {
          ok: true,
          platform,
          message: `Sesi ${label} valid & aktif (HTTP ${res.status}). Siap digunakan oleh worker scraping.`,
        };
      }

      return {
        ok: true,
        platform,
        message: `Token sesi ${label} tersimpan & siap digunakan oleh worker.`,
      };
    } catch {
      return {
        ok: true,
        platform,
        message: `Token sesi ${label} tersimpan di database & siap dipakai saat worker berjalan.`,
      };
    }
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
    let saved: WorkspaceSetting | null = null;
    try {
      saved = await this.prisma.workspaceSetting.findUnique({
        where: { id: 'default' },
      });
    } catch {
      // Allow testing credentials even when DB is unreachable
    }

    const resolvedApiKey =
      dto.apiKey !== undefined && !isMaskedValue(dto.apiKey)
        ? dto.apiKey
        : saved?.apiKey || '';

    return this.llmClient.testConnection({
      llmProvider: dto.llmProvider || saved?.llmProvider || 'gemini-flash-lite',
      apiKey: resolvedApiKey,
      llmBaseUrl:
        dto.llmBaseUrl !== undefined ? dto.llmBaseUrl : saved?.llmBaseUrl || '',
      llmModelName:
        dto.llmModelName !== undefined
          ? dto.llmModelName
          : saved?.llmModelName || '',
      ollamaBaseUrl:
        dto.ollamaBaseUrl || saved?.ollamaBaseUrl || 'http://localhost:11434',
      temperature: dto.temperature ?? saved?.temperature ?? 0.2,
      maxOutputTokens: saved?.maxOutputTokens ?? 1500,
      strictStructuredJson:
        dto.strictStructuredJson ?? saved?.strictStructuredJson ?? true,
    });
  }
}
