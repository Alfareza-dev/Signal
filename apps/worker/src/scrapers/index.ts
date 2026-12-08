import { FindingStatusEnum, Prisma } from '@prisma/client';
import {
  buildAuthorFrequencyMap,
  calculateFindingScore,
  deduplicateFindings,
  Finding,
  KeywordChannelSyncReport,
  SourcePlatform,
  ThresholdConfig,
} from '@signal/shared';
import { prisma } from '../prisma';
import { OpenAlexAdapter } from './openalex.adapter';
import {
  InstagramAdapter,
  PlayStoreAdapter,
  XAdapter,
} from './social.adapters';
import { ThreadsAdapter } from './threads.adapter';
import { TikTokAdapter } from './tiktok.adapter';
import {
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
  new PlayStoreAdapter(),
  new OpenAlexAdapter(),
];

function delay(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export interface ScoredScrapedFinding extends Finding {
  score: number;
  isMentionCollection: boolean;
}

export interface ScrapePipelineOptions {
  query: string;
  keywordId?: string;
  sources?: SourcePlatform[];
  enabledSources?: Record<string, boolean>;
  maxItemsPerScrape?: number;
  requestDelayMs?: number;
  rotateUserAgent?: boolean;
  language?: 'id' | 'en';
  proxyEndpoint?: string;
  sessionCookies?: SessionCookiesConfig;
  thresholdConfig?: ThresholdConfig;
  monitoredHandles?: string[];
  monitoredInstagramHandles?: string[];
  existingFindings?: { code: string; author: string; quote?: string }[];
}

export interface ScrapePipelineResult {
  rawCollectedCount: number;
  findings: ScoredScrapedFinding[];
  channelReports: KeywordChannelSyncReport[];
}

function isSourceEnabledInSettings(
  platform: SourcePlatform,
  enabledSources: Record<string, boolean>
): boolean {
  if (platform === 'X / Twitter') return enabledSources.twitter !== false;
  if (platform === 'Instagram') return enabledSources.instagram !== false;
  if (platform === 'TikTok') return enabledSources.tiktok !== false;
  if (platform === 'Threads') return enabledSources.threads !== false;
  if (platform === 'Play Store') return enabledSources.playStore !== false;
  if (platform === 'Jurnal (OpenAlex)') return enabledSources.openAlex !== false;
  return true;
}

export async function runScrapePipeline(
  options: ScrapePipelineOptions
): Promise<ScrapePipelineResult> {
  const maxItems = options.maxItemsPerScrape ?? 50;
  const delayMs = options.requestDelayMs ?? 0;
  const rotateUa = options.rotateUserAgent ?? true;
  const language: 'id' | 'en' = options.language === 'en' ? 'en' : 'id';
  const enabledSources = options.enabledSources || {
    twitter: true,
    instagram: true,
    tiktok: true,
    threads: true,
    playStore: true,
    openAlex: true,
  };
  const thresholdConfig: ThresholdConfig = options.thresholdConfig || {
    scoreThreshold: 10,
    parameters: [],
  };
  const handles = options.monitoredHandles || [];
  const existingFindings = options.existingFindings || [];
  const kwSources = options.sources || [];

  const nowIso = new Date().toISOString();
  const channelReports: KeywordChannelSyncReport[] = [];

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
        message: 'Dilewati — Kanal dinonaktifkan di Pengaturan Workspace',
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

  const collected: RawScrapedItem[] = [];
  for (let i = 0; i < activeAdapters.length; i++) {
    const adapter = activeAdapters[i];
    if (i > 0 && delayMs > 0) {
      await delay(Math.min(delayMs, 1500));
    }
    // Bagi kuota lebih besar ke kanal yang benar-benar bisa menarik data tanpa token
    const perAdapterLimit =
      adapter.key === 'playstore' || adapter.key === 'openalex'
        ? Math.max(5, Math.ceil(maxItems * 0.5))
        : Math.max(
            3,
            Math.ceil(maxItems / Math.max(1, activeAdapters.length))
          );

    const ctx = {
      query: options.query,
      limit: perAdapterLimit,
      userAgent: pickUserAgent(rotateUa, i),
      language,
      proxyEndpoint: options.proxyEndpoint,
      sessionCookies: options.sessionCookies,
      monitoredAppIds,
      monitoredInstagramHandles,
    };

    const res = adapter.scrapeWithReport
      ? await adapter.scrapeWithReport(ctx)
      : {
          items: await adapter.scrape(ctx),
          status: 'success' as const,
          message: 'Selesai',
        };

    collected.push(...res.items);
    channelReports.push({
      source: adapter.platform,
      status: res.status,
      collectedCount: res.items.length,
      addedCount: 0,
      message: res.message,
      syncedAt: new Date().toISOString(),
    });
  }

  let maxNum = 100;
  for (const f of existingFindings) {
    const m = f.code.match(/FND-(\d+)/);
    if (m) maxNum = Math.max(maxNum, parseInt(m[1], 10));
  }

  const today = new Date().toISOString().slice(0, 10);
  const keywordId = options.keywordId || 'kw-pipeline';
  const existingCodeSet = new Set(existingFindings.map((e) => e.code));

  const existingShared: Finding[] = existingFindings.map((e) => ({
    id: e.code,
    keywordId,
    keywordLabel: options.query,
    quote: e.quote || '',
    author: e.author,
    source: 'CSV / Manual',
    referenceUrl: '',
    createdAt: today,
    status: 'Raw / Perlu Triage',
    labels: [],
  }));

  const candidateShared: Finding[] = collected.map((c, idx) => ({
    id: `FND-${maxNum + idx + 1}`,
    keywordId,
    keywordLabel: options.query,
    quote: c.quote,
    author: c.author,
    source: c.source,
    referenceUrl: c.referenceUrl,
    createdAt: today,
    status: 'Raw / Perlu Triage',
    labels: [],
    likes: c.likes,
    shares: c.shares,
    comments: c.comments,
    interactions: c.interactions,
    isVerified: c.isVerified,
    hasMedia: c.hasMedia,
    isDirectTag: c.isDirectTag,
    mentionedAccount: c.mentionedAccount,
  }));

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
      handles,
      authorFreqMap
    );
    return {
      ...item,
      score: evalScore.totalScore,
      isMentionCollection: evalScore.isMentionCollection,
    };
  });

  const addedBySource = new Map<SourcePlatform, number>();
  for (const item of scored) {
    addedBySource.set(item.source, (addedBySource.get(item.source) || 0) + 1);
  }

  const finalReports: KeywordChannelSyncReport[] = channelReports.map((rep) => {
    const addedCount = addedBySource.get(rep.source) || 0;
    if (rep.status === 'success' && rep.collectedCount > 0) {
      return {
        ...rep,
        addedCount,
        message:
          addedCount > 0
            ? `${addedCount} temuan baru (${rep.collectedCount} ditarik)`
            : `${rep.collectedCount} ditarik (semua sudah tersimpan sebelumnya)`,
      };
    }
    return { ...rep, addedCount };
  });

  return {
    rawCollectedCount: collected.length,
    findings: scored,
    channelReports: finalReports,
  };
}

export async function executeKeywordScrape(
  keywordId: string,
  options?: { clearRaw?: boolean }
): Promise<{
  versionId: string;
  addedCount: number;
  channelReports: KeywordChannelSyncReport[];
}> {
  const kw = await prisma.keyword.findUnique({ where: { id: keywordId } });
  if (!kw) {
    throw new Error(`Keyword ${keywordId} not found`);
  }

  await prisma.keyword.update({
    where: { id: kw.id },
    data: { syncStatus: 'running' },
  });

  try {
    if (options?.clearRaw) {
      await prisma.finding.deleteMany({
        where: {
          keywordId: kw.id,
          status: FindingStatusEnum.raw,
        },
      });
    }

    const [settings, thresholdRow, accounts, existingFindings] =
      await Promise.all([
        prisma.workspaceSetting.findUnique({ where: { id: 'default' } }),
        prisma.thresholdConfig.findUnique({ where: { id: 'default' } }),
        prisma.monitoredAccount.findMany({ where: { active: true } }),
        prisma.finding.findMany({
          where: { versionId: kw.versionId },
          select: { id: true, code: true, author: true, quote: true },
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
    };

    const kwSources = Array.isArray(kw.sources)
      ? (kw.sources as SourcePlatform[])
      : [];

    const pipelineRes = await runScrapePipeline({
      query: kw.query,
      keywordId: kw.id,
      sources: kwSources,
      enabledSources:
        (settings?.enabledSources as Record<string, boolean>) || undefined,
      maxItemsPerScrape: settings?.maxItemsPerScrape ?? 50,
      requestDelayMs: settings?.requestDelayMs ?? 800,
      rotateUserAgent: settings?.rotateUserAgent ?? true,
      language: settings?.synthesisLanguage === 'en' ? 'en' : 'id',
      proxyEndpoint: settings?.proxyEndpoint || undefined,
      sessionCookies: (settings?.sessionCookies || {}) as SessionCookiesConfig,
      thresholdConfig,
      monitoredHandles: accounts.map((a) => a.handle),
      monitoredInstagramHandles: accounts
        .filter((a) => a.platform === 'Instagram')
        .map((a) => a.handle.trim().replace(/^@+/, ''))
        .filter(Boolean),
      existingFindings,
    });

    const rowsToInsert = pipelineRes.findings.map((item) => {
      const autoNoise =
        thresholdConfig.enabled !== false &&
        thresholdConfig.autoArchiveBelowThreshold &&
        !item.isMentionCollection;
      return {
        code: item.id,
        versionId: kw.versionId,
        keywordId: kw.id,
        keywordLabel: kw.query,
        quote: item.quote,
        author: item.author,
        source: item.source,
        referenceUrl: item.referenceUrl,
        score: item.score,
        status: autoNoise ? FindingStatusEnum.noise : FindingStatusEnum.raw,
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
      };
    });

    const insertResult =
      rowsToInsert.length > 0
        ? await prisma.finding.createMany({
            data: rowsToInsert,
            skipDuplicates: true,
          })
        : { count: 0 };

    const totalCountForKeyword = await prisma.finding.count({
      where: { keywordId: kw.id },
    });

    const hasSuccessChannel = pipelineRes.channelReports.some(
      (r) => r.status === 'success'
    );
    const hasErrorChannel = pipelineRes.channelReports.some(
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
        lastSyncReport:
          pipelineRes.channelReports as unknown as Prisma.InputJsonValue,
        lastSyncedAt: new Date(),
      },
    });

    return {
      versionId: kw.versionId,
      addedCount: insertResult.count,
      channelReports: pipelineRes.channelReports,
    };
  } catch (err) {
    const errMsg =
      err instanceof Error ? err.message : 'Kesalahan internal saat scraping';
    await prisma.keyword
      .update({
        where: { id: kw.id },
        data: {
          syncStatus: 'error',
          lastSyncReport: [
            {
              source: 'Play Store',
              status: 'error',
              collectedCount: 0,
              addedCount: 0,
              message: `Sinkronisasi gagal: ${errMsg}`,
              syncedAt: new Date().toISOString(),
            },
          ] as unknown as Prisma.InputJsonValue,
        },
      })
      .catch(() => undefined);
    throw err;
  }
}
