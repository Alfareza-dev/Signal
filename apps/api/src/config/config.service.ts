import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, WorkspaceSetting } from '@prisma/client';
import {
  buildAuthorFrequencyMap,
  calculateFindingScore,
  ListLlmModelsResponseDto,
  SocialConnectResponseDto,
  SocialPlatformKey,
  SocialTestSessionResponseDto,
  TestLlmResponseDto,
  ThresholdConfig,
  WorkspaceSettings,
} from '@signal/shared';
import { LlmClientService } from '../ai/llm-client.service';
import { PrismaService } from '../prisma/prisma.service';
import { WorkerBridgeService } from '../queues/worker-bridge.service';
import {
  CreateAccountDto,
  ListLlmModelsDto,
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

  private async getCurrentMonthTokensUsed(): Promise<number> {
    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
    const [aggTokens, monthVersions] = await Promise.all([
      this.prisma.discussionMessage.aggregate({
        where: { createdAt: { gte: monthStart } },
        _sum: { tokensUsed: true },
      }),
      this.prisma.researchVersion.findMany({
        where: { updatedAt: { gte: monthStart } },
        select: { brief: true },
      }),
    ]);
    const synthesisTokensThisMonth = monthVersions.reduce((sum, v) => {
      const b = v.brief as { tokensUsed?: number } | null;
      return sum + (typeof b?.tokensUsed === 'number' ? b.tokensUsed : 0);
    }, 0);
    return (aggTokens._sum.tokensUsed ?? 0) + synthesisTokensThisMonth;
  }

  private maskSettings(
    row: WorkspaceSetting,
    monthlyTokensUsed = 0
  ): WorkspaceSettings {
    const rawCookies =
      row.sessionCookies && typeof row.sessionCookies === 'object'
        ? (row.sessionCookies as Record<string, string | undefined>)
        : {};

    const maskedCookies: Record<string, string> = {};
    for (const [platform, cookieVal] of Object.entries(rawCookies)) {
      maskedCookies[platform] =
        cookieVal && cookieVal.trim().length > 0 ? MASKED_SECRET : '';
    }

    const normalizedProvider: WorkspaceSettings['llmProvider'] =
      row.llmProvider === 'openrouter' || row.llmProvider === 'custom-openai'
        ? row.llmProvider
        : 'claude';

    return {
      ...(row as unknown as WorkspaceSettings),
      llmProvider: normalizedProvider,
      apiKey: row.apiKey && row.apiKey.trim().length > 0 ? MASKED_SECRET : '',
      sessionCookies: maskedCookies,
      monthlyTokensUsed,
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
        llmProvider: 'claude',
        enabledSources: {
          twitter: true,
          instagram: true,
          tiktok: true,
          threads: true,
          playStore: true,
          openAlex: true,
        },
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
    const [row, monthlyTokensUsed] = await Promise.all([
      this.getOrCreateRawSettings(),
      this.getCurrentMonthTokensUsed(),
    ]);
    return this.maskSettings(row, monthlyTokensUsed);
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
      ...(mergedCookies !== undefined
        ? { sessionCookies: mergedCookies as Prisma.InputJsonValue }
        : {}),
      enabledSources: enabledSources as Prisma.InputJsonValue | undefined,
      pdfSections: pdfSections as Prisma.InputJsonValue | undefined,
    };

    const [updated, monthlyTokensUsed] = await Promise.all([
      this.prisma.workspaceSetting.update({
        where: { id: 'default' },
        data,
      }),
      this.getCurrentMonthTokensUsed(),
    ]);

    return this.maskSettings(updated, monthlyTokensUsed);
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
          message: `Token sesi tidak valid. Pastikan memuat nilai ${expectedKey} untuk ${label}.`,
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
        message: `Akun ${label} berhasil terhubung untuk penarikan data.`,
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
            'Layanan penarikan data latar belum aktif. Jalankan layanan terlebih dahulu atau gunakan tab "Koneksi Manual (Lanjutan)".',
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
        message: `Batas waktu koneksi login ${label} habis. Silakan coba kembali atau gunakan tab "Koneksi Manual (Lanjutan)".`,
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
        message: `Akun ${label} belum terhubung. Hubungkan akun di Sumber Data terlebih dahulu.`,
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
        (res.status === 301 ||
          res.status === 302 ||
          res.status === 307 ||
          res.status === 308) &&
        (location.includes('/login') ||
          location.includes('flow/login') ||
          location.includes('/challenge') ||
          location.includes('/checkpoint'))
      ) {
        return {
          ok: false,
          platform,
          message: `Sesi login ${label} berakhir. Hubungkan ulang akun di Sumber Data.`,
        };
      }

      if (res.status >= 200 && res.status < 400) {
        const bodyPreview = (await res.text().catch(() => ''))
          .slice(0, 12000)
          .toLowerCase();
        if (
          bodyPreview.includes('"require_login":true') ||
          bodyPreview.includes('checkpoint_required') ||
          bodyPreview.includes('challenge_required') ||
          bodyPreview.includes('verify you are human')
        ) {
          return {
            ok: false,
            platform,
            message: `Sesi login ${label} terkena verifikasi atau dicabut. Login ulang akun di Sumber Data.`,
          };
        }

        return {
          ok: true,
          platform,
          message: `Koneksi akun ${label} aktif untuk penarikan data.`,
        };
      }

      return {
        ok: false,
        platform,
        message: `Sesi login ${label} berakhir atau ditolak platform. Hubungkan ulang akun di Sumber Data.`,
      };
    } catch {
      return {
        ok: false,
        platform,
        message: `Gagal memverifikasi koneksi ${label}. Periksa koneksi internet lalu coba lagi.`,
      };
    }
  }

  async clearAiCache() {
    const [[, updated], monthlyTokensUsed] = await Promise.all([
      this.prisma.$transaction([
        this.prisma.aiInsightCache.deleteMany(),
        this.prisma.workspaceSetting.update({
          where: { id: 'default' },
          data: { cacheHits: 0 },
        }),
      ]),
      this.getCurrentMonthTokensUsed(),
    ]);
    return this.maskSettings(updated, monthlyTokensUsed);
  }

  private async rescoreAllFindings() {
    const [thresholdRow, accounts, findings] = await Promise.all([
      this.getThresholds(),
      this.prisma.monitoredAccount.findMany({ where: { active: true } }),
      this.prisma.finding.findMany({
        select: {
          id: true,
          versionId: true,
          quote: true,
          author: true,
          likes: true,
          shares: true,
          comments: true,
          interactions: true,
          isVerified: true,
          hasMedia: true,
          isDirectTag: true,
          mentionedAccount: true,
          score: true,
          isMentionCollection: true,
        },
      }),
    ]);

    if (findings.length === 0) return;

    const thresholdConfig: ThresholdConfig = {
      enabled: thresholdRow.enabled,
      autoArchiveBelowThreshold: thresholdRow.autoArchiveBelowThreshold,
      scoreThreshold: thresholdRow.scoreThreshold,
      parameters:
        (thresholdRow.parameters as unknown as ThresholdConfig['parameters']) ||
        [],
    };
    const handles = accounts.map((a) => a.handle);

    const byVersion = new Map<string, typeof findings>();
    for (const f of findings) {
      const list = byVersion.get(f.versionId) || [];
      list.push(f);
      byVersion.set(f.versionId, list);
    }

    const updates: Prisma.PrismaPromise<unknown>[] = [];
    for (const versionFindings of byVersion.values()) {
      const freqMap = buildAuthorFrequencyMap(versionFindings);
      for (const f of versionFindings) {
        const evalRes = calculateFindingScore(
          {
            quote: f.quote,
            author: f.author,
            likes: f.likes,
            shares: f.shares,
            comments: f.comments,
            interactions: f.interactions,
            isVerified: f.isVerified,
            hasMedia: f.hasMedia,
            isDirectTag: f.isDirectTag,
            mentionedAccount: f.mentionedAccount ?? undefined,
          },
          thresholdConfig,
          handles,
          freqMap
        );
        if (
          f.score !== evalRes.totalScore ||
          f.isMentionCollection !== evalRes.isMentionCollection
        ) {
          updates.push(
            this.prisma.finding.update({
              where: { id: f.id },
              data: {
                score: evalRes.totalScore,
                isMentionCollection: evalRes.isMentionCollection,
              },
            })
          );
        }
      }
    }

    if (updates.length > 0) {
      await this.prisma.$transaction(updates);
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
        enabled: true,
        autoArchiveBelowThreshold: false,
        scoreThreshold: 10,
        parameters: [],
      },
    });
  }

  async updateThresholds(dto: UpdateThresholdDto) {
    await this.getThresholds();
    const updated = await this.prisma.thresholdConfig.update({
      where: { id: 'default' },
      data: {
        enabled: dto.enabled,
        autoArchiveBelowThreshold: dto.autoArchiveBelowThreshold,
        scoreThreshold: dto.scoreThreshold,
        parameters: dto.parameters as Prisma.InputJsonValue | undefined,
      },
    });
    await this.rescoreAllFindings();
    return updated;
  }

  async listMonitoredAccounts() {
    return this.prisma.monitoredAccount.findMany({
      orderBy: { createdAt: 'desc' },
    });
  }

  async createMonitoredAccount(dto: CreateAccountDto) {
    const raw = dto.handle.trim();
    const isSocialHandle =
      dto.platform !== 'Play Store' && dto.platform !== 'Jurnal (OpenAlex)';
    const normalizedHandle = isSocialHandle
      ? raw.startsWith('@')
        ? raw
        : `@${raw}`
      : raw.replace(/^@+/, '');

    const created = await this.prisma.monitoredAccount.create({
      data: {
        handle: normalizedHandle,
        platform: dto.platform,
        category: dto.category,
        active: dto.active ?? true,
        lastChecked: new Date().toISOString().slice(0, 10),
      },
    });
    await this.rescoreAllFindings();
    return created;
  }

  async updateMonitoredAccount(id: string, dto: UpdateAccountDto) {
    const existing = await this.prisma.monitoredAccount.findUnique({
      where: { id },
    });
    if (!existing) {
      throw new NotFoundException(`Akun pantauan ${id} tidak ditemukan.`);
    }

    const updated = await this.prisma.monitoredAccount.update({
      where: { id },
      data: {
        handle: dto.handle,
        platform: dto.platform,
        category: dto.category,
        active: dto.active,
        lastChecked: dto.lastChecked,
      },
    });
    await this.rescoreAllFindings();
    return updated;
  }

  async deleteMonitoredAccount(id: string) {
    const existing = await this.prisma.monitoredAccount.findUnique({
      where: { id },
    });
    if (!existing) {
      throw new NotFoundException(`Akun pantauan ${id} tidak ditemukan.`);
    }
    await this.prisma.monitoredAccount.delete({ where: { id } });
    await this.rescoreAllFindings();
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
      llmProvider: dto.llmProvider || saved?.llmProvider || 'claude',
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

  async listLlmModels(dto: ListLlmModelsDto): Promise<ListLlmModelsResponseDto> {
    let saved: WorkspaceSetting | null = null;
    try {
      saved = await this.prisma.workspaceSetting.findUnique({
        where: { id: 'default' },
      });
    } catch {
      // Allow querying models even when DB is unreachable
    }

    const resolvedApiKey =
      dto.apiKey !== undefined && !isMaskedValue(dto.apiKey)
        ? dto.apiKey
        : saved?.apiKey || '';

    return this.llmClient.listModels({
      llmProvider: dto.llmProvider || saved?.llmProvider || 'claude',
      apiKey: resolvedApiKey,
      llmBaseUrl:
        dto.llmBaseUrl !== undefined ? dto.llmBaseUrl : saved?.llmBaseUrl || '',
    });
  }
}
