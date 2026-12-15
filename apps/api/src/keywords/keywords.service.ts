import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { FindingStatusEnum, Prisma } from '@prisma/client';
import {
  buildAuthorFrequencyMap,
  buildKeywordDisplayQuery,
  calculateFindingScore,
  classifyFindingHeuristic,
  deduplicateFindings,
  extractCoreQueryTerms,
  Finding,
  formatScrapeBreakdown,
  getAllowedSourcesForScope,
  isWithinDateRange,
  KeywordChannelSyncReport,
  KeywordSyncStatus,
  matchesCoreQueryTerms,
  matchesExcludeKeywords,
  normalizeKeywordScopeConfig,
  parseOpenAlexSearchQueries,
  RetryKeywordSourceResponseDto,
  ScrapeLogEntryDto,
  ScrapeLogStatus,
  SourcePlatform,
  ThresholdConfig,
  validateKeywordQuery,
} from '@signal/shared';
import { EventsService } from '../events/events.service';
import { OwnershipService } from '../prisma/ownership.service';
import { PrismaService } from '../prisma/prisma.service';
import { decryptSecret } from '../common/secret-crypto';
import {
  clampTargetPerChannel,
  clampTimeoutSeconds,
  recoverStaleRunningKeywords,
} from '../common/keyword-recovery';
import { WorkerBridgeService } from '../queues/worker-bridge.service';
import { CreateKeywordDto, UpdateKeywordDto } from './keywords.dto';

@Injectable()
export class KeywordsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly workerBridge: WorkerBridgeService,
    private readonly ownership: OwnershipService,
    private readonly events: EventsService
  ) {}

  private serializeKeyword(k: {
    id: string;
    versionId: string;
    query: string;
    operator: string | null;
    sources: Prisma.JsonValue;
    schedule: Prisma.JsonValue | null;
    scopeConfig?: Prisma.JsonValue | null;
    targetPerChannel: number;
    timeoutSeconds: number;
    totalScraped: number;
    syncStatus: string;
    syncStartedAt: Date | null;
    lastSyncReport: Prisma.JsonValue;
    lastSyncedAt: Date | null;
    createdAt: Date;
  }) {
    const scope = normalizeKeywordScopeConfig(k.scopeConfig);
    return {
      id: k.id,
      versionId: k.versionId,
      query: k.query,
      operator: (k.operator as 'AND' | 'OR') || 'OR',
      sources: Array.isArray(k.sources) ? (k.sources as string[]) : [],
      schedule: (k.schedule as Record<string, unknown> | null) || undefined,
      scopeType: scope.scopeType,
      targetAccounts: scope.targetAccounts,
      postUrls: scope.postUrls,
      maxRating: scope.maxRating ?? null,
      dateRangeDays: scope.dateRangeDays ?? null,
      excludeKeywords: scope.excludeKeywords,
      keywordFilter: scope.keywordFilter,
      targetPerChannel: clampTargetPerChannel(k.targetPerChannel),
      timeoutSeconds: clampTimeoutSeconds(k.timeoutSeconds),
      totalScraped: k.totalScraped ?? 0,
      syncStatus: k.syncStatus || 'idle',
      syncStartedAt: k.syncStartedAt ? k.syncStartedAt.toISOString() : null,
      lastSyncReport: Array.isArray(k.lastSyncReport)
        ? (k.lastSyncReport as unknown as KeywordChannelSyncReport[])
        : [],
      lastSyncedAt: k.lastSyncedAt ? k.lastSyncedAt.toISOString() : null,
      createdAt: k.createdAt.toISOString().slice(0, 10),
    };
  }

  async findByProject(projectId: string, userId: string) {
    await this.ownership.assertProjectOwner(projectId, userId);
    const project = await this.prisma.project.findUnique({
      where: { id: projectId },
      include: {
        versions: {
          orderBy: { createdAt: 'asc' },
          include: {
            keywords: { orderBy: { createdAt: 'asc' } },
          },
        },
      },
    });
    if (!project) {
      throw new NotFoundException(`Project ${projectId} tidak ditemukan.`);
    }

    const allKeywords = project.versions.flatMap((v) => v.keywords);
    const recovered = await recoverStaleRunningKeywords(this.prisma, allKeywords);
    return recovered.map((k) => this.serializeKeyword(k));
  }

  async findOne(id: string, userId: string) {
    await this.ownership.assertKeywordOwner(id, userId);
    const kw = await this.prisma.keyword.findUnique({ where: { id } });
    if (!kw) {
      throw new NotFoundException(`Keyword ${id} tidak ditemukan.`);
    }
    const [recovered] = await recoverStaleRunningKeywords(this.prisma, [kw]);
    return this.serializeKeyword(recovered);
  }

  async getLogs(
    keywordId: string,
    userId: string,
    limit = 40
  ): Promise<ScrapeLogEntryDto[]> {
    await this.ownership.assertKeywordOwner(keywordId, userId);
    const kw = await this.prisma.keyword.findUnique({
      where: { id: keywordId },
      select: { id: true },
    });
    if (!kw) {
      throw new NotFoundException(`Keyword ${keywordId} tidak ditemukan.`);
    }

    const rows = await this.prisma.scrapeLog.findMany({
      where: { keywordId },
      orderBy: { startedAt: 'desc' },
      take: Math.min(100, Math.max(1, limit)),
    });

    return rows.map((row) => ({
      id: row.id,
      keywordId: row.keywordId,
      batchId: row.batchId,
      platform: row.platform,
      accountId: row.accountId ?? null,
      accountLabel: row.accountLabel ?? null,
      status: row.status as ScrapeLogStatus,
      collectedCount: row.collectedCount,
      addedCount: row.addedCount,
      message: row.message,
      errorMessage: row.errorMessage ?? null,
      startedAt: row.startedAt.toISOString(),
      finishedAt: row.finishedAt ? row.finishedAt.toISOString() : null,
    }));
  }

  async retrySource(
    keywordId: string,
    userId: string,
    source: SourcePlatform,
    clearRaw = false
  ): Promise<RetryKeywordSourceResponseDto> {
    const res = await this.syncKeyword(keywordId, userId, clearRaw, [source]);
    return {
      keywordId: res.keywordId,
      source,
      queued: Boolean(res.queued),
      alreadyRunning: 'alreadyRunning' in res ? Boolean(res.alreadyRunning) : false,
      workerOffline: 'workerOffline' in res ? Boolean(res.workerOffline) : false,
      warning: 'warning' in res ? res.warning : undefined,
      syncStatus: res.syncStatus,
      lastSyncReport: 'lastSyncReport' in res ? res.lastSyncReport : undefined,
      addedCount: 'addedCount' in res ? res.addedCount : undefined,
    };
  }

  async create(versionId: string, userId: string, dto: CreateKeywordDto) {
    const owned = await this.ownership.assertVersionOwner(versionId, userId);

    const normalizedScope = normalizeKeywordScopeConfig({
      scopeType: dto.scopeType,
      targetAccounts: dto.targetAccounts,
      postUrls: dto.postUrls,
      maxRating: dto.maxRating,
      dateRangeDays: dto.dateRangeDays,
      excludeKeywords: dto.excludeKeywords,
      keywordFilter: dto.keywordFilter,
    });

    const rawFilterInput =
      dto.keywordFilter !== undefined ? dto.keywordFilter : dto.query || '';

    let resolvedQuery = '';
    if (normalizedScope.scopeType === 'global') {
      const validation = validateKeywordQuery(rawFilterInput);
      if (!validation.isValid) {
        throw new BadRequestException(
          validation.errorMessage ||
            'Kata kunci minimal 3 karakter agar hasil riset tetap relevan.'
        );
      }
      resolvedQuery = validation.cleanedQuery || rawFilterInput.trim();
      normalizedScope.keywordFilter = resolvedQuery;
    } else {
      const hasTargets =
        (normalizedScope.targetAccounts?.length || 0) > 0 ||
        (normalizedScope.postUrls?.length || 0) > 0;
      if (!hasTargets) {
        throw new BadRequestException(
          normalizedScope.scopeType === 'post_urls'
            ? 'Masukkan minimal 1 URL postingan spesifik.'
            : 'Pilih atau masukkan minimal 1 akun/aplikasi target.'
        );
      }
      const { displayQuery, keywordFilter } = buildKeywordDisplayQuery(
        rawFilterInput,
        normalizedScope
      );
      resolvedQuery = displayQuery;
      normalizedScope.keywordFilter = keywordFilter;
    }

    const allowedSources = getAllowedSourcesForScope(normalizedScope.scopeType);
    const allowedSet = new Set<string>(allowedSources);
    const requestedSources =
      Array.isArray(dto.sources) && dto.sources.length > 0
        ? dto.sources
        : allowedSources;
    const filteredSources = requestedSources.filter((src) =>
      allowedSet.has(src)
    );
    const resolvedSources =
      filteredSources.length > 0 ? filteredSources : requestedSources;

    const created = await this.prisma.keyword.create({
      data: {
        versionId,
        query: resolvedQuery,
        operator: dto.operator || 'OR',
        sources: resolvedSources as Prisma.InputJsonValue,
        schedule: dto.schedule
          ? (dto.schedule as Prisma.InputJsonValue)
          : undefined,
        scopeConfig: normalizedScope as unknown as Prisma.InputJsonValue,
        targetPerChannel: clampTargetPerChannel(dto.targetPerChannel),
        timeoutSeconds: clampTimeoutSeconds(dto.timeoutSeconds),
      },
    });
    await this.events.emitWorkspaceEvent({
      type: 'keyword-updated',
      ownerId: userId,
      projectId: owned.projectId,
      versionId,
      keywordId: created.id,
    });
    return this.serializeKeyword(created);
  }

  async update(id: string, userId: string, dto: UpdateKeywordDto) {
    const owned = await this.ownership.assertKeywordOwner(id, userId);
    const existing = await this.prisma.keyword.findUnique({ where: { id } });
    const prevScope = normalizeKeywordScopeConfig(existing?.scopeConfig);

    const hasScopeChanges =
      dto.scopeType !== undefined ||
      dto.targetAccounts !== undefined ||
      dto.postUrls !== undefined ||
      dto.maxRating !== undefined ||
      dto.dateRangeDays !== undefined ||
      dto.excludeKeywords !== undefined ||
      dto.keywordFilter !== undefined;

    const mergedScope = hasScopeChanges
      ? normalizeKeywordScopeConfig({
          scopeType: dto.scopeType ?? prevScope.scopeType,
          targetAccounts:
            dto.targetAccounts !== undefined
              ? dto.targetAccounts
              : prevScope.targetAccounts,
          postUrls:
            dto.postUrls !== undefined ? dto.postUrls : prevScope.postUrls,
          maxRating:
            dto.maxRating !== undefined ? dto.maxRating : prevScope.maxRating,
          dateRangeDays:
            dto.dateRangeDays !== undefined
              ? dto.dateRangeDays
              : prevScope.dateRangeDays,
          excludeKeywords:
            dto.excludeKeywords !== undefined
              ? dto.excludeKeywords
              : prevScope.excludeKeywords,
          keywordFilter:
            dto.keywordFilter !== undefined
              ? dto.keywordFilter
              : dto.query !== undefined
              ? dto.query
              : prevScope.keywordFilter,
        })
      : prevScope;

    let nextQuery: string | undefined;
    if (dto.query !== undefined || hasScopeChanges) {
      const candidateInput =
        dto.keywordFilter !== undefined
          ? dto.keywordFilter
          : dto.query !== undefined
          ? dto.query
          : mergedScope.keywordFilter ?? '';
      if (mergedScope.scopeType === 'global') {
        const validation = validateKeywordQuery(
          candidateInput || existing?.query || ''
        );
        if (!validation.isValid) {
          throw new BadRequestException(
            validation.errorMessage ||
              'Kata kunci minimal 3 karakter agar hasil riset tetap relevan.'
          );
        }
        nextQuery = validation.cleanedQuery || candidateInput.trim();
        mergedScope.keywordFilter = nextQuery;
      } else {
        const { displayQuery, keywordFilter } = buildKeywordDisplayQuery(
          candidateInput,
          mergedScope
        );
        nextQuery = displayQuery || existing?.query;
        mergedScope.keywordFilter = keywordFilter;
      }
    }

    const updated = await this.prisma.keyword.update({
      where: { id },
      data: {
        query: nextQuery,
        operator: dto.operator,
        sources: dto.sources as Prisma.InputJsonValue | undefined,
        schedule:
          dto.schedule === undefined
            ? undefined
            : (dto.schedule as Prisma.InputJsonValue),
        scopeConfig:
          hasScopeChanges || dto.query !== undefined
            ? (mergedScope as unknown as Prisma.InputJsonValue)
            : undefined,
        targetPerChannel:
          dto.targetPerChannel !== undefined
            ? clampTargetPerChannel(dto.targetPerChannel)
            : undefined,
        timeoutSeconds:
          dto.timeoutSeconds !== undefined
            ? clampTimeoutSeconds(dto.timeoutSeconds)
            : undefined,
      },
    });
    await this.events.emitWorkspaceEvent({
      type: 'keyword-updated',
      ownerId: userId,
      projectId: owned.projectId,
      versionId: owned.versionId,
      keywordId: id,
    });
    return this.serializeKeyword(updated);
  }

  async remove(id: string, userId: string) {
    const owned = await this.ownership.assertKeywordOwner(id, userId);
    const existing = await this.prisma.keyword.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundException(`Keyword ${id} tidak ditemukan.`);
    }

    const removedFindings = await this.prisma.finding.findMany({
      where: { keywordId: id },
      select: { code: true, isIncludedInAnalysis: true },
    });
    const removedActiveCodes = new Set(
      removedFindings.filter((f) => f.isIncludedInAnalysis).map((f) => f.code)
    );

    await this.prisma.finding.deleteMany({ where: { keywordId: id } });
    await this.prisma.keyword.delete({ where: { id } });

    if (removedActiveCodes.size > 0) {
      const [clusters, points] = await Promise.all([
        this.prisma.cluster.findMany({ where: { versionId: existing.versionId } }),
        this.prisma.extractedPoint.findMany({ where: { versionId: existing.versionId } }),
      ]);
      for (const c of clusters) {
        const currentIds = Array.isArray(c.findingIds) ? (c.findingIds as string[]) : [];
        const nextIds = currentIds.filter((code) => !removedActiveCodes.has(code));
        if (nextIds.length !== currentIds.length) {
          if (nextIds.length === 0 && !c.isManual) {
            await this.prisma.cluster.delete({ where: { id: c.id } }).catch(() => undefined);
          } else {
            await this.prisma.cluster
              .update({
                where: { id: c.id },
                data: {
                  findingIds: nextIds as Prisma.InputJsonValue,
                  frequency: nextIds.length,
                },
              })
              .catch(() => undefined);
          }
        }
      }
      for (const pt of points) {
        const currentEv = Array.isArray(pt.evidenceIds) ? (pt.evidenceIds as string[]) : [];
        const nextEv = currentEv.filter((code) => !removedActiveCodes.has(code));
        if (nextEv.length !== currentEv.length) {
          await this.prisma.extractedPoint
            .update({
              where: { id: pt.id },
              data: { evidenceIds: nextEv as Prisma.InputJsonValue },
            })
            .catch(() => undefined);
        }
      }
      await this.prisma.researchVersion
        .update({
          where: { id: existing.versionId },
          data: { isAiStale: true },
        })
        .catch(() => undefined);
      await this.workerBridge
        .enqueueDebouncedClustering(existing.versionId, 2000)
        .catch(() => undefined);
    }

    await this.events.emitWorkspaceEvent({
      type: 'keyword-updated',
      ownerId: userId,
      projectId: owned.projectId,
      versionId: owned.versionId,
      keywordId: id,
    });

    return { deleted: true, id };
  }

  private async getScoringContext(userId: string) {
    const [settingsRow, thresholdRow, accounts] = await Promise.all([
      this.prisma.workspaceSetting.findUnique({ where: { userId } }),
      this.prisma.thresholdConfig.findUnique({ where: { userId } }),
      this.prisma.monitoredAccount.findMany({ where: { userId, active: true } }),
    ]);

    const maxItems = settingsRow?.maxItemsPerScrape ?? 50;
    const enabledSources = (settingsRow?.enabledSources as Record<
      string,
      boolean
    >) || {
      twitter: true,
      instagram: true,
      tiktok: true,
      threads: true,
      facebook: true,
      playStore: true,
      openAlex: true,
    };
    const rawSessionCookies = (settingsRow?.sessionCookies || {}) as Record<
      string,
      string | undefined
    >;
    const sessionCookies: Record<string, string | undefined> = {};
    for (const [k, v] of Object.entries(rawSessionCookies)) {
      sessionCookies[k] = v ? decryptSecret(v) : '';
    }
    const activeAccounts = await this.prisma.socialScraperAccount
      .findMany({
        where: { userId, active: true, status: 'active', NOT: { sessionEnc: '' } },
        orderBy: [{ lastUsedAt: 'asc' }, { createdAt: 'asc' }],
      })
      .catch(() => []);
    for (const acc of activeAccounts) {
      if (!sessionCookies[acc.platform]) {
        sessionCookies[acc.platform] = decryptSecret(acc.sessionEnc);
      }
    }

    const thresholdConfig: ThresholdConfig = {
      enabled: thresholdRow?.enabled ?? true,
      autoArchiveBelowThreshold:
        thresholdRow?.autoArchiveBelowThreshold ?? false,
      scoreThreshold: thresholdRow?.scoreThreshold ?? 10,
      parameters:
        (thresholdRow?.parameters as unknown as ThresholdConfig['parameters']) ||
        [],
    };

    const handles = accounts.map((a) => a.handle);
    return {
      maxItems,
      enabledSources,
      sessionCookies,
      thresholdConfig,
      handles,
    };
  }

  async syncKeyword(
    keywordId: string,
    userId: string,
    clearRaw = false,
    onlySources?: SourcePlatform[]
  ) {
    const owned = await this.ownership.assertKeywordOwner(keywordId, userId);
    const kw = await this.prisma.keyword.findUnique({
      where: { id: keywordId },
    });
    if (!kw) {
      throw new NotFoundException(`Keyword ${keywordId} tidak ditemukan.`);
    }

    // Anti double-sync check against active BullMQ job
    const activeJobId = await this.workerBridge.hasActiveKeywordJob(
      kw.id,
      kw.versionId
    );
    if (
      activeJobId &&
      (kw.syncStatus === 'running' || kw.syncStatus === 'queued')
    ) {
      return {
        keywordId: kw.id,
        queued: true,
        alreadyRunning: true,
        jobId: activeJobId,
        syncStatus: kw.syncStatus as 'running' | 'queued',
      };
    }

    await this.workerBridge.clearCancelKeywordFlag(kw.id);

    const batchId = randomUUID();
    const enqueueRes = await this.workerBridge.enqueueScrapeKeyword(
      kw.id,
      3,
      clearRaw,
      onlySources,
      batchId
    );
    if (enqueueRes.queued) {
      if (!enqueueRes.alreadyRunning) {
        await this.prisma.keyword.update({
          where: { id: kw.id },
          data: { syncStatus: 'queued', syncStartedAt: new Date() },
        });
        await this.events.emitWorkspaceEvent({
          type: 'keyword-updated',
          ownerId: userId,
          projectId: owned.projectId,
          versionId: kw.versionId,
          keywordId: kw.id,
        });
      }
      return {
        keywordId: kw.id,
        queued: true,
        alreadyRunning: Boolean(enqueueRes.alreadyRunning),
        jobId: enqueueRes.jobId,
        syncStatus: (enqueueRes.alreadyRunning && kw.syncStatus === 'running'
          ? 'running'
          : 'queued') as 'running' | 'queued',
      };
    }

    // Offline fallback: run OpenAlex directly and report explicit status per channel
    const {
      enabledSources,
      sessionCookies,
      thresholdConfig,
      handles,
    } = await this.getScoringContext(userId);
    const perChannelTarget = clampTargetPerChannel(kw.targetPerChannel);
    const timeoutMs = clampTimeoutSeconds(kw.timeoutSeconds) * 1000;

    if (clearRaw) {
      await this.prisma.finding.deleteMany({
        where: {
          keywordId: kw.id,
          status: FindingStatusEnum.raw,
          ...(onlySources && onlySources.length > 0
            ? { source: { in: onlySources } }
            : {}),
        },
      });
    }

    const kwSources = (
      onlySources && onlySources.length > 0
        ? onlySources
        : Array.isArray(kw.sources) && kw.sources.length > 0
        ? kw.sources
        : ['Play Store', 'Jurnal (OpenAlex)']
    ) as SourcePlatform[];

    const existingFindings = await this.prisma.finding.findMany({
      where: { versionId: kw.versionId },
      select: {
        id: true,
        code: true,
        source: true,
        author: true,
        quote: true,
        referenceUrl: true,
      },
    });

    let maxNum = 100;
    for (const f of existingFindings) {
      const m = f.code.match(/FND-(\d+)/);
      if (m) maxNum = Math.max(maxNum, parseInt(m[1], 10));
    }

    const nowIso = new Date().toISOString();
    const channelReports: KeywordChannelSyncReport[] = [];
    const realCandidates: Finding[] = [];

    const scope = normalizeKeywordScopeConfig(kw.scopeConfig);
    const activeSearchQuery =
      scope.scopeType === 'global'
        ? kw.query
        : (scope.keywordFilter || '').trim();

    if (kwSources.includes('Jurnal (OpenAlex)')) {
      if (enabledSources.openAlex === false) {
        channelReports.push({
          source: 'Jurnal (OpenAlex)',
          status: 'skipped_unauthenticated',
          collectedCount: 0,
          addedCount: 0,
          message: 'Dilewati karena sumber data dinonaktifkan di Pengaturan',
          syncedAt: nowIso,
        });
      } else if (!activeSearchQuery) {
        channelReports.push({
          source: 'Jurnal (OpenAlex)',
          status: 'success',
          collectedCount: 0,
          addedCount: 0,
          message:
            'Mode akun/tautan tanpa kata kunci dilewati untuk Jurnal (OpenAlex).',
          syncedAt: nowIso,
        });
      } else {
        const terms = parseOpenAlexSearchQueries(activeSearchQuery, 3);
        const searchTerms = terms.length > 0 ? terms : [activeSearchQuery];
        const coreTerms = extractCoreQueryTerms(activeSearchQuery);
        const perPage = Math.min(
          50,
          Math.max(
            1,
            Math.ceil(perChannelTarget / Math.max(1, searchTerms.length))
          )
        );
        const seenUrls = new Set<string>();
        let openAlexErr = '';
        let openAlexFilteredOut = 0;

        for (const term of searchTerms) {
          if (realCandidates.length >= perChannelTarget) break;
          const abortCtrl = new AbortController();
          const timer = setTimeout(() => abortCtrl.abort(), timeoutMs);
          try {
            const fromDateFilter =
              scope.dateRangeDays && scope.dateRangeDays > 0
                ? `&filter=from_publication_date:${new Date(
                    Date.now() - scope.dateRangeDays * 86_400_000
                  )
                    .toISOString()
                    .slice(0, 10)}`
                : '';
            const url = `https://api.openalex.org/works?search=${encodeURIComponent(
              term
            )}${fromDateFilter}&per-page=${perPage}`;
            const res = await fetch(url, {
              signal: abortCtrl.signal,
              headers: {
                'User-Agent': 'SignalUXR/2.1 (mailto:research@signal.app)',
                Accept: 'application/json',
              },
            });
            if (!res.ok) {
              openAlexErr = `HTTP ${res.status}`;
              continue;
            }
            const json = (await res.json()) as {
              results?: {
                id?: string;
                title?: string;
                publication_year?: number;
                publication_date?: string;
                cited_by_count?: number;
                authorships?: { author?: { display_name?: string } }[];
              }[];
            };
            for (const w of json.results || []) {
              if (realCandidates.length >= perChannelTarget) break;
              if (!w.title?.trim()) continue;
              const refUrl = w.id || url;
              if (seenUrls.has(refUrl)) continue;
              seenUrls.add(refUrl);
              const quoteText = `Studi (${w.publication_year || new Date().getFullYear()}): "${w.title}"`;
              if (
                !matchesCoreQueryTerms(quoteText, coreTerms) ||
                matchesExcludeKeywords(quoteText, scope.excludeKeywords) ||
                !isWithinDateRange(
                  w.publication_date ||
                    (w.publication_year ? `${w.publication_year}-12-31` : undefined),
                  scope.dateRangeDays
                )
              ) {
                openAlexFilteredOut += 1;
                continue;
              }
              const authorName =
                w.authorships?.[0]?.author?.display_name ||
                'OpenAlex Researcher';
              const year = w.publication_year || new Date().getFullYear();
              const cites = w.cited_by_count ?? 0;
              realCandidates.push({
                id: `FND-${maxNum + realCandidates.length + 1}`,
                keywordId: kw.id,
                keywordLabel: kw.query,
                quote: quoteText,
                author: `${authorName} (${year})`,
                source: 'Jurnal (OpenAlex)',
                referenceUrl: refUrl,
                createdAt: nowIso.slice(0, 10),
                status: 'Raw / Perlu Triage',
                labels: [],
                likes: cites,
                shares: 0,
                comments: 0,
                interactions: cites,
              });
            }
          } catch (err) {
            if (abortCtrl.signal.aborted) {
              openAlexErr = `Batas waktu ${Math.round(timeoutMs / 1000)} detik tercapai`;
            } else {
              openAlexErr =
                err instanceof Error ? err.message : 'Kesalahan jaringan';
            }
          } finally {
            clearTimeout(timer);
          }
        }

        const oaFetchedCount = realCandidates.length + openAlexFilteredOut;
        const oaBreakdown = formatScrapeBreakdown({
          fetchedCount: oaFetchedCount,
          passedFilterCount: realCandidates.length,
          filteredOutCount: openAlexFilteredOut,
        });

        channelReports.push({
          source: 'Jurnal (OpenAlex)',
          status:
            realCandidates.length === 0 && openAlexErr ? 'error' : 'success',
          collectedCount: realCandidates.length,
          fetchedCount: oaFetchedCount,
          passedFilterCount: realCandidates.length,
          filteredOutCount: openAlexFilteredOut,
          addedCount: 0,
          message:
            realCandidates.length > 0
              ? `${realCandidates.length} studi jurnal ditemukan.${oaBreakdown ? ` ${oaBreakdown}.` : ''}`
              : openAlexErr
              ? `Gagal menghubungi OpenAlex (${openAlexErr})`
              : oaFetchedCount > 0
              ? `0 kutipan lolos filter.${oaBreakdown ? ` ${oaBreakdown}.` : ''}`
              : 'Ditarik 0 mentah — belum ditemukan studi jurnal baru yang cocok.',
          syncedAt: nowIso,
        });
      }
    }

    for (const src of kwSources) {
      if (src === 'Jurnal (OpenAlex)') continue;
      if (src === 'Play Store') {
        channelReports.push({
          source: 'Play Store',
          status: 'error',
          collectedCount: 0,
          addedCount: 0,
          message:
            'Layanan pengumpul data otomatis belum aktif. Aktifkan layanan latar untuk memindai ulasan Play Store.',
          syncedAt: nowIso,
        });
        continue;
      }

      const cookieKeyMap: Record<string, string> = {
        'X / Twitter': 'twitter',
        Instagram: 'instagram',
        TikTok: 'tiktok',
        Threads: 'threads',
        Facebook: 'facebook',
      };
      const ckKey = cookieKeyMap[src];
      const hasCookie = ckKey ? Boolean(sessionCookies[ckKey]?.trim()) : false;
      channelReports.push({
        source: src,
        status: hasCookie ? 'error' : 'skipped_unauthenticated',
        collectedCount: 0,
        addedCount: 0,
        message: hasCookie
          ? 'Layanan pengumpul data otomatis belum aktif. Aktifkan layanan latar untuk memindai platform ini.'
          : 'Akun belum terhubung di Pengaturan > Sumber Data.',
        syncedAt: nowIso,
      });
    }

    const existingAsShared: Finding[] = existingFindings.map((e) => ({
      id: e.code,
      versionId: kw.versionId,
      keywordId: kw.id,
      keywordLabel: kw.query,
      quote: e.quote,
      author: e.author,
      source: (e.source as SourcePlatform) || 'CSV / Manual',
      referenceUrl: e.referenceUrl || '',
      createdAt: '',
      status: 'Raw / Perlu Triage',
      labels: [],
    }));

    const existingCodeSet = new Set(existingFindings.map((e) => e.code));
    const dedupedAll = deduplicateFindings([
      ...existingAsShared,
      ...realCandidates.map((c) => ({ ...c, versionId: kw.versionId })),
    ]);
    const newUnique = dedupedAll.filter(
      (f) => !existingCodeSet.has(f.id) && f.quote.trim().length > 0
    );

    const authorFreqMap = buildAuthorFrequencyMap([
      ...existingFindings,
      ...newUnique,
    ]);

    const rowsToInsert = newUnique.map((item) => {
      const evalScore = calculateFindingScore(
        item,
        thresholdConfig,
        handles,
        authorFreqMap
      );
      const autoNoise =
        thresholdConfig.enabled !== false &&
        thresholdConfig.autoArchiveBelowThreshold &&
        !evalScore.isMentionCollection;
      return {
        code: item.id,
        versionId: kw.versionId,
        keywordId: kw.id,
        keywordLabel: kw.query,
        quote: item.quote,
        author: item.author,
        source: item.source,
        referenceUrl: item.referenceUrl,
        score: evalScore.totalScore,
        status: autoNoise ? FindingStatusEnum.noise : FindingStatusEnum.raw,
        labels: [] as Prisma.InputJsonValue,
        isMentionCollection: evalScore.isMentionCollection,
        interactions: item.interactions ?? 0,
        likes: item.likes ?? 0,
        shares: item.shares ?? 0,
        comments: item.comments ?? 0,
        isVerified: Boolean(item.isVerified),
        hasMedia: Boolean(item.hasMedia),
        isDirectTag: Boolean(item.isDirectTag),
        mentionedAccount: item.mentionedAccount,
        ...(() => {
          const h = classifyFindingHeuristic({
            quote: item.quote,
            author: item.author,
            source: item.source,
          });
          const sEnum =
            h.suggestedStatus === 'Pain Point'
              ? FindingStatusEnum.pain
              : h.suggestedStatus === 'Workaround'
              ? FindingStatusEnum.workaround
              : h.suggestedStatus === 'Positif / Delighter'
              ? FindingStatusEnum.positive
              : h.suggestedStatus === 'Noise / Archived'
              ? FindingStatusEnum.noise
              : FindingStatusEnum.raw;
          return {
            suggestedStatus: sEnum,
            suggestionConfidence: h.confidence,
            suggestionReason: h.reason,
          };
        })(),
      };
    });

    const insertResult =
      rowsToInsert.length > 0
        ? await this.prisma.finding.createMany({
            data: rowsToInsert,
            skipDuplicates: true,
          })
        : { count: 0 };

    const storedOpenAlexCount =
      insertResult.count === 0 &&
      channelReports.some(
        (r) => r.source === 'Jurnal (OpenAlex)' && r.collectedCount > 0
      )
        ? await this.prisma.finding
            .count({
              where: {
                versionId: kw.versionId,
                keywordId: kw.id,
                source: 'Jurnal (OpenAlex)',
              },
            })
            .catch(() => 0)
        : insertResult.count;

    const finalReports = channelReports.map((rep) => {
      if (rep.source === 'Jurnal (OpenAlex)' && rep.status === 'success') {
        const oaBreakdown = formatScrapeBreakdown({
          fetchedCount: rep.fetchedCount,
          passedFilterCount: rep.passedFilterCount,
          filteredOutCount: rep.filteredOutCount,
        });
        const suffix = oaBreakdown ? ` ${oaBreakdown}.` : '';
        return {
          ...rep,
          addedCount: insertResult.count,
          message:
            insertResult.count > 0
              ? `${insertResult.count} kutipan baru tersimpan.${suffix}`
              : rep.collectedCount > 0
              ? storedOpenAlexCount > 0
                ? `0 kutipan baru (${storedOpenAlexCount} sudah tersimpan sebelumnya).${suffix}`
                : `0 kutipan baru (duplikat/tidak valid).${suffix}`
              : rep.message,
        };
      }
      return rep;
    });

    const finishedAt = new Date();
    for (const rep of finalReports) {
      const isFail =
        rep.status === 'error' ||
        rep.status === 'session_expired' ||
        rep.status === 'rate_limited';
      await this.prisma.scrapeLog
        .create({
          data: {
            keywordId: kw.id,
            batchId,
            platform: rep.source,
            status: rep.status,
            collectedCount: rep.collectedCount,
            addedCount: rep.addedCount ?? 0,
            message: rep.message,
            errorMessage: isFail ? rep.message : null,
            startedAt: finishedAt,
            finishedAt,
          },
        })
        .catch(() => undefined);
    }

    const existingReports = Array.isArray(kw.lastSyncReport)
      ? (kw.lastSyncReport as unknown as KeywordChannelSyncReport[])
      : [];
    const mergedReports =
      onlySources && onlySources.length > 0
        ? [
            ...existingReports.filter(
              (r) =>
                r.source !== 'system' &&
                !onlySources.includes(r.source as SourcePlatform)
            ),
            ...finalReports,
          ]
        : finalReports;

    const totalCountForKeyword = await this.prisma.finding.count({
      where: { keywordId: kw.id },
    });

    const hasSuccess = mergedReports.some((r) => r.status === 'success');
    const hasErrorChannel = mergedReports.some(
      (r) =>
        r.status === 'error' ||
        r.status === 'session_expired' ||
        r.status === 'rate_limited'
    );
    const nextSyncStatus: KeywordSyncStatus =
      !hasSuccess && hasErrorChannel && insertResult.count === 0
        ? 'error'
        : 'idle';

    await this.prisma.keyword.update({
      where: { id: kw.id },
      data: {
        totalScraped: totalCountForKeyword,
        syncStatus: nextSyncStatus,
        syncStartedAt: null,
        lastSyncReport: mergedReports as unknown as Prisma.InputJsonValue,
        lastSyncedAt: finishedAt,
      },
    });

    await this.events.emitWorkspaceEvent({
      type: 'keyword-updated',
      ownerId: userId,
      projectId: owned.projectId,
      versionId: kw.versionId,
      keywordId: kw.id,
    });

    return {
      keywordId: kw.id,
      queued: false,
      workerOffline: true,
      warning: enqueueRes.warning,
      syncStatus: nextSyncStatus,
      lastSyncReport: mergedReports,
      addedCount: insertResult.count,
      findings: rowsToInsert,
    };
  }

  async stopKeyword(keywordId: string, userId: string) {
    const owned = await this.ownership.assertKeywordOwner(keywordId, userId);
    const kw = await this.prisma.keyword.findUnique({
      where: { id: keywordId },
    });
    if (!kw) {
      throw new NotFoundException(`Keyword ${keywordId} tidak ditemukan.`);
    }

    await this.workerBridge.setCancelKeywordFlag(keywordId, 600);
    await this.workerBridge.cancelQueuedKeywordJobs(keywordId);

    const existingReports = Array.isArray(kw.lastSyncReport)
      ? (kw.lastSyncReport as unknown as KeywordChannelSyncReport[])
      : [];
    const cancelReport: KeywordChannelSyncReport = {
      source: 'system',
      channel: 'system',
      status: 'cancelled',
      collectedCount: 0,
      fetchedCount: 0,
      addedCount: 0,
      message: 'Penarikan data dihentikan oleh pengguna',
      syncedAt: new Date().toISOString(),
    };
    const nextReports = [...existingReports, cancelReport];

    await this.prisma.scrapeLog
      .updateMany({
        where: { keywordId, status: 'running' },
        data: {
          status: 'cancelled',
          message: 'Penarikan data dihentikan oleh pengguna.',
          finishedAt: new Date(),
        },
      })
      .catch(() => undefined);

    await this.prisma.keyword.update({
      where: { id: keywordId },
      data: {
        syncStatus: 'idle',
        syncStartedAt: null,
        lastSyncReport: nextReports as unknown as Prisma.InputJsonValue,
      },
    });

    await this.events.emitWorkspaceEvent({
      type: 'keyword-updated',
      ownerId: userId,
      projectId: owned.projectId,
      versionId: kw.versionId,
      keywordId,
    });

    return {
      keywordId,
      stopped: true,
      syncStatus: 'idle' as const,
      lastSyncReport: nextReports,
      message: 'Penarikan data dihentikan',
    };
  }

  async stopAllForProject(projectId: string, userId: string) {
    await this.ownership.assertProjectOwner(projectId, userId);
    const project = await this.prisma.project.findUnique({
      where: { id: projectId },
      include: {
        versions: {
          include: { keywords: true },
        },
      },
    });
    if (!project) {
      throw new NotFoundException(`Project ${projectId} tidak ditemukan.`);
    }

    const stoppedKeywordIds: string[] = [];
    for (const ver of project.versions) {
      await this.workerBridge.cancelQueuedVersionJobs(ver.id);
      for (const kw of ver.keywords) {
        await this.workerBridge.setCancelKeywordFlag(kw.id, 600);
        await this.workerBridge.cancelQueuedKeywordJobs(kw.id);
        if (kw.syncStatus === 'running' || kw.syncStatus === 'queued') {
          const existingReports = Array.isArray(kw.lastSyncReport)
            ? (kw.lastSyncReport as unknown as KeywordChannelSyncReport[])
            : [];
          const cancelReport: KeywordChannelSyncReport = {
            source: 'system',
            channel: 'system',
            status: 'cancelled',
            collectedCount: 0,
            fetchedCount: 0,
            addedCount: 0,
            message: 'Penarikan data dihentikan oleh pengguna',
            syncedAt: new Date().toISOString(),
          };
          await this.prisma.scrapeLog
            .updateMany({
              where: { keywordId: kw.id, status: 'running' },
              data: {
                status: 'cancelled',
                message: 'Penarikan data dihentikan oleh pengguna.',
                finishedAt: new Date(),
              },
            })
            .catch(() => undefined);
          await this.prisma.keyword.update({
            where: { id: kw.id },
            data: {
              syncStatus: 'idle',
              syncStartedAt: null,
              lastSyncReport: [
                ...existingReports,
                cancelReport,
              ] as unknown as Prisma.InputJsonValue,
            },
          });
          stoppedKeywordIds.push(kw.id);
        }
      }
    }

    await this.events.emitWorkspaceEvent({
      type: 'keyword-updated',
      ownerId: userId,
      projectId,
    });

    return {
      projectId,
      stoppedKeywordIds,
      stoppedCount: stoppedKeywordIds.length,
      message: 'Penarikan data dihentikan',
    };
  }

  async syncAll(versionId: string, userId: string) {
    const owned = await this.ownership.assertVersionOwner(versionId, userId);
    const versionKeywords = await this.prisma.keyword.findMany({
      where: { versionId },
      orderBy: { createdAt: 'asc' },
      select: { id: true },
    });
    for (const kw of versionKeywords) {
      await this.workerBridge.clearCancelKeywordFlag(kw.id);
    }

    const enqueueRes = await this.workerBridge.enqueueScrapeVersion(versionId);
    if (enqueueRes.queued) {
      if (!enqueueRes.alreadyRunning && versionKeywords.length > 0) {
        const baseNow = Date.now();
        await this.prisma.$transaction(
          versionKeywords.map((kw, idx) =>
            this.prisma.keyword.update({
              where: { id: kw.id },
              data: {
                syncStatus: 'queued',
                syncStartedAt: new Date(baseNow + idx),
              },
            })
          )
        );
        await this.events.emitWorkspaceEvent({
          type: 'keyword-updated',
          ownerId: userId,
          projectId: owned.projectId,
          versionId,
        });
      }
      return {
        versionId,
        queued: true,
        alreadyRunning: Boolean(enqueueRes.alreadyRunning),
        jobId: enqueueRes.jobId,
      };
    }

    const keywords = await this.prisma.keyword.findMany({
      where: { versionId },
    });
    if (keywords.length === 0) {
      return {
        versionId,
        queued: false,
        workerOffline: true,
        warning: enqueueRes.warning,
        addedCount: 0,
        findings: [],
      };
    }

    const allCreated = [];
    for (const kw of keywords) {
      try {
        const res = await this.syncKeyword(kw.id, userId, false);
        if ('findings' in res && res.findings) {
          allCreated.push(...res.findings);
        }
      } catch {
        await this.prisma.keyword
          .updateMany({
            where: { id: kw.id, syncStatus: 'running' },
            data: { syncStatus: 'idle', syncStartedAt: null },
          })
          .catch(() => undefined);
      }
    }

    await this.events.emitWorkspaceEvent({
      type: 'keyword-updated',
      ownerId: userId,
      projectId: owned.projectId,
      versionId,
    });

    return {
      versionId,
      queued: false,
      workerOffline: true,
      warning: enqueueRes.warning,
      addedCount: allCreated.length,
      findings: allCreated,
    };
  }
}
