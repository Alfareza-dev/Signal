import { Injectable, NotFoundException } from '@nestjs/common';
import { FindingStatusEnum, Prisma } from '@prisma/client';
import {
  buildAuthorFrequencyMap,
  calculateFindingScore,
  ThresholdConfig,
} from '@signal/shared';
import { toFindingStatusEnum } from '../common/mappers';
import { PrismaService } from '../prisma/prisma.service';
import { CreateFindingDto, UpdateFindingDto } from './findings.dto';

@Injectable()
export class FindingsService {
  constructor(private readonly prisma: PrismaService) {}

  async create(versionId: string, dto: CreateFindingDto) {
    const version = await this.prisma.researchVersion.findUnique({
      where: { id: versionId },
      include: { findings: { select: { code: true, author: true } } },
    });
    if (!version) {
      throw new NotFoundException(`Versi ${versionId} tidak ditemukan.`);
    }

    let maxNum = 100;
    for (const f of version.findings) {
      const m = f.code.match(/FND-(\d+)/);
      if (m) maxNum = Math.max(maxNum, parseInt(m[1], 10));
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
    const created = await this.prisma.finding.create({
      data: {
        code: `FND-${maxNum + 1}`,
        versionId,
        keywordId: dto.keywordId,
        keywordLabel: dto.keywordLabel || '',
        quote: dto.quote,
        author: dto.author || 'Manual Input',
        source: dto.source || 'CSV / Manual',
        referenceUrl: dto.referenceUrl || 'local://manual',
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
      },
    });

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

    return created;
  }

  async update(idOrCode: string, dto: UpdateFindingDto) {
    const existing = await this.prisma.finding.findFirst({
      where: { OR: [{ id: idOrCode }, { code: idOrCode }] },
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
      },
    });

    const isValidStatus = (s: FindingStatusEnum) =>
      s === FindingStatusEnum.pain ||
      s === FindingStatusEnum.workaround ||
      s === FindingStatusEnum.positive;

    if (
      isValidStatus(existing.status) ||
      isValidStatus(nextStatus)
    ) {
      await this.prisma.researchVersion.update({
        where: { id: existing.versionId },
        data: { isAiStale: true },
      });
    }

    return updated;
  }

  async remove(idOrCode: string) {
    const existing = await this.prisma.finding.findFirst({
      where: { OR: [{ id: idOrCode }, { code: idOrCode }] },
    });
    if (!existing) {
      throw new NotFoundException(`Temuan ${idOrCode} tidak ditemukan.`);
    }
    await this.prisma.finding.delete({ where: { id: existing.id } });
    return { deleted: true, id: existing.id };
  }
}
