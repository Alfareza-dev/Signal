import { Injectable, NotFoundException } from '@nestjs/common';
import { FindingStatusEnum, Prisma } from '@prisma/client';
import {
  buildAuthorFrequencyMap,
  calculateFindingScore,
  deduplicateFindings,
  Finding,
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

    const existingFindings = await this.prisma.finding.findMany({
      where: { versionId: kw.versionId },
      select: { id: true, code: true, author: true },
    });

    let maxNum = 100;
    for (const f of existingFindings) {
      const m = f.code.match(/FND-(\d+)/);
      if (m) maxNum = Math.max(maxNum, parseInt(m[1], 10));
    }

    const cleanTerm =
      kw.query.replace(/["()]/g, '').split(/\s+(?:AND|OR)\s+/i)[0]?.trim() ||
      'fitur';

    const candidates: {
      quote: string;
      author: string;
      source: SourcePlatform;
      referenceUrl: string;
      likes: number;
      shares: number;
      comments: number;
      isVerified: boolean;
      hasMedia: boolean;
      isDirectTag: boolean;
      mentionedAccount?: string;
    }[] = [];

    if (enabledSources.twitter) {
      candidates.push({
        quote: `Serius nanya @signal_pay, kenapa masalah "${cleanTerm}" masih kejadian saat jam sibuk?`,
        author: '@naufal_ux',
        source: 'X / Twitter',
        referenceUrl: `https://x.com/search?q=${encodeURIComponent(cleanTerm)}`,
        likes: 412,
        shares: 96,
        comments: 44,
        isVerified: true,
        hasMedia: true,
        isDirectTag: true,
        mentionedAccount: '@signal_pay',
      });
    }
    if (enabledSources.instagram) {
      candidates.push({
        quote: `Barusan ngalamin "${cleanTerm}" lagi pas mau konfirmasi transaksi.`,
        author: '@clarissa.id',
        source: 'Instagram',
        referenceUrl: 'https://instagram.com/explore',
        likes: 185,
        shares: 21,
        comments: 30,
        isVerified: false,
        hasMedia: true,
        isDirectTag: false,
      });
    }
    if (enabledSources.tiktok) {
      candidates.push({
        quote: `POV: lagi buru-buru bayar malah kena kendala "${cleanTerm}" sampai antrean belakang nungguin.`,
        author: '@kevintiktok.id',
        source: 'TikTok',
        referenceUrl: `https://www.tiktok.com/search?q=${encodeURIComponent(cleanTerm)}`,
        likes: 640,
        shares: 118,
        comments: 73,
        isVerified: false,
        hasMedia: true,
        isDirectTag: false,
      });
    }
    if (enabledSources.threads) {
      candidates.push({
        quote: `Ada yang ngerasa alur "${cleanTerm}" belakangan ini makin banyak langkah konfirmasinya nggak sih?`,
        author: '@nadia.threads',
        source: 'Threads',
        referenceUrl: `https://www.threads.net/search?q=${encodeURIComponent(cleanTerm)}`,
        likes: 142,
        shares: 19,
        comments: 38,
        isVerified: false,
        hasMedia: false,
        isDirectTag: false,
      });
    }
    if (enabledSources.playStore) {
      candidates.push({
        quote: `Tolong perbaiki alur "${cleanTerm}" di update berikutnya biar nggak perlu ulang dari awal.`,
        author: 'Rizky Ramadhan',
        source: 'Play Store',
        referenceUrl: 'https://play.google.com/store',
        likes: 92,
        shares: 8,
        comments: 14,
        isVerified: false,
        hasMedia: false,
        isDirectTag: false,
      });
    }

    const capped = candidates.slice(0, Math.max(1, maxItems));
    const asSharedFindings: Finding[] = capped.map((c, idx) => ({
      id: `FND-${maxNum + idx + 1}`,
      keywordId: kw.id,
      keywordLabel: kw.query,
      quote: c.quote,
      author: c.author,
      source: c.source,
      referenceUrl: c.referenceUrl,
      createdAt: new Date().toISOString().slice(0, 10),
      status: 'Raw / Perlu Triage',
      labels: [],
      likes: c.likes,
      shares: c.shares,
      comments: c.comments,
      interactions: c.likes + c.shares + c.comments,
      isVerified: c.isVerified,
      hasMedia: c.hasMedia,
      isDirectTag: c.isDirectTag,
      mentionedAccount: c.mentionedAccount,
    }));

    const existingAsShared: Finding[] = existingFindings.map((e) => ({
      id: e.code,
      keywordId: kw.id,
      keywordLabel: kw.query,
      quote: '',
      author: '',
      source: 'CSV / Manual',
      referenceUrl: '',
      createdAt: '',
      status: 'Raw / Perlu Triage',
      labels: [],
    }));

    const existingCodeSet = new Set(existingFindings.map((e) => e.code));
    const dedupedAll = deduplicateFindings([
      ...existingAsShared,
      ...asSharedFindings,
    ]);
    const newUnique = dedupedAll.filter(
      (f) => !existingCodeSet.has(f.id) && f.quote.trim().length > 0
    );

    const authorFreqMap = buildAuthorFrequencyMap([
      ...existingFindings,
      ...newUnique,
    ]);

    const created = [];
    for (const item of newUnique) {
      const evalScore = calculateFindingScore(
        item,
        thresholdConfig,
        handles,
        authorFreqMap
      );
      const row = await this.prisma.finding.create({
        data: {
          code: item.id,
          versionId: kw.versionId,
          keywordId: kw.id,
          keywordLabel: kw.query,
          quote: item.quote,
          author: item.author,
          source: item.source,
          referenceUrl: item.referenceUrl,
          score: evalScore.totalScore,
          status: FindingStatusEnum.raw,
          labels: [],
          isMentionCollection: evalScore.isMentionCollection,
          interactions: item.interactions ?? 0,
          likes: item.likes ?? 0,
          shares: item.shares ?? 0,
          comments: item.comments ?? 0,
          isVerified: Boolean(item.isVerified),
          hasMedia: Boolean(item.hasMedia),
          isDirectTag: Boolean(item.isDirectTag),
          mentionedAccount: item.mentionedAccount,
        },
      });
      created.push(row);
    }

    await this.prisma.keyword.update({
      where: { id: kw.id },
      data: {
        totalScraped: { increment: created.length },
        lastSyncedAt: new Date(),
      },
    });

    return {
      keywordId: kw.id,
      addedCount: created.length,
      findings: created,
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
