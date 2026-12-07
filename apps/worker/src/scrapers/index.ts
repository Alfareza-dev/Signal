import { FindingStatusEnum, Prisma } from '@prisma/client';
import {
  buildAuthorFrequencyMap,
  calculateFindingScore,
  deduplicateFindings,
  Finding,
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
  existingFindings?: { code: string; author: string; quote?: string }[];
}

export interface ScrapePipelineResult {
  rawCollectedCount: number;
  findings: ScoredScrapedFinding[];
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

  const activeAdapters = ADAPTERS.filter((a) => {
    if (kwSources.length > 0 && !kwSources.includes(a.platform)) {
      return false;
    }
    if (a.key === 'x') return enabledSources.twitter !== false;
    if (a.key === 'instagram') return enabledSources.instagram !== false;
    if (a.key === 'tiktok') return enabledSources.tiktok !== false;
    if (a.key === 'threads') return enabledSources.threads !== false;
    if (a.key === 'playstore') return enabledSources.playStore !== false;
    if (a.key === 'openalex') return enabledSources.openAlex !== false;
    return true;
  });

  const monitoredAppIds = handles
    .map((h) => h.trim().replace(/^@+/, ''))
    .filter((h) => /^[a-z][a-z0-9_]*(\.[a-z0-9_]+)+$/i.test(h));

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
    const items = await adapter.scrape({
      query: options.query,
      limit: perAdapterLimit,
      userAgent: pickUserAgent(rotateUa, i),
      language,
      proxyEndpoint: options.proxyEndpoint,
      sessionCookies: options.sessionCookies,
      monitoredAppIds,
    });
    collected.push(...items);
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

  return {
    rawCollectedCount: collected.length,
    findings: scored,
  };
}

export async function executeKeywordScrape(keywordId: string): Promise<{
  versionId: string;
  addedCount: number;
}> {
  const kw = await prisma.keyword.findUnique({ where: { id: keywordId } });
  if (!kw) {
    throw new Error(`Keyword ${keywordId} not found`);
  }

  const [settings, thresholdRow, accounts, existingFindings] = await Promise.all([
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

  await prisma.keyword.update({
    where: { id: kw.id },
    data: {
      totalScraped: { increment: insertResult.count },
      lastSyncedAt: new Date(),
    },
  });

  return { versionId: kw.versionId, addedCount: insertResult.count };
}
