import { randomUUID } from 'node:crypto';
import { FindingStatusEnum, Prisma } from '@prisma/client';
import type IORedis from 'ioredis';
import {
  buildAuthorFrequencyMap,
  calculateFindingScore,
  decodeHtmlEntities,
  deduplicateFindings,
  detectCrossDomainNoise,
  deriveBrandTermsFromHandles,
  detectStructuralSpam,
  isBrandOwnedAuthor,
  mentionsBrandTerm,
  parseBrandKeywords,
  resolveRequiredBrandTerms,
  extractCoreQueryTerms,
  Finding,
  findMatchedNoiseKeyword,
  findVerifiedMentionHandle,
  formatScrapeBreakdown,
  isWithinDateRange,
  KeywordChannelSyncReport,
  KeywordScopeTargetAccount,
  KeywordScopeType,
  matchesExpandedContext,
  matchesExcludeKeywords,
  normalizeKeywordScopeConfig,
  normalizeNoiseKeywords,
  passesDomainAnchorGate,
  SourcePlatform,
  StoredSocialCookie,
  ThresholdConfig,
} from '@signal/shared';
import { decryptSecret } from '../common/secret-crypto';
import { prisma } from '../prisma';
import { publishWorkspaceEvent } from '../queues/events-publisher';
import {
  classifyFindingsForPreTriage,
  findingStatusToEnum,
} from '../triage/autoTriage';
import {
  mapSourcePlatformToSocialKey,
  pickSocialAccountForScrape,
  reportSocialAccountOutcome,
} from './account-pool';
import { OpenAlexAdapter } from './openalex.adapter';
import {
  createPlaywrightSessionPool,
  PlaywrightSessionPool,
} from './playwright-fallback';
import {
  InstagramAdapter,
  PlayStoreAdapter,
  XAdapter,
} from './social.adapters';
import { ThreadsAdapter } from './threads.adapter';
import { FacebookAdapter } from './facebook.adapter';
import { TikTokAdapter } from './tiktok.adapter';
import {
  AdapterTimeoutError,
  extractSmartBrandAnchors,
  isAbortOrTimeoutError,
  pickUserAgent,
  RawScrapedItem,
  SessionCookiesConfig,
  SourceAdapter,
} from './types';

export {
  OpenAlexAdapter,
  PlayStoreAdapter,
  XAdapter,
  InstagramAdapter,
  TikTokAdapter,
  ThreadsAdapter,
};

export const ADAPTERS: SourceAdapter[] = [
  new XAdapter(),
  new InstagramAdapter(),
  new TikTokAdapter(),
  new ThreadsAdapter(),
  new FacebookAdapter(),
  new PlayStoreAdapter(),
  new OpenAlexAdapter(),
];

function delay(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export interface ScoredScrapedFinding extends Finding {
  score: number;
  isMentionCollection: boolean;
  publishedAtIso?: string;
}

export interface ChannelAccountMeta {
  accountId: string | null;
  accountLabel: string | null;
}

export interface ScrapePipelineOptions {
  userId?: string;
  versionId?: string;
  query: string;
  keywordId?: string;
  sources?: SourcePlatform[];
  onlySources?: SourcePlatform[];
  enabledSources?: Record<string, boolean>;
  maxItemsPerScrape?: number;
  targetPerChannel?: number;
  timeoutSeconds?: number;
  requestDelayMs?: number;
  rotateUserAgent?: boolean;
  language?: 'id' | 'en';
  proxyEndpoint?: string;
  sessionCookies?: SessionCookiesConfig;
  thresholdConfig?: ThresholdConfig;
  monitoredHandles?: string[];
  monitoredInstagramHandles?: string[];
  scopeType?: KeywordScopeType;
  targetAccounts?: KeywordScopeTargetAccount[];
  postUrls?: string[];
  maxRating?: number | null;
  dateRangeDays?: 7 | 30 | 90 | null;
  excludeKeywords?: string[];
  keywordFilter?: string;
  projectTitle?: string;
  projectDescription?: string;
  /** Project "Produk / brand target" field: comma separated brand aliases. */
  projectBrandKeywords?: string;
  sessionPool?: PlaywrightSessionPool;
  existingFindings?: {
    code: string;
    author: string;
    source?: string;
    keywordId?: string | null;
    quote?: string;
    referenceUrl?: string;
  }[];
  isCancelled?: () => Promise<boolean>;
  onChannelStart?: (platform: SourcePlatform) => Promise<string | null>;
}

export interface ScrapePipelineResult {
  rawCollectedCount: number;
  findings: ScoredScrapedFinding[];
  channelReports: KeywordChannelSyncReport[];
  channelLogIds: Map<string, string>;
  channelAccountMeta: Map<string, ChannelAccountMeta>;
  channelFinishedAt: Map<string, Date>;
  cancelled?: boolean;
}

function isSourceEnabledInSettings(
  platform: SourcePlatform,
  enabledSources: Record<string, boolean>
): boolean {
  if (platform === 'X / Twitter') return enabledSources.twitter !== false;
  if (platform === 'Instagram') return enabledSources.instagram !== false;
  if (platform === 'TikTok') return enabledSources.tiktok !== false;
  if (platform === 'Threads') return enabledSources.threads !== false;
  if (platform === 'Facebook') return enabledSources.facebook !== false;
  if (platform === 'Play Store') return enabledSources.playStore !== false;
  if (platform === 'Jurnal (OpenAlex)') return enabledSources.openAlex !== false;
  return true;
}

function filterMonitoredHandlesForProject(
  handles: string[],
  projectText: string
): string[] {
  const text = projectText.replace(/[^a-z0-9\s]/g, ' ');
  return handles.filter((raw) => {
    const clean = raw.trim().replace(/^@+/, '').toLowerCase();
    if (!clean) return false;
    const segments = /^[a-z0-9_]+(\.[a-z0-9_]+)+$/.test(clean)
      ? clean.split('.').filter((seg) => !['com', 'id', 'co', 'app', 'android', 'mobile', 'apps', 'www'].includes(seg))
      : [
          clean
            .replace(/[_.-]+/g, '')
            .replace(/(?:indonesia|official|support|helpdesk|care|app|id)$/i, '')
            .replace(/^(?:halo|hello)/, ''),
        ];
    return segments.some(
      (seg) => seg.length >= 3 && new RegExp(`(?:^|\\s)${seg}`).test(text)
    );
  });
}

export async function runScrapePipeline(
  options: ScrapePipelineOptions
): Promise<ScrapePipelineResult> {
  const perChannelTarget = Math.min(
    500,
    Math.max(1, options.targetPerChannel ?? 25)
  );
  const timeoutSeconds = Math.min(
    300,
    Math.max(15, options.timeoutSeconds ?? 60)
  );
  const timeoutMs = timeoutSeconds * 1000;
  const maxItems = Math.max(
    options.maxItemsPerScrape ?? 50,
    perChannelTarget * Math.max(1, (options.sources || []).length || 1)
  );
  const delayMs = options.requestDelayMs ?? 0;
  const rotateUa = options.rotateUserAgent ?? true;
  const language: 'id' | 'en' = options.language === 'en' ? 'en' : 'id';
  const enabledSources = options.enabledSources || {
    twitter: true,
    instagram: true,
    tiktok: true,
    threads: true,
    facebook: true,
    playStore: true,
    openAlex: true,
  };
  const thresholdConfig: ThresholdConfig = options.thresholdConfig || {
    scoreThreshold: 10,
    parameters: [],
  };
  const explicitBrandKeywords = parseBrandKeywords(options.projectBrandKeywords);
  const projectRelevanceText = [
    options.projectTitle || '',
    options.projectDescription || '',
    options.query || '',
    options.keywordFilter || '',
    explicitBrandKeywords.join(' '),
    ...(options.targetAccounts || []).flatMap((t) => [t.identifier || '', t.displayName || '']),
  ]
    .join(' ')
    .toLowerCase();
  // Monitored accounts are workspace-wide. Only keep the ones that belong to this project's
  // brand, otherwise @gojekindonesia / com.gojek.gopay leak into every other project.
  const handles = filterMonitoredHandlesForProject(
    options.monitoredHandles || [],
    projectRelevanceText
  );
  const existingFindings = options.existingFindings || [];
  const kwSources =
    options.onlySources && options.onlySources.length > 0
      ? options.onlySources
      : options.sources || [];

  const nowIso = new Date().toISOString();
  const channelReports: KeywordChannelSyncReport[] = [];
  const channelLogIds = new Map<string, string>();
  const channelAccountMeta = new Map<string, ChannelAccountMeta>();
  const channelFinishedAt = new Map<string, Date>();

  const activeAdapters = ADAPTERS.filter((a) => {
    if (kwSources.length > 0 && !kwSources.includes(a.platform)) {
      return false;
    }
    if (!isSourceEnabledInSettings(a.platform, enabledSources)) {
      channelReports.push({
        source: a.platform,
        status: 'skipped_unauthenticated',
        collectedCount: 0,
        addedCount: 0,
        message: 'Sumber data dinonaktifkan di Pengaturan.',
        syncedAt: nowIso,
      });
      return false;
    }
    return true;
  });

  const monitoredAppIds = handles
    .map((h) => h.trim().replace(/^@+/, ''))
    .filter((h) => /^[a-z][a-z0-9_]*(\.[a-z0-9_]+)+$/i.test(h));

  const monitoredInstagramHandles =
    options.monitoredInstagramHandles &&
    options.monitoredInstagramHandles.length > 0
      ? options.monitoredInstagramHandles
      : handles
          .map((h) => h.trim())
          .filter(
            (h) =>
              h.startsWith('@') &&
              !/^[a-z][a-z0-9_]*(\.[a-z0-9_]+)+$/i.test(h.slice(1))
          )
          .map((h) => h.slice(1));

  const scopeType: KeywordScopeType = options.scopeType || 'global';
  const effectiveKeywordFilter =
    scopeType === 'global'
      ? options.query
      : (options.keywordFilter ?? '').trim();
  const hasExplicitKeywordFilter =
    scopeType === 'global' || effectiveKeywordFilter.length > 0;
  const coreTerms = hasExplicitKeywordFilter
    ? extractCoreQueryTerms(effectiveKeywordFilter)
    : [];
  const targetAccounts = Array.isArray(options.targetAccounts)
    ? options.targetAccounts
    : [];
  const postUrls = Array.isArray(options.postUrls) ? options.postUrls : [];
  const excludeKeywords = Array.isArray(options.excludeKeywords)
    ? options.excludeKeywords
    : [];
  const maxRating = options.maxRating ?? null;
  const dateRangeDays = options.dateRangeDays ?? null;
  const brandAnchors = extractSmartBrandAnchors({
    targetAccounts,
    monitoredHandles: handles,
    projectTitle: options.projectTitle,
    brandKeywords: explicitBrandKeywords,
    relevanceText: projectRelevanceText,
  });
  // Global scope: every social post must name the researched product, otherwise "top up gagal"
  // pulls in GoPay, ShopeePay and bank complaints.
  const requiredBrandTerms =
    scopeType === 'global'
      ? resolveRequiredBrandTerms({
          explicitBrandKeywords: options.projectBrandKeywords,
          titleBrandAnchors: brandAnchors,
          queryTerms: coreTerms,
        })
      : [];
  const ownAccountHandles = Array.from(
    new Set(
      [
        ...handles,
        ...targetAccounts.map((acc) => acc.identifier || ''),
      ]
        .map((h) => h.trim())
        .filter((h) => h.length >= 3 && !/^[a-z0-9_]+(\.[a-z0-9_]+)+$/i.test(h.replace(/^@+/, '')))
    )
  );
  const ownBrandTerms = Array.from(
    new Set([
      ...requiredBrandTerms,
      ...explicitBrandKeywords,
      ...deriveBrandTermsFromHandles(targetAccounts.map((acc) => acc.identifier || '')),
    ])
  );
  const ownSessionPool = options.sessionPool
    ? null
    : createPlaywrightSessionPool();
  const activeSessionPool = options.sessionPool || ownSessionPool || undefined;
  const collected: RawScrapedItem[] = [];
  const filteredOutBySource = new Map<string, number>();
  let cancelled = false;
  try {
  for (let i = 0; i < activeAdapters.length; i++) {
    if (options.isCancelled && (await options.isCancelled())) {
      cancelled = true;
      break;
    }
    const adapter = activeAdapters[i];
    if (i > 0 && delayMs > 0) {
      await delay(Math.min(delayMs, 1500));
    }

    if (options.onChannelStart) {
      const logId = await options
        .onChannelStart(adapter.platform)
        .catch(() => null);
      if (logId) {
        channelLogIds.set(adapter.platform, logId);
      }
    }

    const socialKey = mapSourcePlatformToSocialKey(adapter.platform);
    const triedAccountIds = new Set<string>();
    const maxAttempts = socialKey ? 4 : 1;
    let lastPickedAccountId: string | null = null;
    let lastPickedAccountLabel: string | null = null;

    let res: {
      items: RawScrapedItem[];
      status: KeywordChannelSyncReport['status'];
      message: string;
      retryAfterMs?: number;
      extractionStrategy?: string;
    } = {
      items: [],
      status: 'skipped_unauthenticated',
      message: 'Belum ada akun aktif terhubung di Sumber Data.',
    };

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      let pickedAccountId: string | null = null;
      let originalCookie = '';
      let adapterSessionCookies = options.sessionCookies;

      if (socialKey) {
        const picked = await pickSocialAccountForScrape(
          options.userId || '',
          socialKey,
          options.sessionCookies || {},
          triedAccountIds
        );
        if (!picked.cookie) {
          if (attempt === 0) {
            lastPickedAccountLabel = picked.label;
            res = {
              items: [],
              status: picked.fallbackStatus || 'skipped_unauthenticated',
              message:
                picked.fallbackMessage ||
                'Belum ada akun aktif terhubung di Sumber Data.',
            };
          }
          break;
        }
        pickedAccountId = picked.accountId;
        lastPickedAccountId = picked.accountId;
        lastPickedAccountLabel = picked.label;
        originalCookie = picked.cookie;
        if (pickedAccountId) {
          triedAccountIds.add(pickedAccountId);
        }
        adapterSessionCookies = {
          ...(options.sessionCookies || {}),
          [socialKey]: picked.cookie,
        };
      }

      const controller = new AbortController();
      const partialItems: RawScrapedItem[] = [];
      const capturedSetCookies: string[] = [];
      const capturedPlaywrightCookies: StoredSocialCookie[] = [];
      const ctx = {
        query: options.query,
        limit: perChannelTarget,
        userAgent: pickUserAgent(rotateUa, i + attempt),
        language,
        proxyEndpoint: options.proxyEndpoint,
        sessionCookies: adapterSessionCookies,
        monitoredAppIds,
        monitoredInstagramHandles,
        brandAnchors,
        projectTitle: options.projectTitle,
        projectDescription: options.projectDescription,
        scopeType,
        targetAccounts,
        postUrls,
        maxRating,
        dateRangeDays,
        excludeKeywords,
        keywordFilter: effectiveKeywordFilter,
        signal: controller.signal,
        timeoutMs,
        partialItems,
        capturedSetCookies,
        capturedPlaywrightCookies,
        sessionPool: activeSessionPool,
      };

      let timeoutHandle: ReturnType<typeof setTimeout> | null = null;
      let cancelPollHandle: ReturnType<typeof setInterval> | null = null;
      let cancelledMidAdapter = false;

      try {
        const adapterPromise = adapter.scrapeWithReport
          ? adapter.scrapeWithReport(ctx)
          : adapter.scrape(ctx).then((items) => ({
              items,
              status: 'success' as const,
              message: 'Selesai',
            }));

        const timeoutPromise = new Promise<never>((_, reject) => {
          timeoutHandle = setTimeout(() => {
            controller.abort();
            reject(new AdapterTimeoutError());
          }, timeoutMs);
        });

        if (options.isCancelled) {
          cancelPollHandle = setInterval(() => {
            void options.isCancelled?.().then((isCanc) => {
              if (isCanc) {
                cancelledMidAdapter = true;
                controller.abort();
              }
            });
          }, 2000);
        }

        res = await Promise.race([adapterPromise, timeoutPromise]);
      } catch (err) {
        controller.abort();
        const dedupePartial = (items: RawScrapedItem[]) => {
          const seen = new Set<string>();
          const out: RawScrapedItem[] = [];
          for (const it of items) {
            const key = (it.referenceUrl || it.quote || '').trim().toLowerCase();
            if (!key || seen.has(key)) continue;
            seen.add(key);
            out.push(it);
            if (out.length >= perChannelTarget) break;
          }
          return out;
        };
        if (cancelledMidAdapter) {
          cancelled = true;
          res = {
            items: dedupePartial(partialItems),
            status: 'cancelled',
            message: 'Penarikan data dihentikan oleh pengguna.',
          };
        } else if (
          err instanceof AdapterTimeoutError ||
          isAbortOrTimeoutError(err) ||
          controller.signal.aborted
        ) {
          const dedupedPartial = dedupePartial(partialItems);
          res = {
            items: dedupedPartial,
            status: 'timeout',
            message: `Batas waktu ${timeoutSeconds} detik tercapai (${dedupedPartial.length} kutipan tersimpan). Coba jalankan ulang atau naikkan batas waktu.`,
          };
        } else {
          const errMsg =
            err instanceof Error ? err.message : 'kesalahan tidak terduga';
          res = {
            items: dedupePartial(partialItems),
            status: 'error',
            message: `Gagal menarik data (${errMsg.slice(0, 100)}). Coba jalankan ulang.`,
          };
        }
      } finally {
        if (timeoutHandle) clearTimeout(timeoutHandle);
        if (cancelPollHandle) clearInterval(cancelPollHandle);
      }
      if (cancelled) break;

      if (socialKey && options.userId) {
        await reportSocialAccountOutcome({
          userId: options.userId,
          accountId: pickedAccountId,
          platformKey: socialKey,
          status: res.status,
          message: res.message,
          originalCookie,
          capturedSetCookies,
          updatedCookies:
            capturedPlaywrightCookies.length > 0
              ? capturedPlaywrightCookies
              : undefined,
          retryAfterMs: res.retryAfterMs,
        }).catch((err) => {
          console.warn('[worker] Gagal memperbarui status akun sosial:', err);
        });

        if (
          (res.status === 'session_expired' || res.status === 'rate_limited') &&
          pickedAccountId &&
          attempt + 1 < maxAttempts
        ) {
          continue;
        }
      }
      if (res.extractionStrategy) {
        console.log(
          `[worker:scrape] ${adapter.platform} (${res.status}) via ${res.extractionStrategy}: ${res.items.length} items`
        );
      }
      break;
    }

    const targetBrandsForRelevance = Array.from(
      new Set([
        ...brandAnchors,
        ...handles,
        ...targetAccounts.flatMap((acc) => [
          acc.identifier || '',
          acc.displayName || '',
        ]),
      ])
    ).filter((b) => b.trim().length >= 2);

    const cappedItems = res.items.slice(0, perChannelTarget);
    const rawFetchedCount = cappedItems.length;
    const isUserVoiceSource =
      adapter.platform !== 'Play Store' && adapter.platform !== 'Jurnal (OpenAlex)';
    const relevantItems = cappedItems.filter((item) => {
      // Posts and replies written by the brand / researched account itself are not user voice.
      if (
        isUserVoiceSource &&
        scopeType !== 'account_content' &&
        isBrandOwnedAuthor(item.author, ownBrandTerms, ownAccountHandles)
      ) {
        return false;
      }
      // Structural spam: fake CS numbers, official CS templates, promos, giveaways, tutorials.
      // Custom noise keywords are kept and auto-archived later, as before.
      if (adapter.platform !== 'Jurnal (OpenAlex)') {
        const spam = detectStructuralSpam(item.quote, undefined, item.author);
        // Store reviews are written by app users; a "promo" mention there is usually a complaint.
        const reviewCommercial = spam?.kind === 'commercial' && adapter.platform === 'Play Store';
        if (spam?.isSpam && spam.kind !== 'custom_keyword' && !reviewCommercial) {
          return false;
        }
      }
      // Adapters flag account-scope items as direct tags; global scope never gets that bypass.
      const trustedDirectTag = Boolean(item.isDirectTag) && scopeType !== 'global';
      if (
        !trustedDirectTag &&
        detectCrossDomainNoise(item.quote, {
          projectTitle: options.projectTitle,
          projectDescription: options.projectDescription,
          author: item.author,
        })
      ) {
        return false;
      }
      if (
        coreTerms.length > 0 &&
        !matchesExpandedContext(item.quote, coreTerms, targetBrandsForRelevance)
      ) {
        return false;
      }
      const anchorContent =
        adapter.platform === 'Play Store'
          ? `${item.quote} ${item.author || ''}`
          : item.quote;
      if (
        !passesDomainAnchorGate(
          anchorContent,
          {
            projectTitle: options.projectTitle,
            projectDescription: options.projectDescription,
            targetBrands: targetBrandsForRelevance,
          },
          {
            source: adapter.platform,
            isDirectTag: trustedDirectTag,
          }
        )
      ) {
        return false;
      }
      if (
        isUserVoiceSource &&
        requiredBrandTerms.length > 0 &&
        !mentionsBrandTerm(item.quote, requiredBrandTerms, {
          mentionedAccount: item.mentionedAccount,
        })
      ) {
        return false;
      }
      if (excludeKeywords.length > 0 && matchesExcludeKeywords(item.quote, excludeKeywords)) {
        return false;
      }
      if (dateRangeDays != null && !isWithinDateRange(item.publishedAt, dateRangeDays)) {
        return false;
      }
      if (
        maxRating != null &&
        adapter.platform === 'Play Store' &&
        typeof item.rating === 'number' &&
        item.rating > maxRating
      ) {
        return false;
      }
      return true;
    });
    const filteredOutCount = Math.max(0, rawFetchedCount - relevantItems.length);
    if (filteredOutCount > 0) {
      filteredOutBySource.set(
        adapter.platform,
        (filteredOutBySource.get(adapter.platform) || 0) + filteredOutCount
      );
    }

    channelAccountMeta.set(adapter.platform, {
      accountId: lastPickedAccountId,
      accountLabel: lastPickedAccountLabel,
    });
    channelFinishedAt.set(adapter.platform, new Date());
    collected.push(...relevantItems);
    channelReports.push({
      source: adapter.platform,
      status: res.status,
      collectedCount: relevantItems.length,
      fetchedCount: rawFetchedCount,
      passedFilterCount: relevantItems.length,
      filteredOutCount,
      addedCount: 0,
      message:
        res.status === 'timeout'
          ? `Batas waktu ${timeoutSeconds} detik tercapai (${relevantItems.length} kutipan tersimpan)`
          : res.message,
      syncedAt: new Date().toISOString(),
    });
  }
  } finally {
    if (ownSessionPool) {
      await ownSessionPool.closeAll();
    }
  }

  let maxNum = 100;
  for (const f of existingFindings) {
    const m = f.code.match(/FND-(\d+)/);
    if (m) maxNum = Math.max(maxNum, parseInt(m[1], 10));
  }

  const today = new Date().toISOString().slice(0, 10);
  const keywordId = options.keywordId || 'kw-pipeline';
  const existingCodeSet = new Set(existingFindings.map((e) => e.code));

  const existingShared: Finding[] = existingFindings.map((e) => {
    const resolvedSource = (e.source as SourcePlatform) || 'CSV / Manual';
    return {
      id: e.code,
      versionId: options.versionId,
      keywordId: e.keywordId || keywordId,
      keywordLabel: options.query,
      quote: e.quote || '',
      author: e.author,
      source: resolvedSource,
      channel:
        mapSourcePlatformToSocialKey(resolvedSource) ||
        resolvedSource.toLowerCase(),
      referenceUrl: e.referenceUrl || '',
      createdAt: today,
      status: 'Raw / Perlu Triage',
      labels: [],
    };
  });

  const existingKeywordChannelCounts = new Map<string, number>();
  for (const e of existingFindings) {
    if (!e.keywordId || e.keywordId === keywordId) {
      const src = e.source || 'CSV / Manual';
      existingKeywordChannelCounts.set(
        src,
        (existingKeywordChannelCounts.get(src) || 0) + 1
      );
    }
  }

  const mentionTargetTerms = Array.from(
    new Set(
      [
        ...handles,
        ...(options.targetAccounts || []).flatMap((t) => [
          t.identifier || '',
          t.displayName || '',
        ]),
      ]
        .map((s) => s.trim())
        .filter(Boolean)
    )
  );

  const publishedAtByCandidateId = new Map<string, string>();
  const candidateShared: Finding[] = collected.map((c, idx) => {
    const id = `FND-${maxNum + idx + 1}`;
    let createdAt = today;
    if (c.publishedAt != null) {
      const parsed =
        c.publishedAt instanceof Date
          ? c.publishedAt
          : typeof c.publishedAt === 'number'
            ? new Date(c.publishedAt > 1e12 ? c.publishedAt : c.publishedAt * 1000)
            : new Date(String(c.publishedAt).trim());
      if (!Number.isNaN(parsed.getTime()) && parsed.getTime() <= Date.now() + 86_400_000) {
        createdAt = parsed.toISOString().slice(0, 10);
        publishedAtByCandidateId.set(id, parsed.toISOString());
      }
    }
    const decodedQuote = decodeHtmlEntities(c.quote || '').trim();
    const decodedAuthor = decodeHtmlEntities(c.author || '').trim();
    const verifiedMention = findVerifiedMentionHandle(
      {
        quote: decodedQuote,
        author: decodedAuthor,
        mentionedAccount: c.mentionedAccount,
      },
      mentionTargetTerms
    );
    return {
      id,
      versionId: options.versionId,
      keywordId,
      keywordLabel: options.query,
      quote: decodedQuote,
      author: decodedAuthor,
      source: c.source,
      channel:
        c.channel ||
        mapSourcePlatformToSocialKey(c.source) ||
        c.source.toLowerCase(),
      externalId: c.externalId,
      referenceUrl: c.referenceUrl,
      createdAt,
      status: 'Raw / Perlu Triage',
      labels: [],
      likes: c.likes,
      shares: c.shares,
      comments: c.comments,
      interactions: c.interactions,
      isVerified: c.isVerified,
      hasMedia: c.hasMedia,
      isDirectTag: verifiedMention !== null,
      mentionedAccount: verifiedMention ?? undefined,
    };
  });

  const dedupedNew = deduplicateFindings([
    ...existingShared,
    ...candidateShared,
  ])
    .filter((f) => !existingCodeSet.has(f.id) && f.quote.trim().length > 0)
    .slice(0, Math.max(1, maxItems));

  const authorFreqMap = buildAuthorFrequencyMap([
    ...existingFindings,
    ...dedupedNew,
  ]);

  const scored: ScoredScrapedFinding[] = dedupedNew.map((item) => {
    const evalScore = calculateFindingScore(
      item,
      thresholdConfig,
      mentionTargetTerms,
      authorFreqMap
    );
    return {
      ...item,
      score: evalScore.totalScore,
      isMentionCollection: evalScore.isMentionCollection,
      publishedAtIso: publishedAtByCandidateId.get(item.id),
    };
  });

  const addedBySource = new Map<string, number>();
  for (const item of scored) {
    addedBySource.set(item.source, (addedBySource.get(item.source) || 0) + 1);
  }

  const finalReports: KeywordChannelSyncReport[] = channelReports.map((rep) => {
    const addedCount = addedBySource.get(rep.source) || 0;
    const filteredOutCount =
      rep.filteredOutCount ?? filteredOutBySource.get(rep.source) ?? 0;
    const fetchedCount = rep.fetchedCount ?? rep.collectedCount + filteredOutCount;
    const passedFilterCount = rep.passedFilterCount ?? rep.collectedCount;
    const breakdown = formatScrapeBreakdown({
      fetchedCount,
      passedFilterCount,
      filteredOutCount,
    });
    const breakdownSuffix = breakdown ? ` (${breakdown})` : '';

    if (rep.status === 'timeout') {
      return {
        ...rep,
        fetchedCount,
        passedFilterCount,
        filteredOutCount,
        addedCount,
        message: `Batas waktu ${timeoutSeconds} detik tercapai · ${addedCount} baru tersimpan${breakdownSuffix}`,
      };
    }

    if (rep.status === 'success') {
      if (passedFilterCount > 0) {
        const storedInChannel =
          (existingKeywordChannelCounts.get(rep.source) || 0) + addedCount;
        return {
          ...rep,
          fetchedCount,
          passedFilterCount,
          filteredOutCount,
          addedCount,
          message:
            addedCount > 0
              ? `${addedCount} kutipan baru tersimpan.${breakdown ? ` ${breakdown}.` : ''}${
                  passedFilterCount > addedCount
                    ? ` ${passedFilterCount - addedCount} sudah ada sebelumnya (duplikat).`
                    : ''
                }`
              : storedInChannel > 0
                ? `0 kutipan baru (${storedInChannel} sudah tersimpan sebelumnya).${breakdown ? ` ${breakdown}.` : ''}`
                : `0 kutipan baru (duplikat/tidak valid).${breakdown ? ` ${breakdown}.` : ''}`,
        };
      }
      if (fetchedCount > 0 || filteredOutCount > 0) {
        return {
          ...rep,
          fetchedCount,
          passedFilterCount: 0,
          filteredOutCount,
          addedCount: 0,
          message: `0 kutipan lolos filter.${breakdown ? ` ${breakdown}.` : ''}`,
        };
      }
      return {
        ...rep,
        fetchedCount: 0,
        passedFilterCount: 0,
        filteredOutCount: 0,
        addedCount: 0,
        message: `${rep.message}${breakdown ? ` (${breakdown})` : ''}`,
      };
    }
    return {
      ...rep,
      fetchedCount,
      passedFilterCount,
      filteredOutCount,
      addedCount,
    };
  });

  return {
    rawCollectedCount: collected.length,
    findings: scored,
    channelReports: finalReports,
    channelLogIds,
    channelAccountMeta,
    channelFinishedAt,
    cancelled,
  };
}

function mergeChannelReports(
  existing: KeywordChannelSyncReport[],
  incoming: KeywordChannelSyncReport[],
  replaceOnlySources?: SourcePlatform[]
): KeywordChannelSyncReport[] {
  if (!replaceOnlySources || replaceOnlySources.length === 0) {
    return incoming;
  }
  const replaceSet = new Set<string>(replaceOnlySources);
  const incomingBySource = new Map<string, KeywordChannelSyncReport>(
    incoming.map((r) => [r.source, r])
  );
  const kept = existing.filter(
    (r) =>
      r.source !== 'system' &&
      !replaceSet.has(r.source) &&
      !incomingBySource.has(r.source)
  );
  return [...kept, ...incoming];
}

export async function executeKeywordScrape(
  keywordId: string,
  options?: {
    clearRaw?: boolean;
    onlySources?: SourcePlatform[];
    batchId?: string;
    redis?: IORedis;
    sessionPool?: PlaywrightSessionPool;
  }
): Promise<{
  versionId: string;
  addedCount: number;
  channelReports: KeywordChannelSyncReport[];
  cancelled?: boolean;
}> {
  const kw = await prisma.keyword.findUnique({
    where: { id: keywordId },
    include: {
      version: {
        select: {
          projectId: true,
          project: { select: { ownerId: true, name: true, description: true, brandKeywords: true } },
        },
      },
    },
  });
  if (!kw) {
    throw new Error(`Keyword ${keywordId} not found`);
  }
  const ownerId = kw.version.project.ownerId;
  const projectId = kw.version.projectId;

  const cancelKey = `signal:cancel:keyword:${keywordId}`;
  const isCancelled = async (): Promise<boolean> => {
    if (!options?.redis || options.redis.status !== 'ready') return false;
    try {
      return (await options.redis.get(cancelKey)) === '1';
    } catch {
      return false;
    }
  };
  const clearCancelFlag = async () => {
    if (!options?.redis || options.redis.status !== 'ready') return;
    await options.redis.del(cancelKey).catch(() => undefined);
  };

  if (await isCancelled()) {
    await clearCancelFlag();
    await prisma.keyword
      .update({
        where: { id: kw.id },
        data: { syncStatus: 'idle', syncStartedAt: null },
      })
      .catch(() => undefined);
    return {
      versionId: kw.versionId,
      addedCount: 0,
      channelReports: [],
      cancelled: true,
    };
  }

  const batchId = options?.batchId || randomUUID();
  const createdLogIds: string[] = [];

  await prisma.keyword.update({
    where: { id: kw.id },
    data: { syncStatus: 'running', syncStartedAt: new Date() },
  });
  await publishWorkspaceEvent({
    type: 'keyword-updated',
    ownerId,
    projectId,
    versionId: kw.versionId,
    keywordId: kw.id,
  });

  try {
    if (options?.clearRaw) {
      await prisma.finding.deleteMany({
        where: {
          keywordId: kw.id,
          status: FindingStatusEnum.raw,
          ...(options.onlySources && options.onlySources.length > 0
            ? { source: { in: options.onlySources } }
            : {}),
        },
      });
    }

    const [settings, thresholdRow, accounts, existingFindings] =
      await Promise.all([
        prisma.workspaceSetting.findUnique({ where: { userId: ownerId } }),
        prisma.thresholdConfig.findUnique({ where: { userId: ownerId } }),
        prisma.monitoredAccount.findMany({ where: { userId: ownerId, active: true } }),
        prisma.finding.findMany({
          where: { versionId: kw.versionId },
          select: {
            id: true,
            code: true,
            source: true,
            keywordId: true,
            author: true,
            quote: true,
            referenceUrl: true,
          },
        }),
      ]);

    const thresholdConfig: ThresholdConfig = {
      enabled: thresholdRow?.enabled ?? true,
      autoArchiveBelowThreshold:
        thresholdRow?.autoArchiveBelowThreshold ?? false,
      scoreThreshold: thresholdRow?.scoreThreshold ?? 10,
      parameters:
        (thresholdRow?.parameters as unknown as ThresholdConfig['parameters']) ||
        [],
      noiseKeywords: normalizeNoiseKeywords(
        thresholdRow?.noiseKeywords as string[] | undefined
      ),
    };

    const kwSources = Array.isArray(kw.sources)
      ? (kw.sources as SourcePlatform[])
      : [];
    const scopeConfig = normalizeKeywordScopeConfig(kw.scopeConfig);

    const pipelineRes = await runScrapePipeline({
      userId: ownerId,
      versionId: kw.versionId,
      query: kw.query,
      keywordId: kw.id,
      sources: kwSources,
      onlySources: options?.onlySources,
      enabledSources:
        (settings?.enabledSources as Record<string, boolean>) || undefined,
      maxItemsPerScrape: settings?.maxItemsPerScrape ?? 50,
      targetPerChannel: kw.targetPerChannel ?? 25,
      timeoutSeconds: kw.timeoutSeconds ?? 60,
      requestDelayMs: settings?.requestDelayMs ?? 800,
      rotateUserAgent: settings?.rotateUserAgent ?? true,
      language: settings?.synthesisLanguage === 'en' ? 'en' : 'id',
      proxyEndpoint: settings?.proxyEndpoint || undefined,
      sessionCookies: (() => {
        const safeDecrypt = (val?: string): string => {
          try {
            return decryptSecret(val);
          } catch {
            return '';
          }
        };
        const raw = (settings?.sessionCookies || {}) as SessionCookiesConfig;
        return {
          twitter: safeDecrypt(raw.twitter),
          instagram: safeDecrypt(raw.instagram),
          tiktok: safeDecrypt(raw.tiktok),
          threads: safeDecrypt(raw.threads),
          facebook: safeDecrypt(raw.facebook),
        };
      })(),
      thresholdConfig,
      monitoredHandles: accounts.map((a) => a.handle),
      monitoredInstagramHandles: accounts
        .filter((a) => a.platform === 'Instagram')
        .map((a) => a.handle.trim().replace(/^@+/, ''))
        .filter(Boolean),
      scopeType: scopeConfig.scopeType,
      targetAccounts: scopeConfig.targetAccounts,
      postUrls: scopeConfig.postUrls,
      maxRating: scopeConfig.maxRating,
      dateRangeDays: scopeConfig.dateRangeDays,
      excludeKeywords: scopeConfig.excludeKeywords,
      keywordFilter: scopeConfig.keywordFilter,
      projectTitle: kw.version.project.name,
      projectDescription: kw.version.project.description,
      projectBrandKeywords: kw.version.project.brandKeywords,
      sessionPool: options?.sessionPool,
      existingFindings,
      isCancelled,
      onChannelStart: async (platform) => {
        const row = await prisma.scrapeLog.create({
          data: {
            keywordId: kw.id,
            batchId,
            platform,
            status: 'running',
            message: 'Sedang menarik data...',
          },
        });
        createdLogIds.push(row.id);
        return row.id;
      },
    });

    if (pipelineRes.cancelled || (await isCancelled())) {
      await clearCancelFlag();
      if (createdLogIds.length > 0) {
        await prisma.scrapeLog
          .updateMany({
            where: { id: { in: createdLogIds }, status: 'running' },
            data: {
              status: 'cancelled',
              message: 'Dihentikan sebelum selesai',
              finishedAt: new Date(),
            },
          })
          .catch(() => undefined);
      }
      await prisma.keyword
        .updateMany({
          where: { id: kw.id, syncStatus: { in: ['running', 'queued'] } },
          data: { syncStatus: 'idle', syncStartedAt: null },
        })
        .catch(() => undefined);
      await publishWorkspaceEvent({
        type: 'keyword-updated',
        ownerId,
        projectId,
        versionId: kw.versionId,
        keywordId: kw.id,
      });
      return {
        versionId: kw.versionId,
        addedCount: 0,
        channelReports: pipelineRes.channelReports,
        cancelled: true,
      };
    }

    const projectAnchorText = [
      kw.version.project.name,
      kw.version.project.description,
      kw.query,
    ]
      .map((s) => (s || '').trim())
      .filter(Boolean)
      .join('. ');

    const triageRelevanceText = [
      kw.version.project.name,
      kw.version.project.description,
      kw.version.project.brandKeywords,
      kw.query,
      scopeConfig.keywordFilter || '',
      ...(scopeConfig.targetAccounts || []).map((t) => `${t.identifier || ''} ${t.displayName || ''}`),
    ]
      .join(' ')
      .toLowerCase();
    const projectMonitoredHandles = filterMonitoredHandlesForProject(
      accounts.map((a) => a.handle),
      triageRelevanceText
    );
    const triageBrandAnchors = extractSmartBrandAnchors({
      targetAccounts: scopeConfig.targetAccounts,
      monitoredHandles: projectMonitoredHandles,
      projectTitle: kw.version.project.name,
      brandKeywords: parseBrandKeywords(kw.version.project.brandKeywords),
      relevanceText: triageRelevanceText,
    });
    const targetTermsForTriage = Array.from(
      new Set(
        [
          ...triageBrandAnchors,
          ...projectMonitoredHandles,
          ...(scopeConfig.targetAccounts || []).flatMap((t) => [
            t.identifier || '',
            t.displayName || '',
          ]),
        ]
          .map((s) => s.trim())
          .filter(Boolean)
      )
    );

    const triageSuggestions =
      pipelineRes.findings.length > 0
        ? await classifyFindingsForPreTriage(
            pipelineRes.findings.map((f) => ({
              quote: f.quote,
              author: f.author,
              source: f.source,
              isDirectTag: f.isDirectTag,
            })),
            settings?.localClusteringModel || 'minilm-l12-v2',
            {
              noiseKeywords: thresholdConfig.noiseKeywords,
              scopeType: scopeConfig.scopeType,
              projectAnchorText,
              projectName: kw.version.project.name,
              projectDescription: kw.version.project.description,
              targetTerms: targetTermsForTriage,
            }
          )
        : [];

    // Kode FND dihitung pipeline dari snapshot sebelum scraping (bisa beberapa
    // menit lalu). Temuan lain yang masuk ke versi ini selama scraping bisa
    // memakai kode yang sama, dan createMany({ skipDuplicates }) akan
    // membuang baris bentrok secara diam-diam. Hitung ulang dari DB terkini.
    let freshMaxCode = 100;
    const currentCodes = await prisma.finding.findMany({
      where: { versionId: kw.versionId },
      select: { code: true },
    });
    for (const row of currentCodes) {
      const m = row.code.match(/FND-(\d+)/);
      if (m) freshMaxCode = Math.max(freshMaxCode, parseInt(m[1], 10));
    }

    const rowsToInsert = pipelineRes.findings.map((item, idx) => {
      const matchedBlockedKw = findMatchedNoiseKeyword(
        item.quote,
        thresholdConfig.noiseKeywords
      );
      const autoNoise =
        Boolean(matchedBlockedKw) ||
        (thresholdConfig.enabled !== false &&
          thresholdConfig.autoArchiveBelowThreshold &&
          !item.isMentionCollection);
      const suggestion = triageSuggestions[idx];
      return {
        code: `FND-${freshMaxCode + idx + 1}`,
        versionId: kw.versionId,
        keywordId: kw.id,
        keywordLabel: kw.query,
        quote: item.quote,
        author: item.author,
        source: item.source,
        referenceUrl: item.referenceUrl,
        score: item.score,
        status: autoNoise ? FindingStatusEnum.noise : FindingStatusEnum.raw,
        sentimentLabel: null,
        isIncludedInAnalysis: false,
        labels: [] as Prisma.InputJsonValue,
        isMentionCollection: item.isMentionCollection,
        interactions: item.interactions ?? 0,
        likes: item.likes ?? 0,
        shares: item.shares ?? 0,
        comments: item.comments ?? 0,
        isVerified: Boolean(item.isVerified),
        hasMedia: Boolean(item.hasMedia),
        isDirectTag: Boolean(item.isDirectTag),
        mentionedAccount: item.mentionedAccount,
        suggestedStatus: suggestion
          ? findingStatusToEnum(suggestion.suggestedStatus)
          : null,
        suggestionConfidence: suggestion ? suggestion.confidence : null,
        suggestionReason: suggestion ? suggestion.reason : null,
        ...(item.publishedAtIso ? { createdAt: new Date(item.publishedAtIso) } : {}),
      };
    });

    const insertResult =
      rowsToInsert.length > 0
        ? await prisma.finding.createMany({
            data: rowsToInsert,
            skipDuplicates: true,
          })
        : { count: 0 };

    const dbCountsRows = await prisma.finding
      .groupBy({
        by: ['source'],
        where: { versionId: kw.versionId, keywordId: kw.id },
        _count: { _all: true },
      })
      .catch(() => []);
    const dbCountBySource = new Map<string, number>(
      dbCountsRows.map((r) => [r.source, r._count._all])
    );

    const finishedAt = new Date();
    for (const rep of pipelineRes.channelReports) {
      if (
        rep.status === 'success' &&
        rep.collectedCount > 0 &&
        (rep.addedCount ?? 0) === 0
      ) {
        const verifiedStoredCount = dbCountBySource.get(rep.source) ?? 0;
        const breakdown = formatScrapeBreakdown({
          fetchedCount: rep.fetchedCount,
          passedFilterCount: rep.passedFilterCount,
          filteredOutCount: rep.filteredOutCount,
        });
        const suffix = breakdown ? ` ${breakdown}.` : '';
        rep.message =
          verifiedStoredCount > 0
            ? `0 kutipan baru (${verifiedStoredCount} sudah tersimpan sebelumnya).${suffix}`
            : `0 kutipan baru (duplikat/tidak valid).${suffix}`;
      }
      const logId = pipelineRes.channelLogIds.get(rep.source);
      const acctMeta = pipelineRes.channelAccountMeta.get(rep.source);
      const channelDoneAt = pipelineRes.channelFinishedAt.get(rep.source) || finishedAt;
      const isFailure =
        rep.status === 'error' ||
        rep.status === 'session_expired' ||
        rep.status === 'rate_limited' ||
        rep.status === 'timeout';
      const errDetail = isFailure ? rep.message : null;
      if (logId) {
        await prisma.scrapeLog
          .update({
            where: { id: logId },
            data: {
              accountId: acctMeta?.accountId ?? null,
              accountLabel: acctMeta?.accountLabel ?? null,
              status: rep.status,
              collectedCount: rep.collectedCount,
              addedCount: rep.addedCount ?? 0,
              message: rep.message,
              errorMessage: errDetail,
              finishedAt: channelDoneAt,
            },
          })
          .catch(() => undefined);
      } else {
        await prisma.scrapeLog
          .create({
            data: {
              keywordId: kw.id,
              batchId,
              platform: rep.source,
              accountId: acctMeta?.accountId ?? null,
              accountLabel: acctMeta?.accountLabel ?? null,
              status: rep.status,
              collectedCount: rep.collectedCount,
              addedCount: rep.addedCount ?? 0,
              message: rep.message,
              errorMessage: errDetail,
              startedAt: channelDoneAt,
              finishedAt: channelDoneAt,
            },
          })
          .catch(() => undefined);
      }
    }

    const totalCountForKeyword = await prisma.finding.count({
      where: { keywordId: kw.id },
    });

    const existingReports = Array.isArray(kw.lastSyncReport)
      ? (kw.lastSyncReport as unknown as KeywordChannelSyncReport[])
      : [];
    const mergedReports = mergeChannelReports(
      existingReports,
      pipelineRes.channelReports,
      options?.onlySources
    );

    const hasSuccessChannel = mergedReports.some(
      (r) => r.status === 'success'
    );
    const hasErrorChannel = mergedReports.some(
      (r) =>
        r.status === 'error' ||
        r.status === 'session_expired' ||
        r.status === 'rate_limited'
    );
    const nextSyncStatus =
      !hasSuccessChannel && hasErrorChannel && insertResult.count === 0
        ? 'error'
        : 'idle';

    await prisma.keyword.update({
      where: { id: kw.id },
      data: {
        totalScraped: totalCountForKeyword,
        syncStatus: nextSyncStatus,
        syncStartedAt: null,
        lastSyncReport:
          mergedReports as unknown as Prisma.InputJsonValue,
        lastSyncedAt: finishedAt,
      },
    });
    await publishWorkspaceEvent({
      type: 'keyword-updated',
      ownerId,
      projectId,
      versionId: kw.versionId,
      keywordId: kw.id,
    });

    return {
      versionId: kw.versionId,
      addedCount: insertResult.count,
      channelReports: mergedReports,
    };
  } catch (err) {
    const errMsg =
      err instanceof Error ? err.message : 'Terjadi kendala saat menarik data';
    if (createdLogIds.length > 0) {
      await prisma.scrapeLog
        .updateMany({
          where: { id: { in: createdLogIds }, status: 'running' },
          data: {
            status: 'error',
            message: errMsg,
            errorMessage: errMsg,
            finishedAt: new Date(),
          },
        })
        .catch(() => undefined);
    }
    await prisma.keyword
      .update({
        where: { id: kw.id },
        data: {
          syncStatus: 'error',
          syncStartedAt: null,
          lastSyncReport: [
            {
              source: 'system',
              status: 'error',
              collectedCount: 0,
              addedCount: 0,
              message: `Penarikan data gagal: ${errMsg}. Periksa koneksi atau coba jalankan ulang.`,
              syncedAt: new Date().toISOString(),
            },
          ] as unknown as Prisma.InputJsonValue,
        },
      })
      .catch(() => undefined);
    await publishWorkspaceEvent({
      type: 'keyword-updated',
      ownerId,
      projectId,
      versionId: kw.versionId,
      keywordId: kw.id,
    });
    throw err;
  }
}
