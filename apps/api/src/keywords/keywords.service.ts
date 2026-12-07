import { Injectable, NotFoundException } from '@nestjs/common';
import { FindingStatusEnum, Prisma } from '@prisma/client';
import {
  buildAuthorFrequencyMap,
  calculateFindingScore,
  deduplicateFindings,
  Finding,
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

  async create(versionId: string, dto: CreateKeywordDto) {
    const version = await this.prisma.researchVersion.findUnique({
      where: { id: versionId },
    });
    if (!version) {
      throw new NotFoundException(`Versi ${versionId} tidak ditemukan.`);
    }

    return this.prisma.keyword.create({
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
  }

  async update(id: string, dto: UpdateKeywordDto) {
    const existing = await this.prisma.keyword.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundException(`Keyword ${id} tidak ditemukan.`);
    }

    return this.prisma.keyword.update({
      where: { id },
      data: {
        query: dto.query,
        operator: dto.operator,
        sources: dto.sources as Prisma.InputJsonValue | undefined,
        schedule: dto.schedule as Prisma.InputJsonValue | undefined,
      },
    });
  }

  async remove(id: string) {
    const existing = await this.prisma.keyword.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundException(`Keyword ${id} tidak ditemukan.`);
    }
    await this.prisma.finding.deleteMany({ where: { keywordId: id } });
    await this.prisma.keyword.delete({ where: { id } });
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
    return { maxItems, enabledSources, thresholdConfig, handles };
  }

  async syncKeyword(keywordId: string) {
    const kw = await this.prisma.keyword.findUnique({
      where: { id: keywordId },
    });
    if (!kw) {
      throw new NotFoundException(`Keyword ${keywordId} tidak ditemukan.`);
    }

    const queued = await this.workerBridge.enqueueScrapeKeyword(kw.id);
    if (queued) {
      return {
        keywordId: kw.id,
        queued: true,
        jobId: queued.jobId,
      };
    }

    const { maxItems, enabledSources, thresholdConfig, handles } =
      await this.getScoringContext();

    if (!enabledSources.openAlex) {
      return { keywordId: kw.id, addedCount: 0, findings: [] };
    }

    const existingFindings = await this.prisma.finding.findMany({
      where: { versionId: kw.versionId },
      select: { id: true, code: true, author: true, quote: true },
    });

    let maxNum = 100;
    for (const f of existingFindings) {
      const m = f.code.match(/FND-(\d+)/);
      if (m) maxNum = Math.max(maxNum, parseInt(m[1], 10));
    }

    const cleanTerm =
      kw.query.replace(/["()]/g, '').split(/\s+(?:AND|OR)\s+/i)[0]?.trim() ||
      kw.query;

    const realCandidates: Finding[] = [];
    try {
      const perPage = Math.min(10, Math.max(1, maxItems));
      const url = `https://api.openalex.org/works?search=${encodeURIComponent(
        cleanTerm
      )}&per-page=${perPage}`;
      const res = await fetch(url, {
        headers: {
          'User-Agent': 'SignalUXR/2.1 (mailto:research@signal.app)',
          Accept: 'application/json',
        },
      });
      if (res.ok) {
        const json = (await res.json()) as {
          results?: {
            id?: string;
            title?: string;
            publication_year?: number;
            cited_by_count?: number;
            authorships?: { author?: { display_name?: string } }[];
          }[];
        };
        for (const [idx, w] of (json.results || []).entries()) {
          if (!w.title?.trim()) continue;
          const authorName =
            w.authorships?.[0]?.author?.display_name || 'OpenAlex Researcher';
          const year = w.publication_year || new Date().getFullYear();
          const cites = w.cited_by_count ?? 0;
          realCandidates.push({
            id: `FND-${maxNum + idx + 1}`,
            keywordId: kw.id,
            keywordLabel: kw.query,
            quote: `Studi (${year}): "${w.title}"`,
            author: `${authorName} (${year})`,
            source: 'Jurnal (OpenAlex)',
            referenceUrl: w.id || url,
            createdAt: new Date().toISOString().slice(0, 10),
            status: 'Raw / Perlu Triage',
            labels: [],
            likes: cites,
            shares: 0,
            comments: 0,
            interactions: cites,
          });
        }
      }
    } catch {
      // Abaikan jika offline; tidak menyisipkan data palsu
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

    await this.prisma.keyword.update({
      where: { id: kw.id },
      data: {
        totalScraped: { increment: insertResult.count },
        lastSyncedAt: new Date(),
      },
    });

    return {
      keywordId: kw.id,
      addedCount: insertResult.count,
      findings: rowsToInsert,
    };
  }

  async syncAll(versionId: string) {
    const queued = await this.workerBridge.enqueueScrapeVersion(versionId);
    if (queued) {
      return {
        versionId,
        queued: true,
        jobId: queued.jobId,
      };
    }

    const keywords = await this.prisma.keyword.findMany({
      where: { versionId },
    });
    if (keywords.length === 0) {
      return { addedCount: 0, findings: [] };
    }

    const allCreated = [];
    for (const kw of keywords) {
      const res = await this.syncKeyword(kw.id);
      if ('findings' in res && res.findings) {
        allCreated.push(...res.findings);
      }
    }

    return {
      addedCount: allCreated.length,
      findings: allCreated,
    };
  }
}
