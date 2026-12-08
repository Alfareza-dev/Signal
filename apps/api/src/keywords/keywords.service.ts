import { Injectable, NotFoundException } from '@nestjs/common';
import { FindingStatusEnum, Prisma } from '@prisma/client';
import {
  buildAuthorFrequencyMap,
  calculateFindingScore,
  deduplicateFindings,
  Finding,
  KeywordChannelSyncReport,
  parseSearchSubQueries,
  SourcePlatform,
  ThresholdConfig,
} from '@signal/shared';
import { PrismaService } from '../prisma/prisma.service';
import { WorkerBridgeService } from '../queues/worker-bridge.service';
import { CreateKeywordDto, UpdateKeywordDto } from './keywords.dto';

@Injectable()
export class KeywordsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly workerBridge: WorkerBridgeService
  ) {}

  private serializeKeyword(k: {
    id: string;
    versionId: string;
    query: string;
    operator: string | null;
    sources: Prisma.JsonValue;
    schedule: Prisma.JsonValue | null;
    totalScraped: number;
    syncStatus: string;
    lastSyncReport: Prisma.JsonValue;
    lastSyncedAt: Date | null;
    createdAt: Date;
  }) {
    return {
      id: k.id,
      versionId: k.versionId,
      query: k.query,
      operator: (k.operator as 'AND' | 'OR') || 'OR',
      sources: Array.isArray(k.sources) ? (k.sources as string[]) : [],
      schedule: (k.schedule as Record<string, unknown> | null) || undefined,
      totalScraped: k.totalScraped ?? 0,
      syncStatus: k.syncStatus || 'idle',
      lastSyncReport: Array.isArray(k.lastSyncReport)
        ? (k.lastSyncReport as unknown as KeywordChannelSyncReport[])
        : [],
      lastSyncedAt: k.lastSyncedAt ? k.lastSyncedAt.toISOString() : null,
      createdAt: k.createdAt.toISOString().slice(0, 10),
    };
  }

  async findOne(id: string) {
    const kw = await this.prisma.keyword.findUnique({ where: { id } });
    if (!kw) {
      throw new NotFoundException(`Keyword ${id} tidak ditemukan.`);
    }
    return this.serializeKeyword(kw);
  }

  async create(versionId: string, dto: CreateKeywordDto) {
    const version = await this.prisma.researchVersion.findUnique({
      where: { id: versionId },
    });
    if (!version) {
      throw new NotFoundException(`Versi ${versionId} tidak ditemukan.`);
    }

    const created = await this.prisma.keyword.create({
      data: {
        versionId,
        query: dto.query.trim(),
        operator: dto.operator || 'AND',
        sources: (dto.sources || [
          'X / Twitter',
          'Instagram',
          'TikTok',
          'Threads',
          'Play Store',
          'Jurnal (OpenAlex)',
        ]) as Prisma.InputJsonValue,
        schedule: dto.schedule
          ? (dto.schedule as Prisma.InputJsonValue)
          : undefined,
      },
    });
    return this.serializeKeyword(created);
  }

  async update(id: string, dto: UpdateKeywordDto) {
    const existing = await this.prisma.keyword.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundException(`Keyword ${id} tidak ditemukan.`);
    }

    const updated = await this.prisma.keyword.update({
      where: { id },
      data: {
        query: dto.query !== undefined ? dto.query.trim() : undefined,
        operator: dto.operator,
        sources: dto.sources as Prisma.InputJsonValue | undefined,
        schedule:
          dto.schedule === undefined
            ? undefined
            : (dto.schedule as Prisma.InputJsonValue),
      },
    });
    return this.serializeKeyword(updated);
  }

  async remove(id: string) {
    const existing = await this.prisma.keyword.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundException(`Keyword ${id} tidak ditemukan.`);
    }

    const validFindingsCount = await this.prisma.finding.count({
      where: {
        keywordId: id,
        status: {
          in: [
            FindingStatusEnum.pain,
            FindingStatusEnum.workaround,
            FindingStatusEnum.positive,
          ],
        },
      },
    });

    await this.prisma.finding.deleteMany({ where: { keywordId: id } });
    await this.prisma.keyword.delete({ where: { id } });

    if (validFindingsCount > 0) {
      await this.prisma.researchVersion
        .update({
          where: { id: existing.versionId },
          data: { isAiStale: true },
        })
        .catch(() => undefined);
    }

    return { deleted: true, id };
  }

  private async getScoringContext() {
    const [settingsRow, thresholdRow, accounts] = await Promise.all([
      this.prisma.workspaceSetting.findUnique({ where: { id: 'default' } }),
      this.prisma.thresholdConfig.findUnique({ where: { id: 'default' } }),
      this.prisma.monitoredAccount.findMany({ where: { active: true } }),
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
      playStore: true,
      openAlex: true,
    };
    const sessionCookies = (settingsRow?.sessionCookies || {}) as Record<
      string,
      string | undefined
    >;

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

  async syncKeyword(keywordId: string, clearRaw = false) {
    const kw = await this.prisma.keyword.findUnique({
      where: { id: keywordId },
    });
    if (!kw) {
      throw new NotFoundException(`Keyword ${keywordId} tidak ditemukan.`);
    }

    // Anti double-sync check against active BullMQ job
    const activeJobId = await this.workerBridge.hasActiveKeywordJob(kw.id);
    if (activeJobId && kw.syncStatus === 'running') {
      return {
        keywordId: kw.id,
        queued: true,
        alreadyRunning: true,
        jobId: activeJobId,
        syncStatus: 'running' as const,
      };
    }

    const enqueueRes = await this.workerBridge.enqueueScrapeKeyword(
      kw.id,
      3,
      clearRaw
    );
    if (enqueueRes.queued) {
      await this.prisma.keyword.update({
        where: { id: kw.id },
        data: { syncStatus: 'running' },
      });
      return {
        keywordId: kw.id,
        queued: true,
        alreadyRunning: Boolean(enqueueRes.alreadyRunning),
        jobId: enqueueRes.jobId,
        syncStatus: 'running' as const,
      };
    }

    // Worker / Redis offline fallback: run OpenAlex directly and report explicit status per channel
    const {
      maxItems,
      enabledSources,
      sessionCookies,
      thresholdConfig,
      handles,
    } = await this.getScoringContext();

    if (clearRaw) {
      await this.prisma.finding.deleteMany({
        where: {
          keywordId: kw.id,
          status: FindingStatusEnum.raw,
        },
      });
    }

    const kwSources = (
      Array.isArray(kw.sources) && kw.sources.length > 0
        ? kw.sources
        : ['Play Store', 'Jurnal (OpenAlex)']
    ) as SourcePlatform[];

    const existingFindings = await this.prisma.finding.findMany({
      where: { versionId: kw.versionId },
      select: { id: true, code: true, author: true, quote: true },
    });

    let maxNum = 100;
    for (const f of existingFindings) {
      const m = f.code.match(/FND-(\d+)/);
      if (m) maxNum = Math.max(maxNum, parseInt(m[1], 10));
    }

    const nowIso = new Date().toISOString();
    const channelReports: KeywordChannelSyncReport[] = [];
    const realCandidates: Finding[] = [];

    if (kwSources.includes('Jurnal (OpenAlex)')) {
      if (enabledSources.openAlex === false) {
        channelReports.push({
          source: 'Jurnal (OpenAlex)',
          status: 'skipped_unauthenticated',
          collectedCount: 0,
          addedCount: 0,
          message: 'Dilewati — Kanal dinonaktifkan di Pengaturan Workspace',
          syncedAt: nowIso,
        });
      } else {
        const subQueries = parseSearchSubQueries(kw.query, undefined, 3);
        const terms = subQueries.length > 0 ? subQueries : [kw.query];
        const perPage = Math.min(
          10,
          Math.max(1, Math.ceil(maxItems / Math.max(1, terms.length)))
        );
        const seenUrls = new Set<string>();
        let openAlexErr = '';

        for (const term of terms) {
          try {
            const url = `https://api.openalex.org/works?search=${encodeURIComponent(
              term
            )}&per-page=${perPage}`;
            const res = await fetch(url, {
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
                cited_by_count?: number;
                authorships?: { author?: { display_name?: string } }[];
              }[];
            };
            for (const w of json.results || []) {
              if (!w.title?.trim()) continue;
              const refUrl = w.id || url;
              if (seenUrls.has(refUrl)) continue;
              seenUrls.add(refUrl);
              const authorName =
                w.authorships?.[0]?.author?.display_name ||
                'OpenAlex Researcher';
              const year = w.publication_year || new Date().getFullYear();
              const cites = w.cited_by_count ?? 0;
              realCandidates.push({
                id: `FND-${maxNum + realCandidates.length + 1}`,
                keywordId: kw.id,
                keywordLabel: kw.query,
                quote: `Studi (${year}): "${w.title}"`,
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
            openAlexErr =
              err instanceof Error ? err.message : 'Kesalahan jaringan';
          }
        }

        channelReports.push({
          source: 'Jurnal (OpenAlex)',
          status:
            realCandidates.length === 0 && openAlexErr ? 'error' : 'success',
          collectedCount: realCandidates.length,
          addedCount: 0,
          message:
            realCandidates.length > 0
              ? `${realCandidates.length} studi jurnal ditemukan`
              : openAlexErr
              ? `Gagal menghubungi OpenAlex (${openAlexErr})`
              : 'Tidak ada studi jurnal baru yang cocok',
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
            'Worker scraping (@signal/worker) sedang offline — jalankan worker untuk menarik ulasan Play Store.',
          syncedAt: nowIso,
        });
        continue;
      }

      const cookieKeyMap: Record<string, string> = {
        'X / Twitter': 'twitter',
        Instagram: 'instagram',
        TikTok: 'tiktok',
        Threads: 'threads',
      };
      const ckKey = cookieKeyMap[src];
      const hasCookie = ckKey ? Boolean(sessionCookies[ckKey]?.trim()) : false;
      channelReports.push({
        source: src,
        status: hasCookie ? 'error' : 'skipped_unauthenticated',
        collectedCount: 0,
        addedCount: 0,
        message: hasCookie
          ? 'Worker scraping (@signal/worker) sedang offline — jalankan worker untuk menarik kanal ini.'
          : 'Dilewati — Akun belum terhubung',
        syncedAt: nowIso,
      });
    }

    const existingAsShared: Finding[] = existingFindings.map((e) => ({
      id: e.code,
      keywordId: kw.id,
      keywordLabel: kw.query,
      quote: e.quote,
      author: e.author,
      source: 'CSV / Manual',
      referenceUrl: '',
      createdAt: '',
      status: 'Raw / Perlu Triage',
      labels: [],
    }));

    const existingCodeSet = new Set(existingFindings.map((e) => e.code));
    const dedupedAll = deduplicateFindings([
      ...existingAsShared,
      ...realCandidates,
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
      };
    });

    const insertResult =
      rowsToInsert.length > 0
        ? await this.prisma.finding.createMany({
            data: rowsToInsert,
            skipDuplicates: true,
          })
        : { count: 0 };

    const finalReports = channelReports.map((rep) => {
      if (rep.source === 'Jurnal (OpenAlex)' && rep.status === 'success') {
        return {
          ...rep,
          addedCount: insertResult.count,
          message:
            insertResult.count > 0
              ? `${insertResult.count} studi baru (${rep.collectedCount} ditarik)`
              : rep.collectedCount > 0
              ? `${rep.collectedCount} ditarik (semua sudah tersimpan sebelumnya)`
              : rep.message,
        };
      }
      return rep;
    });

    const totalCountForKeyword = await this.prisma.finding.count({
      where: { keywordId: kw.id },
    });

    const hasSuccess = finalReports.some((r) => r.status === 'success');
    const nextSyncStatus = hasSuccess ? 'idle' : 'error';

    await this.prisma.keyword.update({
      where: { id: kw.id },
      data: {
        totalScraped: totalCountForKeyword,
        syncStatus: nextSyncStatus,
        lastSyncReport: finalReports as unknown as Prisma.InputJsonValue,
        lastSyncedAt: new Date(),
      },
    });

    return {
      keywordId: kw.id,
      queued: false,
      workerOffline: true,
      warning: enqueueRes.warning,
      syncStatus: nextSyncStatus,
      lastSyncReport: finalReports,
      addedCount: insertResult.count,
      findings: rowsToInsert,
    };
  }

  async syncAll(versionId: string) {
    const enqueueRes = await this.workerBridge.enqueueScrapeVersion(versionId);
    if (enqueueRes.queued) {
      await this.prisma.keyword.updateMany({
        where: { versionId },
        data: { syncStatus: 'running' },
      });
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
      const res = await this.syncKeyword(kw.id, false);
      if ('findings' in res && res.findings) {
        allCreated.push(...res.findings);
      }
    }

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
