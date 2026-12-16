import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
  Optional,
} from '@nestjs/common';
import { Prisma, SocialScraperAccount, WorkspaceSetting } from '@prisma/client';
import {
  AiProviderMode,
  buildAuthorFrequencyMap,
  calculateFindingScore,
  CloudAiVendor,
  extractCookieHeader,
  extractCookieValue,
  isStructuredSocialSession,
  ListLlmModelsResponseDto,
  MonitoredAccount,
  MonitoredAccountSearchCandidate,
  normalizeNoiseKeywords,
  parseStoredSocialSession,
  SocialAccountStatus,
  SocialConnectResponseDto,
  SocialPlatformKey,
  SocialScraperAccountDto,
  SocialTestSessionResponseDto,
  TestLlmResponseDto,
  SocialPlatformStateSummary,
  ThresholdConfig,
  WorkspaceSettings,
} from '@signal/shared';
import {
  AiOrchestratorService,
  normalizeCloudVendor,
  normalizeMaxQuotesPerRun,
} from '../ai/ai-orchestrator.service';
import { LlmClientService } from '../ai/llm-client.service';
import {
  decryptSecret,
  encryptSecret,
  isEncryptedSecret,
} from '../common/secret-crypto';
import { EventsService } from '../events/events.service';
import { PrismaService } from '../prisma/prisma.service';
import { WorkerBridgeService } from '../queues/worker-bridge.service';
import {
  buildPublicHandleVariants,
  cleanSocialHandle,
  extractPlayStorePackageId,
  extractSocialHandlesFromFindings,
  fetchAvatarBuffer,
  getPlatformDisplayName,
  isAllowedAvatarCdnUrl,
  lookupPublicSocialProfileMeta,
  mergeSocialCandidate,
  normalizeSearchablePlatform,
  normalizeSocialQuery,
  resolveStableAvatarUrl,
  searchPlayStoreCandidates,
  searchPublicWebSocialHandles,
  searchSocialSessionCandidates,
} from './monitored-account-search.util';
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

export const MASKED_SECRET = '••••••••';

const VALID_SOCIAL_PLATFORMS = new Set<SocialPlatformKey>([
  'twitter',
  'instagram',
  'tiktok',
  'threads',
  'facebook',
]);

const PLATFORM_NAMES: Record<SocialPlatformKey, string> = {
  twitter: 'X / Twitter',
  instagram: 'Instagram',
  tiktok: 'TikTok',
  threads: 'Threads',
  facebook: 'Facebook',
};

function isMaskedValue(val: unknown): boolean {
  return typeof val === 'string' && val.includes('••••');
}

function formatMaskedApiKey(plainKey: string): string {
  const trimmed = (plainKey || '').trim();
  if (!trimmed) return '';
  if (trimmed.length >= 8) {
    return `${trimmed.slice(0, 3)}••••${trimmed.slice(-4)}`;
  }
  return `••••${trimmed.slice(-2)}`;
}

function normalizeManualCookie(
  platform: SocialPlatformKey,
  rawInput: string
): string | null {
  const trimmed = rawInput.trim();
  if (!trimmed || isMaskedValue(trimmed)) return null;

  if (isStructuredSocialSession(trimmed)) {
    const parsed = parseStoredSocialSession(trimmed);
    const header = parsed.header.toLowerCase();
    if (!header || parsed.cookies.length === 0) return null;
    if (platform === 'twitter' && !header.includes('auth_token=')) {
      return null;
    }
    if (
      platform === 'facebook' &&
      (!header.includes('c_user=') || !header.includes('xs='))
    ) {
      return null;
    }
    if (
      platform !== 'twitter' &&
      platform !== 'facebook' &&
      !header.includes('sessionid=') &&
      !header.includes('sid_tt=')
    ) {
      return null;
    }
    return trimmed;
  }

  const cleaned = trimmed
    .replace(/^cookie:\s*/i, '')
    .replace(/[\r\n]+/g, '; ')
    .trim();

  if (!cleaned || isMaskedValue(cleaned)) return null;

  // Allow user to paste either full cookie header (`auth_token=xxx; ct0=yyy`)
  // or just the bare token value (`xxx`) from DevTools!
  if (!cleaned.includes('=')) {
    if (platform === 'facebook') {
      return null;
    }
    const primaryKey = platform === 'twitter' ? 'auth_token' : 'sessionid';
    return `${primaryKey}=${cleaned}`;
  }

  const lower = cleaned.toLowerCase();
  if (platform === 'twitter' && !lower.includes('auth_token=')) {
    return null;
  }
  if (
    platform === 'facebook' &&
    (!lower.includes('c_user=') || !lower.includes('xs='))
  ) {
    return null;
  }
  if (
    platform !== 'twitter' &&
    platform !== 'facebook' &&
    !lower.includes('sessionid=') &&
    !lower.includes('sid_tt=')
  ) {
    return null;
  }

  return cleaned;
}

const GENERIC_ACCOUNT_LABELS = new Set([
  'akun utama',
  'akun terhubung',
  'akun baru',
  'akun 1',
  'akun 2',
  'tiktok',
  'instagram',
  'twitter',
  'x / twitter',
  'threads',
  'facebook',
  '',
]);

function isGenericAccountLabel(label: string | null | undefined): boolean {
  return GENERIC_ACCOUNT_LABELS.has((label || '').trim().toLowerCase());
}

function normalizeDetectedHandle(raw: string | null | undefined): string | undefined {
  if (!raw) return undefined;
  const cleaned = raw
    .trim()
    .replace(/^@+/, '')
    .replace(/[^a-zA-Z0-9._-]/g, '');
  if (cleaned.length < 2 || cleaned.length > 40) return undefined;
  const lower = cleaned.toLowerCase();
  if (
    /\.(php|html?|js|css|json)$/i.test(lower) ||
    [
      'home',
      'explore',
      'reels',
      'direct',
      'accounts',
      'login',
      'setting',
      'settings',
      'search',
      'notifications',
      'messages',
      'instagram',
      'threads',
      'tiktok',
      'twitter',
      'facebook',
      'profile',
      'user',
      'web',
      'api',
      'null',
      'undefined',
      'true',
      'false',
      'default',
      'help',
      'about',
      'privacy',
      'terms',
      'pages',
      'groups',
      'watch',
      'marketplace',
      'gaming',
      'events',
    ].includes(lower)
  ) {
    return undefined;
  }
  return `@${cleaned}`;
}

function firstValidHandle(
  html: string,
  patterns: RegExp[]
): string | undefined {
  for (const re of patterns) {
    const flags = re.flags.includes('g') ? re.flags : `${re.flags}g`;
    const globalRe = new RegExp(re.source, flags);
    for (const match of html.matchAll(globalRe)) {
      const handle = normalizeDetectedHandle(match?.[1]);
      if (handle) return handle;
    }
  }
  return undefined;
}

function extractUsernameFromHtml(
  platform: SocialPlatformKey,
  html: string
): string | undefined {
  if (!html) return undefined;
  if (platform === 'twitter') {
    return firstValidHandle(html, [
      /"screen_name"\s*:\s*"([a-zA-Z0-9_]{2,30})"/,
      /\\"screen_name\\"\s*:\s*\\"([a-zA-Z0-9_]{2,30})\\"/,
    ]);
  }
  if (platform === 'instagram' || platform === 'threads') {
    const patterns = [
      /"username"\s*:\s*"([a-zA-Z0-9_.]{2,35})"/,
      /\\"username\\"\s*:\s*\\"([a-zA-Z0-9_.]{2,35})\\"/,
    ];
    if (platform === 'threads') {
      patterns.push(/href="\/@([a-zA-Z0-9_.]{2,35})"/);
    }
    return firstValidHandle(html, patterns);
  }
  if (platform === 'tiktok') {
    return firstValidHandle(html, [
      /"(?:uniqueId|unique_id|username)"\s*:\s*"([a-zA-Z0-9_.]{2,35})"/,
      /\\"(?:uniqueId|unique_id|username)\\"\s*:\s*\\"([a-zA-Z0-9_.]{2,35})\\"/,
    ]);
  }
  if (platform === 'facebook') {
    const vanity = firstValidHandle(html, [
      /"vanity"\s*:\s*"([a-zA-Z0-9._-]{2,40})"/,
    ]);
    if (vanity) return vanity;
    const nameMatch = html.match(/"NAME"\s*:\s*"([^"\\]{2,40})"/);
    if (nameMatch?.[1]) return nameMatch[1].trim();
  }
  return undefined;
}

function extractFacebookUsernameFromUrl(rawUrl: string): string | undefined {
  if (!rawUrl) return undefined;
  try {
    const u = new URL(rawUrl);
    if (!u.hostname.toLowerCase().includes('facebook.com')) return undefined;
    const seg = u.pathname.split('/').filter(Boolean)[0] || '';
    if (
      !seg ||
      ['me', 'login', 'login.php', 'profile.php', 'home.php', 'checkpoint'].includes(
        seg.toLowerCase()
      )
    ) {
      return undefined;
    }
    return normalizeDetectedHandle(seg);
  } catch {
    return undefined;
  }
}

const SOCIAL_BROWSER_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

async function probePlatformJsonUsername(
  platform: SocialPlatformKey,
  rawCookie: string
): Promise<string | undefined> {
  const cookieHeader = extractCookieHeader(rawCookie);
  if (!cookieHeader) return undefined;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    if (platform === 'tiktok') {
      const res = await fetch('https://www.tiktok.com/passport/web/account/info/', {
        method: 'GET',
        signal: controller.signal,
        headers: {
          Cookie: cookieHeader,
          'User-Agent': SOCIAL_BROWSER_UA,
          Accept: 'application/json, text/plain, */*',
          Referer: 'https://www.tiktok.com/',
        },
      });
      if (res.ok) {
        const json = (await res.json().catch(() => null)) as {
          data?: { username?: string; screen_name?: string };
        } | null;
        return normalizeDetectedHandle(
          json?.data?.username || json?.data?.screen_name
        );
      }
    }

    if (platform === 'instagram' || platform === 'threads') {
      const csrf = extractCookieValue(rawCookie, 'csrftoken');
      const res = await fetch(
        'https://www.instagram.com/api/v1/accounts/current_user/?edit=true',
        {
          method: 'GET',
          signal: controller.signal,
          headers: {
            Cookie: cookieHeader,
            'User-Agent': SOCIAL_BROWSER_UA,
            Accept: 'application/json, text/plain, */*',
            'X-IG-App-ID': '936619743392459',
            'X-Requested-With': 'XMLHttpRequest',
            ...(csrf ? { 'X-CSRFToken': csrf } : {}),
            Referer: 'https://www.instagram.com/accounts/edit/',
          },
        }
      );
      if (res.ok) {
        const json = (await res.json().catch(() => null)) as {
          user?: { username?: string };
        } | null;
        return normalizeDetectedHandle(json?.user?.username);
      }
    }

    if (platform === 'twitter') {
      const ct0 = extractCookieValue(rawCookie, 'ct0');
      if (ct0) {
        const res = await fetch(
          'https://x.com/i/api/1.1/account/settings.json',
          {
            method: 'GET',
            signal: controller.signal,
            headers: {
              Cookie: cookieHeader,
              'User-Agent': SOCIAL_BROWSER_UA,
              Accept: 'application/json',
              Authorization:
                'Bearer AAAAAAAAAAAAAAAAAAAAANRILgAAAAAAnNwIzUejRCOuH5E6I8xnZz4puTs%3D1Zv7ttfk8LF81IUq16cHjhLTvJu4FA33AGWWjCpTnA',
              'x-csrf-token': ct0,
              'x-twitter-auth-type': 'OAuth2Session',
              'x-twitter-active-user': 'yes',
            },
          }
        );
        if (res.ok) {
          const json = (await res.json().catch(() => null)) as {
            screen_name?: string;
          } | null;
          return normalizeDetectedHandle(json?.screen_name);
        }
      }
    }
  } catch {
    // non-fatal probe
  } finally {
    clearTimeout(timer);
  }
  return undefined;
}

async function probeUsernameFromCookie(
  platform: SocialPlatformKey,
  rawCookie: string
): Promise<string | undefined> {
  const cookieHeader = extractCookieHeader(rawCookie);
  if (!cookieHeader) return undefined;
  const jsonHandle = await probePlatformJsonUsername(platform, rawCookie);
  if (jsonHandle) return jsonHandle;

  const checkUrls: Record<SocialPlatformKey, string> = {
    twitter: 'https://x.com/home',
    instagram: 'https://www.instagram.com/accounts/edit/',
    tiktok: 'https://www.tiktok.com/setting',
    threads: 'https://www.threads.com/settings',
    facebook: 'https://www.facebook.com/settings',
  };
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const res = await fetch(checkUrls[platform], {
      method: 'GET',
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        Cookie: cookieHeader,
        'User-Agent': SOCIAL_BROWSER_UA,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'id-ID,id;q=0.9,en-US;q=0.8,en;q=0.7',
        'Sec-Fetch-Dest': 'document',
        'Sec-Fetch-Mode': 'navigate',
        'Sec-Fetch-Site': 'none',
        'Sec-Fetch-User': '?1',
      },
    });
    clearTimeout(timer);
    if (res.status >= 200 && res.status < 400) {
      const fullText = await res.text().catch(() => '');
      const html = fullText.slice(0, 600000);
      return (
        extractUsernameFromHtml(platform, html) ||
        (platform === 'facebook'
          ? extractFacebookUsernameFromUrl(res.url)
          : undefined)
      );
    }
  } catch {
    // non-fatal probe
  }
  return undefined;
}

@Injectable()
export class ConfigService implements OnModuleInit {
  private readonly logger = new Logger(ConfigService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly llmClient: LlmClientService,
    private readonly aiOrchestrator: AiOrchestratorService,
    private readonly workerBridge: WorkerBridgeService,
    @Optional() private readonly events?: EventsService
  ) {}

  private emitSettingsUpdated(userId: string) {
    void this.events
      ?.emitWorkspaceEvent({
        type: 'settings-updated',
        ownerId: userId,
      })
      .catch(() => undefined);
  }

  async ensureUserDefaults(userId: string): Promise<void> {
    await Promise.all([
      this.getOrCreateRawSettings(userId),
      this.getThresholds(userId),
    ]);
  }

  async onModuleInit() {
    await this.migrateLegacySecretsAndAccounts().catch((err) => {
      this.logger.warn(
        `Gagal menjalankan migrasi enkripsi kredensial awal: ${
          err instanceof Error ? err.message : ''
        }`
      );
    });
  }

  private toSocialAccountDto(row: SocialScraperAccount): SocialScraperAccountDto {
    const validStatus: SocialAccountStatus =
      row.status === 'active' ||
      row.status === 'needs_login' ||
      row.status === 'rate_limited' ||
      row.status === 'disabled'
        ? row.status
        : 'needs_login';
    return {
      id: row.id,
      platform: row.platform as SocialPlatformKey,
      label: row.label,
      status: validStatus,
      active: Boolean(row.active),
      hasSession: Boolean(row.sessionEnc && row.sessionEnc.trim().length > 0),
      lastUsedAt: row.lastUsedAt ? row.lastUsedAt.toISOString() : null,
      lastError: row.lastError ?? null,
      cooldownUntil: row.cooldownUntil ? row.cooldownUntil.toISOString() : null,
      consecutiveFailures: row.consecutiveFailures ?? 0,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private async syncSessionCookiesCache(userId: string): Promise<WorkspaceSetting> {
    await this.getOrCreateRawSettings(userId);
    const now = new Date();
    const accounts = await this.prisma.socialScraperAccount.findMany({
      where: {
        userId,
        active: true,
        NOT: { sessionEnc: '' },
        OR: [
          { status: 'active' },
          { status: 'rate_limited', cooldownUntil: { lte: now } },
        ],
      },
      orderBy: [{ lastUsedAt: 'asc' }, { createdAt: 'asc' }],
    });

    const syncedCookies: Record<string, string> = {};
    for (const platform of VALID_SOCIAL_PLATFORMS) {
      const match = accounts.find((a) => a.platform === platform);
      syncedCookies[platform] = match ? encryptSecret(match.sessionEnc) : '';
    }

    const updated = await this.prisma.workspaceSetting.update({
      where: { userId },
      data: { sessionCookies: syncedCookies as Prisma.InputJsonValue },
    });
    this.emitSettingsUpdated(userId);
    return updated;
  }

  private async migrateLegacySecretsAndAccounts() {
    const rows = await this.prisma.workspaceSetting.findMany();
    for (const row of rows) {
      const updates: Prisma.WorkspaceSettingUpdateInput = {};
      if (row.apiKey && row.apiKey.trim() && !isEncryptedSecret(row.apiKey)) {
        updates.apiKey = encryptSecret(row.apiKey);
      }

      const rawCookies =
        row.sessionCookies && typeof row.sessionCookies === 'object'
          ? (row.sessionCookies as Record<string, string | undefined>)
          : {};
      const encryptedCookies: Record<string, string> = {};
      let cookiesNeedEncrypt = false;

      for (const [platform, rawVal] of Object.entries(rawCookies)) {
        const trimmed = typeof rawVal === 'string' ? rawVal.trim() : '';
        if (!trimmed) {
          encryptedCookies[platform] = '';
          continue;
        }
        if (!isEncryptedSecret(trimmed)) {
          cookiesNeedEncrypt = true;
          encryptedCookies[platform] = encryptSecret(trimmed);
        } else {
          encryptedCookies[platform] = trimmed;
        }

        if (VALID_SOCIAL_PLATFORMS.has(platform as SocialPlatformKey)) {
          const socialPlatform = platform as SocialPlatformKey;
          const existingCount = await this.prisma.socialScraperAccount.count({
            where: { userId: row.userId, platform: socialPlatform },
          });
          if (existingCount === 0) {
            let plainCookie = trimmed;
            try {
              plainCookie = decryptSecret(trimmed);
            } catch {
              plainCookie = '';
            }
            const detected = plainCookie
              ? await probeUsernameFromCookie(socialPlatform, plainCookie).catch(
                  () => undefined
                )
              : undefined;
            await this.prisma.socialScraperAccount.create({
              data: {
                userId: row.userId,
                platform: socialPlatform,
                label: detected || 'Akun Terhubung',
                sessionEnc: encryptedCookies[platform],
                status: 'active',
                active: true,
              },
            });
          }
        }
      }

      if (cookiesNeedEncrypt) {
        updates.sessionCookies = encryptedCookies as Prisma.InputJsonValue;
      }

      if (Object.keys(updates).length > 0) {
        await this.prisma.workspaceSetting.update({
          where: { id: row.id },
          data: updates,
        });
      }
    }
  }

  async listSocialAccounts(
    userId: string,
    platform?: string
  ): Promise<SocialScraperAccountDto[]> {
    if (platform && !VALID_SOCIAL_PLATFORMS.has(platform as SocialPlatformKey)) {
      throw new BadRequestException(`Platform "${platform}" tidak valid.`);
    }
    const rows = await this.prisma.socialScraperAccount.findMany({
      where: {
        userId,
        ...(platform ? { platform } : {}),
      },
      orderBy: [{ platform: 'asc' }, { createdAt: 'asc' }],
    });
    return rows.map((r) => this.toSocialAccountDto(r));
  }

  async createSocialAccountSlot(
    userId: string,
    dto: CreateSocialAccountSlotDto
  ): Promise<SocialScraperAccountDto> {
    const cleanLabel = dto.label.trim().replace(/\s+/g, ' ');
    if (!cleanLabel) {
      throw new BadRequestException('Label akun wajib diisi.');
    }
    try {
      const created = await this.prisma.socialScraperAccount.create({
        data: {
          userId,
          platform: dto.platform,
          label: cleanLabel,
          sessionEnc: '',
          status: 'needs_login',
          active: true,
        },
      });
      this.emitSettingsUpdated(userId);
      return this.toSocialAccountDto(created);
    } catch (err) {
      if ((err as { code?: string })?.code === 'P2002') {
        throw new ConflictException(
          `Akun "${cleanLabel}" pada ${PLATFORM_NAMES[dto.platform]} sudah terdaftar.`
        );
      }
      throw err;
    }
  }

  async updateSocialAccountSlot(
    userId: string,
    id: string,
    dto: UpdateSocialAccountSlotDto
  ): Promise<SocialScraperAccountDto> {
    const existing = await this.prisma.socialScraperAccount.findUnique({
      where: { id },
    });
    if (!existing) {
      throw new NotFoundException(`Akun media sosial tidak ditemukan.`);
    }
    if (existing.userId !== userId) {
      throw new ForbiddenException(
        'Anda tidak memiliki akses ke akun media sosial ini.'
      );
    }

    const nextActive =
      dto.active !== undefined ? Boolean(dto.active) : existing.active;
    const hasCookie = Boolean(existing.sessionEnc && existing.sessionEnc.trim());
    let nextStatus = existing.status;
    if (dto.active !== undefined) {
      nextStatus = !nextActive
        ? 'disabled'
        : hasCookie
        ? 'active'
        : 'needs_login';
    }

    try {
      const updated = await this.prisma.socialScraperAccount.update({
        where: { id },
        data: {
          label: dto.label?.trim() || existing.label,
          active: nextActive,
          status: nextStatus,
          ...(nextActive && hasCookie ? { lastError: null } : {}),
        },
      });
      await this.syncSessionCookiesCache(userId);
      return this.toSocialAccountDto(updated);
    } catch (err) {
      if ((err as { code?: string })?.code === 'P2002') {
        throw new ConflictException(
          'Username akun tersebut sudah terdaftar pada platform ini.'
        );
      }
      throw err;
    }
  }

  async deleteSocialAccountSlot(userId: string, id: string) {
    const existing = await this.prisma.socialScraperAccount.findUnique({
      where: { id },
    });
    if (!existing) {
      throw new NotFoundException(`Akun media sosial tidak ditemukan.`);
    }
    if (existing.userId !== userId) {
      throw new ForbiddenException(
        'Anda tidak memiliki akses ke akun media sosial ini.'
      );
    }
    await this.prisma.socialScraperAccount.delete({ where: { id } });
    const [settings, accounts, monthlyTokensUsed] = await Promise.all([
      this.syncSessionCookiesCache(userId),
      this.listSocialAccounts(userId),
      this.getCurrentMonthTokensUsed(userId),
    ]);
    return {
      deleted: true,
      id,
      accounts,
      settings: this.maskSettings(
        settings,
        monthlyTokensUsed,
        this.buildSocialAccountStates(accounts)
      ),
    };
  }

  private async getCurrentMonthTokensUsed(userId: string): Promise<number> {
    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
    const [aggTokens, monthVersions] = await Promise.all([
      this.prisma.discussionMessage.aggregate({
        where: {
          createdAt: { gte: monthStart },
          point: { version: { project: { ownerId: userId } } },
        },
        _sum: { tokensUsed: true },
      }),
      this.prisma.researchVersion.findMany({
        where: {
          updatedAt: { gte: monthStart },
          project: { ownerId: userId },
        },
        select: { brief: true },
      }),
    ]);
    const synthesisTokensThisMonth = monthVersions.reduce((sum, v) => {
      const b = v.brief as { tokensUsed?: number } | null;
      return sum + (typeof b?.tokensUsed === 'number' ? b.tokensUsed : 0);
    }, 0);
    return (aggTokens._sum.tokensUsed ?? 0) + synthesisTokensThisMonth;
  }

  private buildSocialAccountStates(
    rows: Array<{
      platform: string;
      active: boolean;
      status: string;
      hasSession?: boolean;
      sessionEnc?: string;
      cooldownUntil?: Date | string | null;
      lastError?: string | null;
    }>
  ): WorkspaceSettings['socialAccountStates'] {
    const now = Date.now();
    const states: WorkspaceSettings['socialAccountStates'] = {};

    for (const platform of VALID_SOCIAL_PLATFORMS) {
      const platformRows = rows.filter(
        (r) => r.platform === platform && r.active
      );
      if (platformRows.length === 0) continue;

      const withCookie = platformRows.filter((r) =>
        typeof r.hasSession === 'boolean'
          ? r.hasSession
          : Boolean(r.sessionEnc && r.sessionEnc.trim().length > 0)
      );

      const hasReadyAccount = withCookie.some((r) => {
        if (r.status === 'active') return true;
        if (r.status === 'rate_limited' && r.cooldownUntil) {
          const ms = new Date(r.cooldownUntil).getTime();
          return Number.isFinite(ms) && ms <= now;
        }
        return false;
      });
      if (hasReadyAccount) {
        states[platform] = { status: 'active' };
        continue;
      }

      const rateLimitedRows = withCookie.filter((r) => {
        if (r.status !== 'rate_limited') return false;
        if (!r.cooldownUntil) return true;
        const ms = new Date(r.cooldownUntil).getTime();
        return !Number.isFinite(ms) || ms > now;
      });
      if (rateLimitedRows.length > 0) {
        const sorted = [...rateLimitedRows].sort((a, b) => {
          const aMs = a.cooldownUntil
            ? new Date(a.cooldownUntil).getTime()
            : Number.POSITIVE_INFINITY;
          const bMs = b.cooldownUntil
            ? new Date(b.cooldownUntil).getTime()
            : Number.POSITIVE_INFINITY;
          return aMs - bMs;
        });
        const earliest = sorted[0];
        const summary: SocialPlatformStateSummary = {
          status: 'rate_limited',
          cooldownUntil: earliest.cooldownUntil
            ? new Date(earliest.cooldownUntil).toISOString()
            : null,
          lastError: earliest.lastError ?? null,
        };
        states[platform] = summary;
        continue;
      }

      const needsLoginRow = platformRows.find((r) => r.status === 'needs_login');
      if (needsLoginRow) {
        states[platform] = {
          status: 'needs_login',
          lastError: needsLoginRow.lastError ?? null,
        };
      }
    }

    return states;
  }

  private async getSocialAccountStates(
    userId: string
  ): Promise<WorkspaceSettings['socialAccountStates']> {
    const rows = await this.prisma.socialScraperAccount.findMany({
      where: { userId, active: true },
      select: {
        platform: true,
        active: true,
        status: true,
        sessionEnc: true,
        cooldownUntil: true,
        lastError: true,
      },
    });
    return this.buildSocialAccountStates(rows);
  }

  private maskSettings(
    row: WorkspaceSetting,
    monthlyTokensUsed = 0,
    socialAccountStates?: WorkspaceSettings['socialAccountStates']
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
      row.llmProvider === 'openrouter' ||
      row.llmProvider === 'custom-openai' ||
      row.llmProvider === 'gemini' ||
      row.llmProvider === 'openai'
        ? row.llmProvider
        : 'claude';
    const enforceTokenBudget =
      process.env.SIGNAL_ENFORCE_TOKEN_BUDGET === 'true' &&
      Boolean(row.blockOnQuotaFull);

    const resolvedAi = this.aiOrchestrator.resolveConfig(row);
    const externalSnapshot = this.aiOrchestrator.resolveConfig(row, {
      mode: 'cloud_token',
    });
    const safeDecrypt = (val?: string | null): string => {
      try {
        return decryptSecret(val);
      } catch {
        return '';
      }
    };
    const plainApiKey =
      safeDecrypt(row.apiKey) ||
      (row.aiProviderMode === 'local_ollama' ? safeDecrypt(row.localApiKey) : '');
    const hasApiKey = Boolean(plainApiKey && plainApiKey.trim().length > 0);
    const maskedApiKey = formatMaskedApiKey(plainApiKey);

    return {
      ...(row as unknown as WorkspaceSettings),
      llmProvider: normalizedProvider,
      aiProviderMode: resolvedAi.mode,
      cloudAiVendor: externalSnapshot.cloudVendor,
      llmBaseUrl: externalSnapshot.baseUrl,
      llmModelName: externalSnapshot.model,
      synthesisLanguage: row.synthesisLanguage === 'en' ? 'en' : 'id',
      hasApiKey,
      localApiKey: '',
      hasLocalApiKey: false,
      aiMaxQuotesPerRun: resolvedAi.maxQuotesPerRun,
      aiIncludeRawFindings: resolvedAi.includeRawFindings,
      aiConfig: {
        mode: resolvedAi.mode,
        cloudVendor: externalSnapshot.cloudVendor,
        apiKey: maskedApiKey,
        hasApiKey,
        localApiKey: '',
        hasLocalApiKey: false,
        baseUrl: externalSnapshot.baseUrl,
        model: externalSnapshot.model,
        maxQuotesPerRun: resolvedAi.maxQuotesPerRun,
        includeRawFindings: resolvedAi.includeRawFindings,
      },
      blockOnQuotaFull: enforceTokenBudget,
      maxQuotesPerCall: row.maxQuotesPerCall ?? 35,
      maxOutputTokens: row.maxOutputTokens ?? 1500,
      apiKey: maskedApiKey,
      sessionCookies: maskedCookies,
      socialAccountStates: socialAccountStates ?? {},
      monthlyTokensUsed,
    };
  }

  private async getOrCreateRawSettings(userId: string): Promise<WorkspaceSetting> {
    return this.prisma.workspaceSetting.upsert({
      where: { userId },
      update: {},
      create: {
        userId,
        llmProvider: 'claude',
        blockOnQuotaFull: false,
        maxQuotesPerCall: 35,
        maxOutputTokens: 1500,
        enabledSources: {
          twitter: true,
          instagram: true,
          tiktok: true,
          threads: true,
          facebook: true,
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

  async getSettings(userId: string) {
    const [row, monthlyTokensUsed, socialAccountStates] = await Promise.all([
      this.getOrCreateRawSettings(userId),
      this.getCurrentMonthTokensUsed(userId),
      this.getSocialAccountStates(userId),
    ]);
    return this.maskSettings(row, monthlyTokensUsed, socialAccountStates);
  }

  async updateSettings(userId: string, dto: UpdateSettingsDto) {
    const existing = await this.getOrCreateRawSettings(userId);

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
        mergedCookies[platform] = incomingVal
          ? encryptSecret(String(incomingVal))
          : '';
      }
    }

    const {
      apiKey: incomingApiKey,
      localApiKey: incomingLocalApiKey,
      sessionCookies: _ignoredCookies,
      enabledSources,
      pdfSections,
      aiConfig: incomingAiConfig,
      aiProviderMode: incomingAiMode,
      cloudAiVendor: incomingCloudVendor,
      aiMaxQuotesPerRun: incomingMaxQuotesPerRun,
      aiIncludeRawFindings: incomingIncludeRaw,
      ...restDto
    } = dto;

    const rawIncomingMode = incomingAiConfig?.mode ?? incomingAiMode;
    const isMigratedLegacyOllama =
      (rawIncomingMode as string | undefined) === 'local_ollama' ||
      existing.aiProviderMode === 'local_ollama';
    const effectiveAiMode: AiProviderMode | undefined =
      rawIncomingMode === undefined
        ? isMigratedLegacyOllama
          ? 'cloud_token'
          : undefined
        : (rawIncomingMode as string) === 'local_ollama'
        ? 'cloud_token'
        : (rawIncomingMode as AiProviderMode);
    const effectiveCloudVendor =
      incomingAiConfig?.cloudVendor ??
      incomingCloudVendor ??
      ((rawIncomingMode as string | undefined) === 'local_ollama'
        ? 'custom'
        : undefined);
    const effectiveApiKey =
      incomingAiConfig?.apiKey !== undefined
        ? incomingAiConfig.apiKey
        : incomingApiKey;
    const effectiveLocalApiKey =
      incomingAiConfig?.localApiKey !== undefined
        ? incomingAiConfig.localApiKey
        : incomingLocalApiKey;
    const effectiveMaxQuotes =
      incomingAiConfig?.maxQuotesPerRun ?? incomingMaxQuotesPerRun;
    const effectiveIncludeRaw =
      incomingAiConfig?.includeRawFindings ?? incomingIncludeRaw;
    const effectiveBaseUrl = incomingAiConfig?.baseUrl ?? restDto.llmBaseUrl;
    const rawEffectiveModel = incomingAiConfig?.model ?? restDto.llmModelName;
    const isLocalModelStub =
      typeof rawEffectiveModel === 'string' &&
      (rawEffectiveModel.startsWith('signal-local') ||
        rawEffectiveModel.includes('paraphrase-multilingual-MiniLM'));
    const effectiveModel = isLocalModelStub ? undefined : rawEffectiveModel;
    const {
      llmBaseUrl: _ignoredBaseUrl,
      llmModelName: _ignoredModelName,
      ...cleanRestDto
    } = restDto;

    const mappedLegacyProvider =
      effectiveCloudVendor !== undefined
        ? effectiveCloudVendor === 'anthropic'
          ? 'claude'
          : effectiveCloudVendor === 'custom'
          ? 'custom-openai'
          : effectiveCloudVendor
        : cleanRestDto.llmProvider;

    const existingPlainApiKey = decryptSecret(existing.apiKey);
    const existingPlainLocalKey = decryptSecret(existing.localApiKey);
    const shouldMigrateLocalKeyToApiKey =
      isMigratedLegacyOllama &&
      !existingPlainApiKey.trim() &&
      Boolean(existingPlainLocalKey.trim()) &&
      (effectiveApiKey === undefined || isMaskedValue(effectiveApiKey));

    const data: Prisma.WorkspaceSettingUpdateInput = {
      ...cleanRestDto,
      ...(mappedLegacyProvider !== undefined
        ? { llmProvider: mappedLegacyProvider }
        : {}),
      ...(effectiveAiMode !== undefined
        ? { aiProviderMode: effectiveAiMode, strictZeroAI: false }
        : {}),
      ...(effectiveCloudVendor !== undefined
        ? { cloudAiVendor: effectiveCloudVendor }
        : {}),
      ...(effectiveMaxQuotes !== undefined
        ? { aiMaxQuotesPerRun: normalizeMaxQuotesPerRun(effectiveMaxQuotes) }
        : {}),
      ...(effectiveIncludeRaw !== undefined
        ? { aiIncludeRawFindings: Boolean(effectiveIncludeRaw) }
        : {}),
      ...(effectiveBaseUrl !== undefined ? { llmBaseUrl: effectiveBaseUrl } : {}),
      ...(effectiveModel !== undefined ? { llmModelName: effectiveModel } : {}),
      maxQuotesPerCall: restDto.maxQuotesPerCall ?? existing.maxQuotesPerCall ?? 35,
      maxOutputTokens: restDto.maxOutputTokens ?? existing.maxOutputTokens ?? 1500,
      temperature: 0.2,
      strictStructuredJson: true,
      ...(effectiveApiKey !== undefined && !isMaskedValue(effectiveApiKey)
        ? { apiKey: effectiveApiKey ? encryptSecret(effectiveApiKey) : '' }
        : shouldMigrateLocalKeyToApiKey
        ? { apiKey: existing.localApiKey }
        : {}),
      ...(effectiveLocalApiKey !== undefined && !isMaskedValue(effectiveLocalApiKey)
        ? {
            localApiKey: effectiveLocalApiKey
              ? encryptSecret(effectiveLocalApiKey)
              : '',
          }
        : {}),
      ...(mergedCookies !== undefined
        ? { sessionCookies: mergedCookies as Prisma.InputJsonValue }
        : {}),
      enabledSources: enabledSources as Prisma.InputJsonValue | undefined,
      pdfSections: pdfSections as Prisma.InputJsonValue | undefined,
    };

    const [updated, monthlyTokensUsed, socialAccountStates] = await Promise.all([
      this.prisma.workspaceSetting.update({
        where: { userId },
        data,
      }),
      this.getCurrentMonthTokensUsed(userId),
      this.getSocialAccountStates(userId),
    ]);

    this.emitSettingsUpdated(userId);
    return this.maskSettings(updated, monthlyTokensUsed, socialAccountStates);
  }

  private async persistConnectedSocialSession(
    userId: string,
    platform: SocialPlatformKey,
    plainCookie: string,
    options?: {
      accountId?: string;
      label?: string;
      explicitLabel?: boolean;
    }
  ) {
    const encrypted = encryptSecret(plainCookie);
    const requestedLabel = options?.label?.trim();

    let savedAccount: SocialScraperAccount;
    if (options?.accountId) {
      const target = await this.prisma.socialScraperAccount.findUnique({
        where: { id: options.accountId },
      });
      if (!target || target.platform !== platform) {
        throw new NotFoundException('Akun scraper target tidak ditemukan.');
      }
      if (target.userId !== userId) {
        throw new ForbiddenException(
          'Anda tidak memiliki akses ke akun scraper target tersebut.'
        );
      }
      const shouldUpdateLabel =
        Boolean(requestedLabel) &&
        (options?.explicitLabel || isGenericAccountLabel(target.label));
      savedAccount = await this.prisma.socialScraperAccount.update({
        where: { id: target.id },
        data: {
          ...(shouldUpdateLabel ? { label: requestedLabel } : {}),
          sessionEnc: encrypted,
          status: 'active',
          active: true,
          lastError: null,
          cooldownUntil: null,
          consecutiveFailures: 0,
        },
      });
    } else if (requestedLabel) {
      savedAccount = await this.prisma.socialScraperAccount.upsert({
        where: {
          userId_platform_label: {
            userId,
            platform,
            label: requestedLabel,
          },
        },
        update: {
          sessionEnc: encrypted,
          status: 'active',
          active: true,
          lastError: null,
          cooldownUntil: null,
          consecutiveFailures: 0,
        },
        create: {
          userId,
          platform,
          label: requestedLabel,
          sessionEnc: encrypted,
          status: 'active',
          active: true,
        },
      });
    } else {
      const firstExisting = await this.prisma.socialScraperAccount.findFirst({
        where: { userId, platform },
        orderBy: { createdAt: 'asc' },
      });
      if (firstExisting) {
        savedAccount = await this.prisma.socialScraperAccount.update({
          where: { id: firstExisting.id },
          data: {
            sessionEnc: encrypted,
            status: 'active',
            active: true,
            lastError: null,
            cooldownUntil: null,
            consecutiveFailures: 0,
          },
        });
      } else {
        savedAccount = await this.prisma.socialScraperAccount.create({
          data: {
            userId,
            platform,
            label: 'Akun Terhubung',
            sessionEnc: encrypted,
            status: 'active',
            active: true,
          },
        });
      }
    }

    const [updatedSettings, allAccounts, monthlyTokensUsed] = await Promise.all([
      this.syncSessionCookiesCache(userId),
      this.listSocialAccounts(userId),
      this.getCurrentMonthTokensUsed(userId),
    ]);

    return {
      account: this.toSocialAccountDto(savedAccount),
      accounts: allAccounts,
      settings: this.maskSettings(
        updatedSettings,
        monthlyTokensUsed,
        this.buildSocialAccountStates(allAccounts)
      ),
    };
  }

  async connectSocialAccount(
    userId: string,
    dto: SocialConnectDto
  ): Promise<SocialConnectResponseDto> {
    const label = PLATFORM_NAMES[dto.platform];

    if (dto.mode === 'manual_cookie') {
      const normalized = normalizeManualCookie(
        dto.platform,
        dto.manualCookie || ''
      );
      if (!normalized) {
        const expectedKey =
          dto.platform === 'twitter'
            ? 'auth_token'
            : dto.platform === 'facebook'
            ? 'c_user dan xs'
            : 'sessionid';
        return {
          status: 'error',
          platform: dto.platform,
          message: `Token sesi tidak valid. Pastikan memuat nilai ${expectedKey} untuk ${label}.`,
        };
      }

      const explicitLabel = dto.label?.trim();
      const detectedLabel =
        !explicitLabel
          ? await probeUsernameFromCookie(dto.platform, normalized)
          : undefined;
      const resolvedLabel = explicitLabel || detectedLabel;

      const persisted = await this.persistConnectedSocialSession(
        userId,
        dto.platform,
        normalized,
        {
          accountId: dto.accountId,
          label: resolvedLabel,
          explicitLabel: Boolean(explicitLabel),
        }
      );

      return {
        status: 'connected',
        platform: dto.platform,
        message: `Akun ${persisted.account.label} (${label}) terhubung dan terenkripsi.`,
        account: persisted.account,
        accounts: persisted.accounts,
        settings: persisted.settings,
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
        userId,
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
        const explicitLabel = dto.label?.trim();
        const detected =
          workerRes.detectedUsername?.trim() ||
          (await probeUsernameFromCookie(dto.platform, workerRes.cookieString));
        const fallbackHandle =
          !username.includes('@') || username.startsWith('@')
            ? `@${username.replace(/^@/, '')}`
            : undefined;
        const resolvedLabel = explicitLabel || detected || fallbackHandle;
        const persisted = await this.persistConnectedSocialSession(
          userId,
          dto.platform,
          workerRes.cookieString,
          {
            accountId: dto.accountId,
            label: resolvedLabel,
            explicitLabel: Boolean(explicitLabel),
          }
        );

        return {
          status: 'connected',
          platform: dto.platform,
          message: workerRes.message,
          account: persisted.account,
          accounts: persisted.accounts,
          settings: persisted.settings,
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

  /**
   * Saves cookies captured by the remote ("Login di Browser Server") flow
   * through the same encrypted path as the extension/manual cookie mode.
   */
  async saveRemoteLoginSession(
    userId: string,
    platform: SocialPlatformKey,
    cookieString: string,
    options: { accountId?: string; label?: string; detectedUsername?: string }
  ) {
    const normalized = normalizeManualCookie(platform, cookieString);
    if (!normalized) {
      throw new BadRequestException('Sesi yang ditangkap tidak memuat token login.');
    }
    const explicitLabel = options.label?.trim();
    const resolvedLabel =
      explicitLabel ||
      options.detectedUsername?.trim() ||
      (await probeUsernameFromCookie(platform, normalized));
    return this.persistConnectedSocialSession(userId, platform, normalized, {
      accountId: options.accountId,
      label: resolvedLabel,
      explicitLabel: Boolean(explicitLabel),
    });
  }

  async disconnectSocialAccount(
    userId: string,
    platformParam: string,
    accountId?: string
  ) {
    const platform = platformParam as SocialPlatformKey;
    if (!VALID_SOCIAL_PLATFORMS.has(platform)) {
      throw new BadRequestException(`Platform "${platformParam}" tidak valid.`);
    }

    if (accountId) {
      const target = await this.prisma.socialScraperAccount.findUnique({
        where: { id: accountId },
      });
      if (target && target.userId !== userId) {
        throw new ForbiddenException(
          'Anda tidak memiliki akses untuk memutus akun media sosial ini.'
        );
      }
      await this.prisma.socialScraperAccount
        .updateMany({
          where: { id: accountId, userId, platform },
          data: { sessionEnc: '', status: 'needs_login', lastError: null },
        })
        .catch(() => undefined);
    } else {
      await this.prisma.socialScraperAccount.updateMany({
        where: { userId, platform },
        data: { sessionEnc: '', status: 'needs_login', lastError: null },
      });
    }

    const [updated, accounts, monthlyTokensUsed] = await Promise.all([
      this.syncSessionCookiesCache(userId),
      this.listSocialAccounts(userId),
      this.getCurrentMonthTokensUsed(userId),
    ]);

    return {
      disconnected: true,
      platform,
      accountId,
      message: `Sesi ${PLATFORM_NAMES[platform]} telah diputuskan.`,
      accounts,
      settings: this.maskSettings(
        updated,
        monthlyTokensUsed,
        this.buildSocialAccountStates(accounts)
      ),
    };
  }

  async testSocialSession(
    userId: string,
    platformParam: string,
    accountId?: string
  ): Promise<SocialTestSessionResponseDto> {
    const platform = platformParam as SocialPlatformKey;
    if (!VALID_SOCIAL_PLATFORMS.has(platform)) {
      throw new BadRequestException(`Platform "${platformParam}" tidak valid.`);
    }

    const label = PLATFORM_NAMES[platform];
    const targetAccount = accountId
      ? await this.prisma.socialScraperAccount.findUnique({
          where: { id: accountId },
        })
      : await this.prisma.socialScraperAccount.findFirst({
          where: { userId, platform, NOT: { sessionEnc: '' } },
          orderBy: [{ active: 'desc' }, { createdAt: 'asc' }],
        });

    if (accountId && targetAccount && targetAccount.userId !== userId) {
      throw new ForbiddenException(
        'Anda tidak memiliki akses ke akun media sosial ini.'
      );
    }

    let rawCookie = targetAccount?.sessionEnc
      ? decryptSecret(targetAccount.sessionEnc)
      : '';

    if (!rawCookie) {
      const existing = await this.getOrCreateRawSettings(userId);
      const existingCookies =
        existing.sessionCookies && typeof existing.sessionCookies === 'object'
          ? (existing.sessionCookies as Record<string, string>)
          : {};
      rawCookie = existingCookies[platform]
        ? decryptSecret(existingCookies[platform])
        : '';
    }

    if (!rawCookie) {
      return {
        ok: false,
        platform,
        accountId: targetAccount?.id,
        status: 'needs_login',
        message: `Akun ${label} belum terhubung. Hubungkan akun di Sumber Data terlebih dahulu.`,
      };
    }

    const checkUrls: Record<SocialPlatformKey, string> = {
      twitter: 'https://x.com/home',
      instagram: 'https://www.instagram.com/accounts/edit/',
      tiktok: 'https://www.tiktok.com/setting',
      threads: 'https://www.threads.com/settings',
      facebook: 'https://www.facebook.com/settings',
    };

    const markAccountStatus = async (
      status: SocialAccountStatus,
      lastError: string | null
    ) => {
      if (!targetAccount) return;
      await this.prisma.socialScraperAccount
        .update({
          where: { id: targetAccount.id },
          data: {
            status,
            lastError,
            ...(status === 'active'
              ? { cooldownUntil: null, consecutiveFailures: 0 }
              : {}),
          },
        })
        .catch(() => undefined);
      await this.syncSessionCookiesCache(userId);
    };

    const cookieHeader = extractCookieHeader(rawCookie);
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 10000);
      const res = await fetch(checkUrls[platform], {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          Cookie: cookieHeader,
          'User-Agent':
            'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
          Accept:
            'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'id-ID,id;q=0.9,en-US;q=0.8,en;q=0.7',
          'Sec-Fetch-Dest': 'document',
          'Sec-Fetch-Mode': 'navigate',
          'Sec-Fetch-Site': 'none',
          'Sec-Fetch-User': '?1',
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
          location.includes('login.php') ||
          location.includes('index.php?next=') ||
          location.includes('flow/login') ||
          location.includes('/challenge') ||
          location.includes('/checkpoint'))
      ) {
        const msg = 'Sesi kedaluwarsa, silakan login ulang.';
        await markAccountStatus('needs_login', msg);
        return {
          ok: false,
          platform,
          accountId: targetAccount?.id,
          label: targetAccount?.label,
          status: 'needs_login',
          message: msg,
        };
      }

      if (res.status >= 200 && res.status < 400) {
        const fullText = await res.text().catch(() => '');
        const bodyHtml = fullText.slice(0, 600000);
        const bodyPreview = bodyHtml.slice(0, 12000).toLowerCase();
        const isFacebookLoggedOutHtml =
          platform === 'facebook' &&
          (/"user_id"\s*:\s*"0"/.test(bodyHtml.toLowerCase()) ||
            bodyPreview.includes('login_form'));
        if (
          isFacebookLoggedOutHtml ||
          bodyPreview.includes('"require_login":true') ||
          bodyPreview.includes('checkpoint_required') ||
          bodyPreview.includes('challenge_required') ||
          bodyPreview.includes('verify you are human')
        ) {
          const msg = 'Sesi kedaluwarsa, silakan login ulang.';
          await markAccountStatus('needs_login', msg);
          return {
            ok: false,
            platform,
            accountId: targetAccount?.id,
            label: targetAccount?.label,
            status: 'needs_login',
            message: msg,
          };
        }

        let detectedUsername =
          extractUsernameFromHtml(platform, bodyHtml) ||
          (platform === 'facebook'
            ? extractFacebookUsernameFromUrl(res.headers.get('location') || '')
            : undefined);
        if (!detectedUsername) {
          detectedUsername = await probeUsernameFromCookie(platform, rawCookie);
        }
        let resolvedLabel = targetAccount?.label || label;
        if (
          targetAccount &&
          detectedUsername &&
          isGenericAccountLabel(targetAccount.label)
        ) {
          const renamed = await this.prisma.socialScraperAccount
            .update({
              where: { id: targetAccount.id },
              data: { label: detectedUsername },
            })
            .catch(() => null);
          if (renamed) {
            resolvedLabel = renamed.label;
          }
        }

        await markAccountStatus(
          targetAccount?.active === false ? 'disabled' : 'active',
          null
        );
        return {
          ok: true,
          platform,
          accountId: targetAccount?.id,
          label: resolvedLabel,
          detectedUsername,
          status: targetAccount?.active === false ? 'disabled' : 'active',
          message: `Sesi ${resolvedLabel} aktif.`,
        };
      }

      const msg = 'Sesi kedaluwarsa, silakan login ulang.';
      await markAccountStatus('needs_login', msg);
      return {
        ok: false,
        platform,
        accountId: targetAccount?.id,
        label: targetAccount?.label,
        status: 'needs_login',
        message: msg,
      };
    } catch {
      return {
        ok: false,
        platform,
        accountId: targetAccount?.id,
        message: `Gagal memverifikasi koneksi ${label}. Periksa koneksi internet lalu coba lagi.`,
      };
    }
  }

  async clearAiCache(userId: string) {
    await this.getOrCreateRawSettings(userId);
    const [[, updated], monthlyTokensUsed, socialAccountStates] =
      await Promise.all([
        this.prisma.$transaction([
          this.prisma.aiInsightCache.deleteMany({ where: { userId } }),
          this.prisma.workspaceSetting.update({
            where: { userId },
            data: { cacheHits: 0 },
          }),
        ]),
        this.getCurrentMonthTokensUsed(userId),
        this.getSocialAccountStates(userId),
      ]);
    return this.maskSettings(updated, monthlyTokensUsed, socialAccountStates);
  }

  private async rescoreAllFindings(userId: string) {
    const [thresholdRow, accounts, findings] = await Promise.all([
      this.getThresholds(userId),
      this.prisma.monitoredAccount.findMany({ where: { userId, active: true } }),
      this.prisma.finding.findMany({
        where: {
          version: {
            project: {
              ownerId: userId,
            },
          },
        },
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
      noiseKeywords: normalizeNoiseKeywords(
        thresholdRow.noiseKeywords as string[] | undefined
      ),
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

  async getThresholds(userId: string) {
    const existing = await this.prisma.thresholdConfig.findUnique({
      where: { userId },
    });
    if (existing) {
      return {
        ...existing,
        noiseKeywords: normalizeNoiseKeywords(
          existing.noiseKeywords as string[] | undefined
        ),
      };
    }

    return this.prisma.thresholdConfig.create({
      data: {
        userId,
        enabled: true,
        autoArchiveBelowThreshold: false,
        scoreThreshold: 10,
        parameters: [
          {
            id: 'p-kw',
            type: 'keyword',
            title: 'Kata kunci masalah kritis',
            description:
              'Tambahkan poin jika teks memuat kata kunci masalah berisiko tinggi.',
            points: 5,
            active: true,
            keywords: [
              'error',
              'gagal',
              'otp',
              'lemot',
              'penipuan',
              'hilang',
              'mahal',
              'susah',
              'stuck',
              'kecewa',
            ],
          },
          {
            id: 'p-int',
            type: 'interactions',
            title: 'Interaksi & engagement tinggi',
            description:
              'Bobot tambahan jika total interaksi (likes, shares, komentar) melewati ambang batas.',
            points: 4,
            active: true,
            minInteractions: 500,
          },
          {
            id: 'p-ver',
            type: 'verified',
            title: 'Akun terverifikasi',
            description:
              'Poin ekstra jika penulis memiliki badge terverifikasi atau pengulas aktif.',
            points: 3,
            active: true,
          },
          {
            id: 'p-med',
            type: 'media',
            title: 'Lampiran bukti visual',
            description:
              'Poin tambahan jika kiriman menyertakan tangkapan layar, video, atau lampiran bukti.',
            points: 2,
            active: true,
          },
          {
            id: 'p-tag',
            type: 'direct_tag',
            title: 'Penyebutan Akun / Aplikasi Target',
            description:
              'Menyebut username atau aplikasi target yang dipantau pada project riset.',
            points: 5,
            active: true,
          },
        ] as Prisma.InputJsonValue,
        noiseKeywords: [],
      },
    });
  }

  async updateThresholds(userId: string, dto: UpdateThresholdDto) {
    await this.getThresholds(userId);
    const updated = await this.prisma.thresholdConfig.update({
      where: { userId },
      data: {
        enabled: dto.enabled,
        autoArchiveBelowThreshold: dto.autoArchiveBelowThreshold,
        scoreThreshold: dto.scoreThreshold,
        parameters: dto.parameters as Prisma.InputJsonValue | undefined,
        ...(dto.noiseKeywords !== undefined
          ? {
              noiseKeywords: normalizeNoiseKeywords(
                dto.noiseKeywords
              ) as Prisma.InputJsonValue,
            }
          : {}),
      },
    });
    await this.rescoreAllFindings(userId);
    this.emitSettingsUpdated(userId);
    return {
      ...updated,
      noiseKeywords: normalizeNoiseKeywords(
        updated.noiseKeywords as string[] | undefined
      ),
    };
  }

  private toMonitoredAccountDto(row: {
    id: string;
    handle: string;
    platform: string;
    category: string;
    displayName: string | null;
    avatarUrl: string | null;
    verified?: boolean;
    active: boolean;
    lastChecked: string;
  }): MonitoredAccount {
    return {
      id: row.id,
      handle: row.handle,
      platform: row.platform as MonitoredAccount['platform'],
      category: row.category,
      displayName: row.displayName ?? undefined,
      avatarUrl: row.avatarUrl ?? undefined,
      verified: Boolean(row.verified),
      active: Boolean(row.active),
      lastChecked: row.lastChecked,
    };
  }

  async listMonitoredAccounts(userId: string): Promise<MonitoredAccount[]> {
    const rows = await this.prisma.monitoredAccount.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((row) => this.toMonitoredAccountDto(row));
  }

  async searchMonitoredAccountCandidates(
    userId: string,
    platformInput: string | undefined,
    rawQuery: string | undefined
  ): Promise<MonitoredAccountSearchCandidate[]> {
    const platform = normalizeSearchablePlatform(platformInput);
    if (!platform) {
      throw new BadRequestException(
        `Platform "${platformInput || ''}" tidak didukung untuk pencarian.`
      );
    }

    const trimmed = (rawQuery || '').trim();
    if (!trimmed) return [];

    if (platform === 'playstore') {
      return searchPlayStoreCandidates(trimmed);
    }

    const { searchTerm, cleanHandle } = normalizeSocialQuery(trimmed);
    if (searchTerm.length < 2 && cleanHandle.length < 2) {
      return [];
    }

    const needleLower = (cleanHandle || searchTerm).toLowerCase();

    const sortCandidates = (list: MonitoredAccountSearchCandidate[]) =>
      [...list].sort((a, b) => {
        const verifiedDiff = (b.verified ? 1 : 0) - (a.verified ? 1 : 0);
        if (verifiedDiff !== 0) return verifiedDiff;

        const followersDiff = (b.followerCount ?? -1) - (a.followerCount ?? -1);
        if (followersDiff !== 0) return followersDiff;

        const aHandle = a.identifier.replace(/^@+/, '').toLowerCase();
        const bHandle = b.identifier.replace(/^@+/, '').toLowerCase();
        const prefixDiff =
          (bHandle.startsWith(needleLower) ? 1 : 0) -
          (aHandle.startsWith(needleLower) ? 1 : 0);
        if (prefixDiff !== 0) return prefixDiff;

        const exactDiff =
          (bHandle === needleLower ? 1 : 0) - (aHandle === needleLower ? 1 : 0);
        if (exactDiff !== 0) return exactDiff;

        return (b.resolved ? 1 : 0) - (a.resolved ? 1 : 0);
      });

    let finalCandidates: MonitoredAccountSearchCandidate[];

    if (platform === 'all_social') {
      const socialPlatforms: SocialPlatformKey[] = [
        'tiktok',
        'instagram',
        'twitter',
        'threads',
        'facebook',
      ];
      const settled = await Promise.race([
        Promise.allSettled(
          socialPlatforms.map((sp) =>
            this.searchSingleSocialPlatform(userId, sp, trimmed, 4300)
          )
        ),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 4500)),
      ]);

      const mergedByPlatformKey = new Map<
        string,
        MonitoredAccountSearchCandidate
      >();
      if (Array.isArray(settled)) {
        for (const res of settled) {
          if (res.status !== 'fulfilled') continue;
          for (const cand of res.value) {
            const platKey = cand.platform || 'TikTok';
            const dedupKey = `${platKey}:${cand.identifier.toLowerCase()}`;
            const existing = mergedByPlatformKey.get(dedupKey);
            if (!existing) {
              mergedByPlatformKey.set(dedupKey, cand);
            } else {
              mergedByPlatformKey.set(
                dedupKey,
                mergeSocialCandidate(existing, cand, [platKey])
              );
            }
          }
        }
      }
      finalCandidates = sortCandidates(
        Array.from(mergedByPlatformKey.values())
      ).slice(0, 8);
    } else {
      const single = await this.searchSingleSocialPlatform(
        userId,
        platform,
        trimmed,
        4500
      );
      finalCandidates = sortCandidates(single).slice(0, 8);
    }

    return Promise.all(
      finalCandidates.map(async (cand) => {
        if (!cand.avatarUrl) return cand;
        const stableAvatar = await resolveStableAvatarUrl(cand.avatarUrl);
        return stableAvatar === cand.avatarUrl
          ? cand
          : { ...cand, avatarUrl: stableAvatar };
      })
    );
  }

  private async searchSingleSocialPlatform(
    userId: string,
    platform: SocialPlatformKey,
    trimmed: string,
    overallBudgetMs = 4500
  ): Promise<MonitoredAccountSearchCandidate[]> {
    const { searchTerm, cleanHandle } = normalizeSocialQuery(trimmed);
    if (searchTerm.length < 2 && cleanHandle.length < 2) {
      return [];
    }

    const sourceDisplay = getPlatformDisplayName(platform);
    const activeSocialAccount = await this.prisma.socialScraperAccount.findFirst(
      {
        where: {
          userId,
          platform,
          active: true,
          status: 'active',
          NOT: { sessionEnc: '' },
        },
        orderBy: [{ lastUsedAt: 'desc' }, { createdAt: 'asc' }],
      }
    );

    let rawCookie = activeSocialAccount?.sessionEnc
      ? decryptSecret(activeSocialAccount.sessionEnc)
      : '';

    if (!rawCookie) {
      const settings = await this.prisma.workspaceSetting.findUnique({
        where: { userId },
        select: { sessionCookies: true },
      });
      const cookiesObj =
        settings?.sessionCookies && typeof settings.sessionCookies === 'object'
          ? (settings.sessionCookies as Record<string, string | undefined>)
          : {};
      rawCookie = cookiesObj[platform]
        ? decryptSecret(cookiesObj[platform])
        : '';
    }

    const startedAt = Date.now();
    const OVERALL_BUDGET_MS = overallBudgetMs;
    const needle = cleanHandle || searchTerm;
    const shouldLookupHandle =
      cleanHandle.length >= 2 && cleanHandle.length <= 35;

    // Step A: Platform session search + exact handle lookup + workspace DB matches
    const [
      sessionRes,
      publicMetaRes,
      monitoredRows,
      connectedAccounts,
      findingRows,
    ] = await Promise.all([
      rawCookie
        ? searchSocialSessionCandidates(
            platform,
            searchTerm,
            cleanHandle,
            rawCookie
          ).catch(() => [])
        : Promise.resolve([]),
      shouldLookupHandle
        ? lookupPublicSocialProfileMeta(
            platform,
            cleanHandle,
            rawCookie || undefined,
            2500
          ).catch(() => null)
        : Promise.resolve(null),
      this.prisma.monitoredAccount
        .findMany({
          where: {
            userId,
            platform: sourceDisplay,
            OR: [
              { handle: { contains: needle, mode: 'insensitive' } },
              { displayName: { contains: searchTerm, mode: 'insensitive' } },
            ],
          },
          select: {
            handle: true,
            displayName: true,
            avatarUrl: true,
            verified: true,
          },
          take: 8,
        })
        .catch(() => []),
      this.prisma.socialScraperAccount
        .findMany({
          where: { userId, platform },
          select: { label: true, status: true },
          orderBy: { createdAt: 'asc' },
        })
        .catch(() => []),
      this.prisma.finding
        .findMany({
          where: {
            source: sourceDisplay,
            version: { project: { ownerId: userId } },
            OR: [
              { author: { contains: searchTerm, mode: 'insensitive' } },
              {
                mentionedAccount: {
                  contains: needle,
                  mode: 'insensitive',
                },
              },
              { quote: { contains: `@${needle}`, mode: 'insensitive' } },
            ],
          },
          select: {
            author: true,
            mentionedAccount: true,
            quote: true,
            isVerified: true,
          },
          orderBy: { createdAt: 'desc' },
          take: 60,
        })
        .catch(() => []),
    ]);

    const monitoredCandidates: MonitoredAccountSearchCandidate[] = [];
    for (const acc of monitoredRows) {
      const safe = cleanSocialHandle(acc.handle);
      if (!safe) continue;
      monitoredCandidates.push({
        identifier: `@${safe}`,
        displayName: acc.displayName?.trim() || `@${safe}`,
        subtitle: `Tersimpan di Deteksi Mention · ${sourceDisplay}`,
        avatarUrl: acc.avatarUrl || undefined,
        verified: Boolean(acc.verified),
        resolved: true,
      });
    }

    const connectedCandidates: MonitoredAccountSearchCandidate[] = [];
    for (const acc of connectedAccounts) {
      if (isGenericAccountLabel(acc.label)) continue;
      const safe = cleanSocialHandle(acc.label);
      if (!safe) continue;
      if (!safe.toLowerCase().includes(needle.toLowerCase())) continue;
      connectedCandidates.push({
        identifier: `@${safe}`,
        displayName: `@${safe}`,
        subtitle: `Akun terhubung di Pengaturan · ${sourceDisplay}`,
        verified: false,
        resolved: true,
      });
    }

    const findingCandidates = extractSocialHandlesFromFindings(
      findingRows,
      searchTerm,
      cleanHandle
    );

    const byIdentifier = new Map<string, MonitoredAccountSearchCandidate>();
    const fallbackSubtitles = [
      sourceDisplay,
      'Tersimpan di Deteksi Mention',
      'Akun terhubung di Pengaturan',
      'Ditemukan di hasil riset',
    ];
    const addCandidate = (c: MonitoredAccountSearchCandidate) => {
      const safeId = cleanSocialHandle(c.identifier);
      const normalizedId = safeId ? `@${safeId}` : c.identifier;
      const normalizedCandidate: MonitoredAccountSearchCandidate = {
        ...c,
        platform: c.platform || sourceDisplay,
        identifier: normalizedId,
        displayName: c.displayName?.trim() || normalizedId,
        verified: Boolean(c.verified),
      };
      const key = normalizedId.toLowerCase();
      const existing = byIdentifier.get(key);
      if (!existing) {
        byIdentifier.set(key, normalizedCandidate);
        return;
      }
      byIdentifier.set(
        key,
        mergeSocialCandidate(existing, normalizedCandidate, fallbackSubtitles)
      );
    };

    for (const candidate of sessionRes) addCandidate(candidate);
    if (publicMetaRes) addCandidate(publicMetaRes);
    for (const candidate of monitoredCandidates) addCandidate(candidate);
    for (const candidate of connectedCandidates) addCandidate(candidate);
    for (const candidate of findingCandidates) addCandidate(candidate);

    // Step B: Public web search discovery + variant handle probing when fewer than 5 accounts found
    const remainingAfterStepA = OVERALL_BUDGET_MS - (Date.now() - startedAt);
    if (byIdentifier.size < 5 && remainingAfterStepA > 600) {
      const stepBTimer = Math.min(2500, remainingAfterStepA - 200);
      const variants = buildPublicHandleVariants(
        searchTerm,
        cleanHandle,
        platform
      ).filter((h) => !byIdentifier.has(`@${h.toLowerCase()}`));

      const [webDiscovered, ...variantMetas] = await Promise.all([
        searchPublicWebSocialHandles(platform, searchTerm, stepBTimer).catch(
          () => []
        ),
        ...variants
          .slice(0, 6)
          .map((h) =>
            lookupPublicSocialProfileMeta(
              platform,
              h,
              rawCookie || undefined,
              Math.min(1800, stepBTimer)
            ).catch(() => null)
          ),
      ]);

      for (const candidate of variantMetas) {
        if (candidate) addCandidate(candidate);
      }
      for (const candidate of webDiscovered) {
        addCandidate(candidate);
      }
    }

    // Step C: Parallel profile enrichment (1800ms cap per item) for top candidates missing metadata or verified status
    const remainingForStepC = OVERALL_BUDGET_MS - (Date.now() - startedAt);
    if (remainingForStepC > 400) {
      const perItemTimeout = Math.min(1800, Math.max(500, remainingForStepC - 150));
      const toEnrich = Array.from(byIdentifier.values())
        .slice(0, 6)
        .filter(
          (cand) =>
            !cand.avatarUrl ||
            cand.followerCount === undefined ||
            !cand.verified
        );
      if (toEnrich.length > 0) {
        const enriched = await Promise.allSettled(
          toEnrich.map((cand) =>
            lookupPublicSocialProfileMeta(
              platform,
              cand.identifier.replace(/^@+/, ''),
              rawCookie || undefined,
              perItemTimeout
            )
          )
        );
        for (const res of enriched) {
          if (res.status === 'fulfilled' && res.value) {
            addCandidate(res.value);
          }
        }
      }
    }

    if (
      byIdentifier.size < 8 &&
      cleanHandle.length >= 2 &&
      !searchTerm.includes(' ') &&
      !byIdentifier.has(`@${cleanHandle.toLowerCase()}`)
    ) {
      addCandidate({
        identifier: `@${cleanHandle}`,
        displayName: `@${cleanHandle}`,
        subtitle: sourceDisplay,
        verified: false,
        resolved: false,
      });
    }

    return Array.from(byIdentifier.values());
  }

  async proxyAvatarImage(
    rawUrl: string | undefined
  ): Promise<{ buffer: Buffer; contentType: string } | null> {
    if (!rawUrl || !isAllowedAvatarCdnUrl(rawUrl)) {
      return null;
    }
    return fetchAvatarBuffer(rawUrl, 3000, 350 * 1024);
  }

  async createMonitoredAccount(userId: string, dto: CreateAccountDto) {
    const raw = dto.handle.trim();
    const isSocialHandle =
      dto.platform !== 'Play Store' && dto.platform !== 'Jurnal (OpenAlex)';
    let normalizedHandle = raw.replace(/^@+/, '');
    if (dto.platform === 'Play Store') {
      normalizedHandle = extractPlayStorePackageId(raw) || normalizedHandle;
    } else if (isSocialHandle) {
      const parsed = normalizeSocialQuery(raw);
      const token = (parsed.cleanHandle || raw.replace(/^@+/, '')).replace(
        /\s+/g,
        ''
      );
      normalizedHandle = token.startsWith('@') ? token : `@${token}`;
    }

    if (!normalizedHandle || normalizedHandle === '@') {
      throw new BadRequestException(
        'Username atau Package ID aplikasi wajib diisi dengan format yang valid.'
      );
    }

    const existing = await this.prisma.monitoredAccount.findFirst({
      where: {
        userId,
        platform: dto.platform,
        handle: { equals: normalizedHandle, mode: 'insensitive' },
      },
    });
    if (existing) {
      throw new ConflictException(
        `"${normalizedHandle}" pada ${dto.platform} sudah terdaftar di Daftar Mention.`
      );
    }

    try {
      const created = await this.prisma.monitoredAccount.create({
        data: {
          userId,
          handle: normalizedHandle,
          platform: dto.platform,
          category: (dto.category || '').trim() || 'own',
          displayName: dto.displayName?.trim() || null,
          avatarUrl: dto.avatarUrl?.trim() || null,
          verified: Boolean(dto.verified),
          active: dto.active ?? true,
          lastChecked: new Date().toISOString().slice(0, 10),
        },
      });
      await this.rescoreAllFindings(userId);
      return this.toMonitoredAccountDto(created);
    } catch (err) {
      if ((err as { code?: string })?.code === 'P2002') {
        throw new ConflictException(
          `"${normalizedHandle}" pada ${dto.platform} sudah terdaftar di Daftar Mention.`
        );
      }
      throw err;
    }
  }

  async updateMonitoredAccount(
    userId: string,
    id: string,
    dto: UpdateAccountDto
  ) {
    const existing = await this.prisma.monitoredAccount.findUnique({
      where: { id },
    });
    if (!existing) {
      throw new NotFoundException(`Akun pantauan ${id} tidak ditemukan.`);
    }
    if (existing.userId !== userId) {
      throw new ForbiddenException(
        'Anda tidak memiliki akses ke akun pantauan ini.'
      );
    }

    let normalizedHandle = dto.handle;
    if (dto.handle !== undefined) {
      const targetPlatform = dto.platform ?? existing.platform;
      const raw = dto.handle.trim();
      const isSocial = targetPlatform !== 'Play Store' && targetPlatform !== 'Jurnal (OpenAlex)' && targetPlatform !== 'CSV / Manual';
      if (targetPlatform === 'Play Store') {
        normalizedHandle = extractPlayStorePackageId(raw) || raw;
      } else if (isSocial) {
        const parsed = normalizeSocialQuery(raw);
        const token = (parsed.cleanHandle || raw.replace(/^@+/, '')).replace(/\s+/g, '');
        normalizedHandle = token ? (token.startsWith('@') ? token : `@${token}`) : raw;
      } else {
        normalizedHandle = raw;
      }
    }

    try {
      const updated = await this.prisma.monitoredAccount.update({
        where: { id },
        data: {
          handle: normalizedHandle,
          platform: dto.platform,
          category: dto.category,
          displayName:
            dto.displayName !== undefined
              ? dto.displayName.trim() || null
              : undefined,
          avatarUrl:
            dto.avatarUrl !== undefined
              ? dto.avatarUrl.trim() || null
              : undefined,
          verified:
            dto.verified !== undefined ? Boolean(dto.verified) : undefined,
          active: dto.active,
          lastChecked: dto.lastChecked,
        },
      });
      await this.rescoreAllFindings(userId);
      return this.toMonitoredAccountDto(updated);
    } catch (err) {
      if ((err as { code?: string })?.code === 'P2002') {
        throw new ConflictException(
          `Akun atau aplikasi tersebut sudah terdaftar pada platform ini.`
        );
      }
      throw err;
    }
  }

  async deleteMonitoredAccount(userId: string, id: string) {
    const existing = await this.prisma.monitoredAccount.findUnique({
      where: { id },
    });
    if (!existing) {
      throw new NotFoundException(`Akun pantauan ${id} tidak ditemukan.`);
    }
    if (existing.userId !== userId) {
      throw new ForbiddenException(
        'Anda tidak memiliki akses ke akun pantauan ini.'
      );
    }
    await this.prisma.monitoredAccount.delete({ where: { id } });
    await this.rescoreAllFindings(userId);
    return { deleted: true, id };
  }

  async testLlmConnection(
    userId: string,
    dto: TestLlmDto
  ): Promise<TestLlmResponseDto> {
    let saved: WorkspaceSetting | null = null;
    try {
      saved = await this.prisma.workspaceSetting.findUnique({
        where: { userId },
      });
    } catch {
      // Allow testing credentials even when DB is unreachable
    }

    const savedApiKey =
      decryptSecret(saved?.apiKey) ||
      (saved?.aiProviderMode === 'local_ollama'
        ? decryptSecret(saved?.localApiKey)
        : '');
    const resolvedApiKey =
      dto.apiKey !== undefined && !isMaskedValue(dto.apiKey)
        ? dto.apiKey
        : savedApiKey;
    const resolvedMode: AiProviderMode | undefined =
      (dto.mode as string | undefined) === 'local_ollama'
        ? 'cloud_token'
        : (dto.mode as AiProviderMode | undefined);
    const resolvedVendor: CloudAiVendor | undefined =
      (dto.mode as string | undefined) === 'local_ollama'
        ? dto.cloudVendor || 'custom'
        : dto.cloudVendor;

    return this.aiOrchestrator.testConnection(saved, {
      mode: resolvedMode,
      cloudVendor: resolvedVendor,
      llmProvider: dto.llmProvider as WorkspaceSettings['llmProvider'] | undefined,
      rawApiKey: resolvedApiKey,
      rawLocalApiKey: resolvedApiKey,
      baseUrl: dto.baseUrl,
      model: dto.model,
      llmBaseUrl: dto.llmBaseUrl,
      llmModelName: dto.llmModelName,
      ollamaBaseUrl: dto.ollamaBaseUrl,
      temperature: 0.2,
      strictStructuredJson: true,
    });
  }

  async listLlmModels(
    userId: string,
    dto: ListLlmModelsDto
  ): Promise<ListLlmModelsResponseDto> {
    let saved: WorkspaceSetting | null = null;
    try {
      saved = await this.prisma.workspaceSetting.findUnique({
        where: { userId },
      });
    } catch {
      // Allow querying models even when DB is unreachable
    }

    const savedApiKey =
      decryptSecret(saved?.apiKey) ||
      (saved?.aiProviderMode === 'local_ollama'
        ? decryptSecret(saved?.localApiKey)
        : '');
    const resolvedApiKey =
      dto.apiKey !== undefined && !isMaskedValue(dto.apiKey)
        ? dto.apiKey
        : dto.localApiKey !== undefined && !isMaskedValue(dto.localApiKey)
        ? dto.localApiKey
        : savedApiKey;

    const effectiveProvider =
      (dto.mode as string | undefined) === 'local_ollama'
        ? dto.cloudVendor || 'custom'
        : dto.cloudVendor ||
          dto.llmProvider ||
          (saved?.aiProviderMode === 'local_ollama' ? 'custom' : saved?.cloudAiVendor) ||
          saved?.llmProvider ||
          'custom';

    const effectiveBaseUrl =
      dto.baseUrl !== undefined
        ? dto.baseUrl
        : dto.llmBaseUrl !== undefined
        ? dto.llmBaseUrl
        : saved?.llmBaseUrl ||
          (saved?.aiProviderMode === 'local_ollama' ? saved?.ollamaBaseUrl : '') ||
          '';

    return this.llmClient.listModels({
      llmProvider: effectiveProvider,
      apiKey: resolvedApiKey,
      llmBaseUrl: effectiveBaseUrl,
      ollamaBaseUrl: saved?.ollamaBaseUrl || 'http://localhost:11434/v1',
    });
  }
}
