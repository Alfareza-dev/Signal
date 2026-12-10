import { createHmac } from 'node:crypto';
import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { FindingStatusEnum, Prisma } from '@prisma/client';
import {
  buildAuthorFrequencyMap,
  buildFindingsCsv,
  calculateFindingScore,
  classifyFindingHeuristic,
  Finding,
  ThresholdConfig,
} from '@signal/shared';
import {
  fromFindingStatusEnum,
  toFindingStatusEnum,
} from '../common/mappers';
import { EventsService } from '../events/events.service';
import { OwnershipService } from '../prisma/ownership.service';
import { PrismaService } from '../prisma/prisma.service';
import { CreateFindingDto, UpdateFindingDto } from './findings.dto';

@Injectable()
export class FindingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ownership: OwnershipService,
    private readonly events: EventsService
  ) {}

  async create(versionId: string, userId: string, dto: CreateFindingDto) {
    const owned = await this.ownership.assertVersionOwner(versionId, userId);
    const version = await this.prisma.researchVersion.findUnique({
      where: { id: versionId },
      include: { findings: { select: { code: true, author: true } } },
    });
    if (!version) {
      throw new NotFoundException(`Versi ${versionId} tidak ditemukan.`);
    }

    const [thresholdRow, accounts] = await Promise.all([
      this.prisma.thresholdConfig.findUnique({ where: { id: 'default' } }),
      this.prisma.monitoredAccount.findMany({ where: { active: true } }),
    ]);

    const thresholdConfig: ThresholdConfig = {
      scoreThreshold: thresholdRow?.scoreThreshold ?? 10,
      parameters:
        (thresholdRow?.parameters as unknown as ThresholdConfig['parameters']) ||
        [],
    };

    const authorName = dto.author || 'Manual Input';
    const authorFreqMap = buildAuthorFrequencyMap([
      ...version.findings,
      { author: authorName },
    ]);

    const evalScore = calculateFindingScore(
      {
        quote: dto.quote,
        author: authorName,
        interactions: dto.interactions,
        isVerified: dto.isVerified,
        hasMedia: dto.hasMedia,
        isDirectTag: dto.isDirectTag,
        mentionedAccount: dto.mentionedAccount,
      },
      thresholdConfig,
      accounts.map((a) => a.handle),
      authorFreqMap
    );

    const status = toFindingStatusEnum(dto.status);
    let maxNum = 100;
    for (const f of version.findings) {
      const m = f.code.match(/FND-(\d+)/);
      if (m) maxNum = Math.max(maxNum, parseInt(m[1], 10));
    }

    const normalizedUrl = (dto.referenceUrl || '').trim();
    if (normalizedUrl && !normalizedUrl.startsWith('local://')) {
      const duplicate = await this.prisma.finding.findFirst({
        where: { versionId, referenceUrl: normalizedUrl },
        select: { id: true, code: true },
      });
      if (duplicate) {
        throw new ConflictException(
          `Temuan dengan tautan sumber yang sama sudah ada (${duplicate.code}).`
        );
      }
    }

    let created = null;
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        created = await this.prisma.finding.create({
          data: {
            code: `FND-${maxNum + 1 + attempt}`,
            versionId,
            keywordId: dto.keywordId,
            keywordLabel: dto.keywordLabel || '',
            quote: dto.quote,
            author: authorName,
            source: dto.source || 'CSV / Manual',
            referenceUrl: normalizedUrl || 'local://manual',
            score: evalScore.totalScore,
            status,
            labels: (dto.labels || []) as Prisma.InputJsonValue,
            empathyQuadrant: dto.empathyQuadrant,
            isMentionCollection: evalScore.isMentionCollection,
            interactions: dto.interactions ?? 0,
            isVerified: Boolean(dto.isVerified),
            hasMedia: Boolean(dto.hasMedia),
            isDirectTag: Boolean(dto.isDirectTag),
            mentionedAccount: dto.mentionedAccount,
            ...(() => {
              const h = classifyFindingHeuristic({
                quote: dto.quote,
                author: authorName,
                source: dto.source || 'CSV / Manual',
              });
              return {
                suggestedStatus: toFindingStatusEnum(h.suggestedStatus),
                suggestionConfidence: h.confidence,
                suggestionReason: h.reason,
              };
            })(),
          },
        });
        break;
      } catch (err) {
        if (
          err instanceof Prisma.PrismaClientKnownRequestError &&
          err.code === 'P2002'
        ) {
          const targets = Array.isArray(err.meta?.target)
            ? err.meta.target
            : [];
          if (targets.includes('referenceUrl')) {
            throw new ConflictException(
              'Temuan dengan tautan sumber tersebut sudah tersimpan di versi ini.'
            );
          }
          if (attempt < 4) {
            const latest = await this.prisma.finding.findMany({
              where: { versionId },
              select: { code: true },
            });
            for (const f of latest) {
              const m = f.code.match(/FND-(\d+)/);
              if (m) maxNum = Math.max(maxNum, parseInt(m[1], 10));
            }
            continue;
          }
        }
        throw err;
      }
    }

    if (
      status === FindingStatusEnum.pain ||
      status === FindingStatusEnum.workaround ||
      status === FindingStatusEnum.positive
    ) {
      await this.prisma.researchVersion.update({
        where: { id: versionId },
        data: { isAiStale: true },
      });
    }

    await this.events.emitWorkspaceEvent({
      type: 'finding-updated',
      ownerId: userId,
      projectId: owned.projectId,
      versionId,
    });

    return created;
  }

  async update(
    idOrCode: string,
    userId: string,
    dto: UpdateFindingDto,
    versionId?: string
  ) {
    const owned = await this.ownership.assertFindingOwner(
      idOrCode,
      userId,
      versionId
    );
    const existing = await this.prisma.finding.findUnique({
      where: { id: owned.id },
    });
    if (!existing) {
      throw new NotFoundException(`Temuan ${idOrCode} tidak ditemukan.`);
    }

    const nextStatus =
      dto.status !== undefined
        ? toFindingStatusEnum(dto.status)
        : existing.status;

    const updated = await this.prisma.finding.update({
      where: { id: existing.id },
      data: {
        quote: dto.quote,
        status: nextStatus,
        labels: dto.labels as Prisma.InputJsonValue | undefined,
        empathyQuadrant:
          dto.empathyQuadrant === undefined ? undefined : dto.empathyQuadrant,
        empathySource:
          dto.empathyQuadrant === undefined
            ? dto.empathySource === undefined
              ? undefined
              : dto.empathySource
            : dto.empathyQuadrant === null
            ? null
            : dto.empathySource ?? 'manual',
        empathyInsight: dto.empathyQuadrant === null ? null : undefined,
        empathyCleanedQuote: dto.empathyQuadrant === null ? null : undefined,
      },
    });

    const isValidStatus = (s: FindingStatusEnum) =>
      s === FindingStatusEnum.pain ||
      s === FindingStatusEnum.workaround ||
      s === FindingStatusEnum.positive;

    if (isValidStatus(existing.status) || isValidStatus(nextStatus)) {
      await this.prisma.researchVersion.update({
        where: { id: existing.versionId },
        data: { isAiStale: true },
      });
    }

    await this.events.emitWorkspaceEvent({
      type: 'finding-updated',
      ownerId: userId,
      projectId: owned.projectId,
      versionId: existing.versionId,
    });

    return updated;
  }

  async remove(idOrCode: string, userId: string, versionId?: string) {
    const owned = await this.ownership.assertFindingOwner(
      idOrCode,
      userId,
      versionId
    );
    const existing = await this.prisma.finding.findUnique({
      where: { id: owned.id },
    });
    if (!existing) {
      throw new NotFoundException(`Temuan ${idOrCode} tidak ditemukan.`);
    }
    await this.prisma.finding.delete({ where: { id: existing.id } });

    if (existing.keywordId) {
      const remaining = await this.prisma.finding.count({
        where: { keywordId: existing.keywordId },
      });
      await this.prisma.keyword
        .update({
          where: { id: existing.keywordId },
          data: { totalScraped: remaining },
        })
        .catch(() => undefined);
    }

    if (
      existing.status === FindingStatusEnum.pain ||
      existing.status === FindingStatusEnum.workaround ||
      existing.status === FindingStatusEnum.positive
    ) {
      await this.prisma.researchVersion
        .update({
          where: { id: existing.versionId },
          data: { isAiStale: true },
        })
        .catch(() => undefined);
    }

    await this.events.emitWorkspaceEvent({
      type: 'finding-updated',
      ownerId: userId,
      projectId: owned.projectId,
      versionId: existing.versionId,
    });

    return { deleted: true, id: existing.id };
  }

  async bulkUpdateStatus(
    versionId: string,
    userId: string,
    findingIds: string[],
    statusLabel: string
  ) {
    const owned = await this.ownership.assertVersionOwner(versionId, userId);

    const nextStatus = toFindingStatusEnum(statusLabel);
    const res = await this.prisma.finding.updateMany({
      where: {
        versionId,
        OR: [{ code: { in: findingIds } }, { id: { in: findingIds } }],
      },
      data: { status: nextStatus },
    });

    await this.prisma.researchVersion
      .update({
        where: { id: versionId },
        data: { isAiStale: true },
      })
      .catch(() => undefined);

    await this.events.emitWorkspaceEvent({
      type: 'finding-updated',
      ownerId: userId,
      projectId: owned.projectId,
      versionId,
    });

    return {
      versionId,
      status: statusLabel,
      updatedCount: res.count,
    };
  }

  async autoTriage(
    versionId: string,
    userId: string,
    mode: 'apply_suggestions' | 'archive_generic_noise'
  ) {
    const owned = await this.ownership.assertVersionOwner(versionId, userId);

    const [rawFindings, thresholdRow] = await Promise.all([
      this.prisma.finding.findMany({
        where: { versionId, status: FindingStatusEnum.raw },
        select: {
          id: true,
          code: true,
          quote: true,
          author: true,
          source: true,
          suggestedStatus: true,
          suggestionConfidence: true,
          suggestionReason: true,
        },
      }),
      this.prisma.thresholdConfig.findUnique({ where: { id: 'default' } }),
    ]);

    const noiseKeywords = Array.isArray(thresholdRow?.noiseKeywords)
      ? (thresholdRow?.noiseKeywords as string[])
      : [];

    let updatedCount = 0;

    if (mode === 'archive_generic_noise') {
      const targetIds: string[] = [];
      for (const row of rawFindings) {
        if (
          row.suggestedStatus === FindingStatusEnum.noise &&
          (row.suggestionConfidence ?? 0.9) >= 0.72
        ) {
          targetIds.push(row.id);
          continue;
        }
        const h = classifyFindingHeuristic({
          quote: row.quote,
          author: row.author,
          source: row.source,
          noiseKeywords,
        });
        if (h.suggestedStatus === 'Noise / Archived' && h.confidence >= 0.85) {
          targetIds.push(row.id);
        }
      }
      if (targetIds.length > 0) {
        const res = await this.prisma.finding.updateMany({
          where: { id: { in: targetIds } },
          data: { status: FindingStatusEnum.noise },
        });
        updatedCount = res.count;
      }
    } else {
      const buckets = new Map<FindingStatusEnum, string[]>();
      for (const row of rawFindings) {
        let targetStatus = row.suggestedStatus;
        let confidence = row.suggestionConfidence ?? 0;
        if (!targetStatus) {
          const h = classifyFindingHeuristic({
            quote: row.quote,
            author: row.author,
            source: row.source,
            noiseKeywords,
          });
          targetStatus = toFindingStatusEnum(h.suggestedStatus);
          confidence = h.confidence;
        }
        if (targetStatus === FindingStatusEnum.raw || confidence < 0.72) {
          continue;
        }
        const arr = buckets.get(targetStatus) || [];
        arr.push(row.id);
        buckets.set(targetStatus, arr);
      }

      for (const [targetStatus, ids] of buckets.entries()) {
        if (ids.length === 0) continue;
        const res = await this.prisma.finding.updateMany({
          where: { id: { in: ids } },
          data: { status: targetStatus },
        });
        updatedCount += res.count;
      }
    }

    if (updatedCount > 0) {
      await this.prisma.researchVersion
        .update({
          where: { id: versionId },
          data: { isAiStale: true },
        })
        .catch(() => undefined);
    }

    await this.events.emitWorkspaceEvent({
      type: 'finding-updated',
      ownerId: userId,
      projectId: owned.projectId,
      versionId,
    });

    return {
      versionId,
      mode,
      updatedCount,
    };
  }

  private hmacAliasAuthor(author: string): string {
    const clean = (author || '').trim();
    if (!clean) return '-';
    const secret =
      process.env.ENCRYPTION_KEY?.trim() ||
      process.env.JWT_SECRET?.trim() ||
      'signal-uxr-csv-hmac';
    const digest = createHmac('sha256', secret)
      .update(clean.toLowerCase())
      .digest('hex')
      .slice(0, 8);
    return `akun_${digest}`;
  }

  async exportCsv(
    versionId: string,
    userId: string,
    filters?: {
      anonymize?: boolean;
      keywordId?: string;
      status?: string;
      source?: string;
      q?: string;
      codes?: string[];
    }
  ) {
    await this.ownership.assertVersionOwner(versionId, userId);
    const version = await this.prisma.researchVersion.findUnique({
      where: { id: versionId },
      select: { id: true, label: true },
    });
    if (!version) {
      throw new NotFoundException(`Versi ${versionId} tidak ditemukan.`);
    }

    const where: Prisma.FindingWhereInput = { versionId };
    if (filters?.keywordId && filters.keywordId !== 'All') {
      where.keywordId = filters.keywordId;
    }
    if (filters?.source && filters.source !== 'All') {
      where.source = filters.source;
    }
    if (filters?.status && filters.status !== 'All') {
      where.status = toFindingStatusEnum(filters.status);
    }
    if (filters?.codes && filters.codes.length > 0) {
      where.code = { in: filters.codes };
    }

    const rows = await this.prisma.finding.findMany({
      where,
      orderBy: { createdAt: 'desc' },
    });

    const q = (filters?.q || '').trim().toLowerCase();
    const mapped: Finding[] = rows
      .filter((row) => {
        if (!q) return true;
        const labels = Array.isArray(row.labels) ? (row.labels as string[]) : [];
        return (
          row.quote.toLowerCase().includes(q) ||
          row.code.toLowerCase().includes(q) ||
          row.author.toLowerCase().includes(q) ||
          labels.some((l) => l.toLowerCase().includes(q))
        );
      })
      .map((row) => ({
        id: row.code,
        dbId: row.id,
        keywordId: row.keywordId || '',
        keywordLabel: row.keywordLabel,
        quote: row.quote,
        author: row.author,
        source: row.source as Finding['source'],
        referenceUrl: row.referenceUrl,
        createdAt: row.createdAt.toISOString().slice(0, 10),
        status: fromFindingStatusEnum(row.status),
        labels: Array.isArray(row.labels) ? (row.labels as string[]) : [],
        quadrant: (row.empathyQuadrant as Finding['quadrant']) || undefined,
        interactions: row.interactions,
        likes: row.likes,
        shares: row.shares,
        comments: row.comments,
        isVerified: row.isVerified,
        hasMedia: row.hasMedia,
        isDirectTag: row.isDirectTag,
        mentionedAccount: row.mentionedAccount || undefined,
        score: row.score,
      }));

    const anonymizeAuthors = Boolean(filters?.anonymize);
    const csv = buildFindingsCsv(mapped, {
      anonymizeAuthors,
      aliasFn: (author) => this.hmacAliasAuthor(author),
    });

    const slug = (version.label || 'temuan')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    const today = new Date().toISOString().slice(0, 10);
    const filename = `signal-temuan-${slug || 'export'}-${today}.csv`;

    return {
      filename,
      csv,
      rowCount: mapped.length,
      anonymized: anonymizeAuthors,
    };
  }
}
