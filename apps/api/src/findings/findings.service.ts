import { createHmac } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { FindingStatusEnum, Prisma } from '@prisma/client';
import {
  AiBulkJobStateDto,
  AiExecutionOverrideMode,
  buildAuthorFrequencyMap,
  buildFindingsCsv,
  calculateFindingScore,
  classifyFindingHeuristic,
  extractProjectContextTokens,
  Finding,
  findVerifiedMentionHandle,
  fromSentimentLabelToStatus,
  normalizeNoiseKeywords,
  ThresholdConfig,
  toSentimentLabel,
} from '@signal/shared';
import { AiBackgroundJobService } from '../ai/ai-background-job.service';
import {
  AI_TRIAGE_BATCH_SIZE,
  AiOrchestratorService,
} from '../ai/ai-orchestrator.service';
import {
  isLlmCancelledError,
  LlmClientService,
} from '../ai/llm-client.service';
import {
  fromFindingStatusEnum,
  toFindingStatusEnum,
} from '../common/mappers';
import { EventsService } from '../events/events.service';
import { OwnershipService } from '../prisma/ownership.service';
import { PrismaService } from '../prisma/prisma.service';
import { WorkerBridgeService } from '../queues/worker-bridge.service';
import {
  AutoTriageFindingsDto,
  CreateFindingDto,
  UpdateFindingDto,
} from './findings.dto';

@Injectable()
export class FindingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ownership: OwnershipService,
    private readonly events: EventsService,
    private readonly workerBridge: WorkerBridgeService,
    private readonly aiOrchestrator: AiOrchestratorService,
    private readonly aiJobs: AiBackgroundJobService,
    private readonly llmClient: LlmClientService
  ) {}

  private async pruneExcludedFromClustersAndTriggerRecluster(params: {
    versionId: string;
    userId: string;
    projectId: string;
    excludedCodes?: string[];
    triggerRecluster?: boolean;
  }) {
    const {
      versionId,
      userId,
      projectId,
      excludedCodes = [],
      triggerRecluster = true,
    } = params;

    const activeFindings = await this.prisma.finding.findMany({
      where: {
        versionId,
        isIncludedInAnalysis: true,
        status: { not: FindingStatusEnum.noise },
      },
      select: { code: true },
    });
    const activeCodes = new Set(activeFindings.map((f) => f.code));

    if (excludedCodes.length > 0 || activeCodes.size === 0) {
      const excludedSet = new Set(excludedCodes);
      const clusters = await this.prisma.cluster.findMany({
        where: { versionId },
      });
      for (const c of clusters) {
        const currentIds = Array.isArray(c.findingIds)
          ? (c.findingIds as string[])
          : [];
        const filtered = currentIds.filter(
          (code) => activeCodes.has(code) && !excludedSet.has(code)
        );
        if (filtered.length !== currentIds.length) {
          if (filtered.length === 0 && !c.isManual) {
            await this.prisma.cluster
              .delete({ where: { id: c.id } })
              .catch(() => undefined);
          } else {
            await this.prisma.cluster
              .update({
                where: { id: c.id },
                data: {
                  findingIds: filtered as Prisma.InputJsonValue,
                  frequency: filtered.length,
                },
              })
              .catch(() => undefined);
          }
        }
      }

      // Sinkronkan poin diskusi (ExtractedPoint) & Prioritas (MoscowItem)
      // agar poin lama yang seluruh buktinya sudah diarsipkan/dicabut tidak menyangkut.
      const existingPoints = await this.prisma.extractedPoint.findMany({
        where: { versionId },
        select: { id: true, evidenceIds: true, validationStatus: true },
      });

      const validPointIds = new Set<string>();
      for (const pt of existingPoints) {
        const rawIds = Array.isArray(pt.evidenceIds)
          ? (pt.evidenceIds as string[])
          : [];
        if (rawIds.length > 0) {
          const remainingIds = rawIds.filter(
            (code) => activeCodes.has(code) && !excludedSet.has(code)
          );
          if (remainingIds.length === 0) {
            await this.prisma.moscowItem
              .deleteMany({ where: { versionId, sourcePointId: pt.id } })
              .catch(() => undefined);
            await this.prisma.extractedPoint
              .delete({ where: { id: pt.id } })
              .catch(() => undefined);
            continue;
          }
          validPointIds.add(pt.id);
          if (remainingIds.length !== rawIds.length) {
            await this.prisma.extractedPoint
              .update({
                where: { id: pt.id },
                data: {
                  evidenceIds: remainingIds as Prisma.InputJsonValue,
                },
              })
              .catch(() => undefined);
          }
        } else if (pt.validationStatus === 'manual') {
          validPointIds.add(pt.id);
        } else {
          // Poin ekstraksi AI tanpa ID bukti sama sekali
          await this.prisma.moscowItem
            .deleteMany({ where: { versionId, sourcePointId: pt.id } })
            .catch(() => undefined);
          await this.prisma.extractedPoint
            .delete({ where: { id: pt.id } })
            .catch(() => undefined);
        }
      }

      if (activeCodes.size === 0) {
        await this.prisma.moscowItem
          .deleteMany({
            where: {
              versionId,
              OR: [
                { sourcePointId: { not: null } },
                { sourceType: { in: ['Sintesis AI', 'Rekomendasi', 'Cluster'] } },
              ],
            },
          })
          .catch(() => undefined);
      } else {
        const orphanMoscow = await this.prisma.moscowItem.findMany({
          where: { versionId, sourcePointId: { not: null } },
          select: { id: true, sourcePointId: true },
        });
        const orphanIds = orphanMoscow
          .filter((m) => m.sourcePointId && !validPointIds.has(m.sourcePointId))
          .map((m) => m.id);
        if (orphanIds.length > 0) {
          await this.prisma.moscowItem
            .deleteMany({ where: { id: { in: orphanIds } } })
            .catch(() => undefined);
        }
      }
    }

    await this.prisma.researchVersion
      .update({
        where: { id: versionId },
        data:
          activeCodes.size === 0
            ? { isAiStale: false, brief: Prisma.DbNull }
            : { isAiStale: true },
      })
      .catch(() => undefined);

    if (triggerRecluster) {
      const queued = await this.workerBridge
        .enqueueDebouncedClustering(versionId, 2000)
        .catch(() => null);
      if (queued) {
        await this.events.emitWorkspaceEvent({
          type: 'cluster-reclustering',
          ownerId: userId,
          projectId,
          versionId,
        });
      }
      return queued;
    }
    return null;
  }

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
      this.prisma.thresholdConfig.findUnique({ where: { userId } }),
      this.prisma.monitoredAccount.findMany({ where: { userId, active: true } }),
    ]);

    const noiseKeywords = normalizeNoiseKeywords(
      thresholdRow?.noiseKeywords as string[] | undefined
    );
    const thresholdConfig: ThresholdConfig = {
      enabled: thresholdRow?.enabled ?? true,
      autoArchiveBelowThreshold:
        thresholdRow?.autoArchiveBelowThreshold ?? false,
      scoreThreshold: thresholdRow?.scoreThreshold ?? 10,
      parameters:
        (thresholdRow?.parameters as unknown as ThresholdConfig['parameters']) ||
        [],
      noiseKeywords,
    };

    const authorName = dto.author || 'Manual Input';
    const monitoredHandles = accounts.map((a) => a.handle);
    const detectedMention = findVerifiedMentionHandle(
      {
        quote: dto.quote,
        author: authorName,
        mentionedAccount: dto.mentionedAccount,
      },
      monitoredHandles
    );
    const resolvedIsDirectTag = Boolean(dto.isDirectTag) || detectedMention !== null;
    const resolvedMentionedAccount =
      dto.mentionedAccount?.trim() || detectedMention || undefined;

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
        isDirectTag: resolvedIsDirectTag,
        mentionedAccount: resolvedMentionedAccount,
      },
      thresholdConfig,
      monitoredHandles,
      authorFreqMap
    );

    const rawStatus = toFindingStatusEnum(dto.status);
    const sentimentLabel =
      dto.sentimentLabel !== undefined
        ? toSentimentLabel(dto.sentimentLabel)
        : toSentimentLabel(dto.status);
    const status =
      dto.status === undefined && sentimentLabel
        ? toFindingStatusEnum(fromSentimentLabelToStatus(sentimentLabel))
        : rawStatus;
    const isIncludedInAnalysis =
      status === FindingStatusEnum.noise
        ? false
        : Boolean(dto.isIncludedInAnalysis);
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
            sentimentLabel,
            isIncludedInAnalysis,
            labels: (dto.labels || []) as Prisma.InputJsonValue,
            empathyQuadrant: dto.empathyQuadrant,
            isMentionCollection: evalScore.isMentionCollection,
            interactions: dto.interactions ?? 0,
            isVerified: Boolean(dto.isVerified),
            hasMedia: Boolean(dto.hasMedia),
            isDirectTag: resolvedIsDirectTag,
            mentionedAccount: resolvedMentionedAccount,
            ...(() => {
              const h = classifyFindingHeuristic({
                quote: dto.quote,
                author: authorName,
                source: dto.source || 'CSV / Manual',
                noiseKeywords,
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

    if (isIncludedInAnalysis) {
      await this.pruneExcludedFromClustersAndTriggerRecluster({
        versionId,
        userId,
        projectId: owned.projectId,
        triggerRecluster: true,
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

    let nextStatus =
      dto.status !== undefined
        ? toFindingStatusEnum(dto.status)
        : existing.status;

    let nextSentimentLabel: string | null = existing.sentimentLabel ?? null;
    if (dto.sentimentLabel !== undefined) {
      nextSentimentLabel = toSentimentLabel(dto.sentimentLabel);
      if (dto.status === undefined && nextStatus !== FindingStatusEnum.noise) {
        nextStatus = toFindingStatusEnum(
          fromSentimentLabelToStatus(
            nextSentimentLabel as 'pain' | 'workaround' | 'positive' | null
          )
        );
      }
    } else if (dto.status !== undefined) {
      if (
        nextStatus === FindingStatusEnum.pain ||
        nextStatus === FindingStatusEnum.workaround ||
        nextStatus === FindingStatusEnum.positive
      ) {
        nextSentimentLabel = toSentimentLabel(fromFindingStatusEnum(nextStatus));
      } else if (nextStatus === FindingStatusEnum.raw) {
        nextSentimentLabel = null;
      }
    }

    // Changing sentiment label NEVER auto-includes finding into active analysis.
    const nextIncluded =
      nextStatus === FindingStatusEnum.noise
        ? false
        : dto.isIncludedInAnalysis !== undefined
        ? Boolean(dto.isIncludedInAnalysis)
        : Boolean(existing.isIncludedInAnalysis);

    const updated = await this.prisma.finding.update({
      where: { id: existing.id },
      data: {
        quote: dto.quote,
        status: nextStatus,
        sentimentLabel: nextSentimentLabel,
        isIncludedInAnalysis: nextIncluded,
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

    const includedChanged =
      Boolean(existing.isIncludedInAnalysis) !== nextIncluded;
    const sentimentChangedWhileIncluded =
      nextIncluded &&
      (existing.status !== nextStatus ||
        (existing.sentimentLabel ?? null) !== nextSentimentLabel);

    let reclusterQueued = false;
    if (includedChanged || sentimentChangedWhileIncluded) {
      const queued = await this.pruneExcludedFromClustersAndTriggerRecluster({
        versionId: existing.versionId,
        userId,
        projectId: owned.projectId,
        excludedCodes: !nextIncluded ? [existing.code] : [],
        triggerRecluster: true,
      });
      reclusterQueued = Boolean(queued);
    }

    await this.events.emitWorkspaceEvent({
      type: 'finding-updated',
      ownerId: userId,
      projectId: owned.projectId,
      versionId: existing.versionId,
    });

    return {
      ...updated,
      reclusterQueued,
    };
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

    if (existing.isIncludedInAnalysis) {
      await this.pruneExcludedFromClustersAndTriggerRecluster({
        versionId: existing.versionId,
        userId,
        projectId: owned.projectId,
        excludedCodes: [existing.code],
        triggerRecluster: true,
      });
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
    statusLabel: string,
    isIncludedInAnalysis?: boolean
  ) {
    const owned = await this.ownership.assertVersionOwner(versionId, userId);

    const nextStatus = toFindingStatusEnum(statusLabel);
    const affectedRows = await this.prisma.finding.findMany({
      where: {
        versionId,
        OR: [{ code: { in: findingIds } }, { id: { in: findingIds } }],
      },
      select: { id: true, code: true, isIncludedInAnalysis: true },
    });

    const data: Prisma.FindingUpdateManyMutationInput = {
      status: nextStatus,
    };
    if (
      nextStatus === FindingStatusEnum.pain ||
      nextStatus === FindingStatusEnum.workaround ||
      nextStatus === FindingStatusEnum.positive
    ) {
      data.sentimentLabel = toSentimentLabel(statusLabel);
    } else if (nextStatus === FindingStatusEnum.raw) {
      data.sentimentLabel = null;
    }

    if (nextStatus === FindingStatusEnum.noise) {
      data.isIncludedInAnalysis = false;
    } else if (isIncludedInAnalysis !== undefined) {
      data.isIncludedInAnalysis = Boolean(isIncludedInAnalysis);
    }

    const res = await this.prisma.finding.updateMany({
      where: {
        versionId,
        id: { in: affectedRows.map((r) => r.id) },
      },
      data,
    });

    const previouslyIncludedCodes = affectedRows
      .filter((r) => r.isIncludedInAnalysis)
      .map((r) => r.code);
    const excludedCodes =
      nextStatus === FindingStatusEnum.noise || isIncludedInAnalysis === false
        ? previouslyIncludedCodes
        : [];
    const shouldRecluster =
      excludedCodes.length > 0 ||
      Boolean(isIncludedInAnalysis) ||
      previouslyIncludedCodes.length > 0;

    let queued: unknown = null;
    if (shouldRecluster) {
      queued = await this.pruneExcludedFromClustersAndTriggerRecluster({
        versionId,
        userId,
        projectId: owned.projectId,
        excludedCodes,
        triggerRecluster: true,
      });
    }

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
      reclusterQueued: Boolean(queued),
    };
  }

  async bulkUpdateAnalysis(
    versionId: string,
    userId: string,
    findingIds: string[],
    isIncludedInAnalysis: boolean
  ) {
    const owned = await this.ownership.assertVersionOwner(versionId, userId);

    const matched = await this.prisma.finding.findMany({
      where: {
        versionId,
        OR: [{ code: { in: findingIds } }, { id: { in: findingIds } }],
      },
      select: {
        id: true,
        code: true,
        status: true,
        sentimentLabel: true,
        isIncludedInAnalysis: true,
      },
    });

    if (matched.length === 0) {
      return {
        versionId,
        isIncludedInAnalysis,
        updatedCount: 0,
        reclusterQueued: false,
      };
    }

    let updatedCount = 0;
    if (isIncludedInAnalysis) {
      const normalIds = matched
        .filter((r) => r.status !== FindingStatusEnum.noise)
        .map((r) => r.id);
      if (normalIds.length > 0) {
        const res = await this.prisma.finding.updateMany({
          where: { id: { in: normalIds } },
          data: { isIncludedInAnalysis: true },
        });
        updatedCount += res.count;
      }
      const archivedRows = matched.filter(
        (r) => r.status === FindingStatusEnum.noise
      );
      for (const row of archivedRows) {
        const restoredStatus = toFindingStatusEnum(
          fromSentimentLabelToStatus(
            toSentimentLabel(row.sentimentLabel)
          )
        );
        await this.prisma.finding.update({
          where: { id: row.id },
          data: { status: restoredStatus, isIncludedInAnalysis: true },
        });
        updatedCount += 1;
      }
    } else {
      const res = await this.prisma.finding.updateMany({
        where: { id: { in: matched.map((r) => r.id) } },
        data: { isIncludedInAnalysis: false },
      });
      updatedCount = res.count;
    }

    const excludedCodes = !isIncludedInAnalysis
      ? matched.map((r) => r.code)
      : [];
    const queued = await this.pruneExcludedFromClustersAndTriggerRecluster({
      versionId,
      userId,
      projectId: owned.projectId,
      excludedCodes,
      triggerRecluster: true,
    });

    await this.events.emitWorkspaceEvent({
      type: 'finding-updated',
      ownerId: userId,
      projectId: owned.projectId,
      versionId,
    });

    return {
      versionId,
      isIncludedInAnalysis,
      updatedCount,
      reclusterQueued: Boolean(queued),
    };
  }

  async autoTriage(
    versionId: string,
    userId: string,
    input:
      | AutoTriageFindingsDto
      | 'apply_suggestions'
      | 'archive_generic_noise'
      | 'ai_classify'
  ) {
    const dto: AutoTriageFindingsDto =
      typeof input === 'string' ? { mode: input } : input;
    const mode = dto.mode;
    const owned = await this.ownership.assertVersionOwner(versionId, userId);

    const [versionMeta, rawFindings, thresholdRow, settings] = await Promise.all([
      this.prisma.researchVersion.findUnique({
        where: { id: versionId },
        select: { project: { select: { name: true, description: true } } },
      }),
      this.prisma.finding.findMany({
        where: { versionId, status: FindingStatusEnum.raw },
        select: {
          id: true,
          code: true,
          quote: true,
          author: true,
          source: true,
          sentimentLabel: true,
          score: true,
          suggestedStatus: true,
          suggestionConfidence: true,
          suggestionReason: true,
          isIncludedInAnalysis: true,
          isDirectTag: true,
        },
        orderBy: [{ score: 'desc' }, { createdAt: 'desc' }],
      }),
      this.prisma.thresholdConfig.findUnique({ where: { userId } }),
      this.prisma.workspaceSetting.findUnique({ where: { userId } }),
    ]);
    const projectName = versionMeta?.project?.name || '';
    const projectDescription = versionMeta?.project?.description || '';

    const noiseKeywords = Array.isArray(thresholdRow?.noiseKeywords)
      ? (thresholdRow?.noiseKeywords as string[])
      : [];

    if (mode === 'ai_classify' && dto.providerMode === 'local') {
      throw new BadRequestException(
        'Labeli Otomatis AI (LLM) membutuhkan LLM Eksternal. Untuk penyaringan cepat tanpa token, gunakan "Saring Noise, CS & Spam (Instan)".'
      );
    }

    const effectiveOverride: AiExecutionOverrideMode | undefined =
      mode === 'ai_classify' ? 'external' : dto.providerMode;
    const resolvedConfig = this.aiOrchestrator.resolveConfig(
      settings,
      effectiveOverride ? { providerMode: effectiveOverride } : undefined
    );
    if (
      (mode === 'ai_classify' || dto.providerMode === 'external') &&
      !this.llmClient.canCallProvider(resolvedConfig.runtimeConfig)
    ) {
      throw new BadRequestException(
        'LLM Eksternal belum dikonfigurasi. Buka Pengaturan > Mesin AI untuk mengisi API Key atau Endpoint sebelum menjalankan Labeli Otomatis AI.'
      );
    }

    if (rawFindings.length === 0) {
      return {
        versionId,
        mode,
        updatedCount: 0,
      };
    }

    let workingFindings = rawFindings;
    let preFilteredNoiseCount = 0;
    if (mode === 'ai_classify' || dto.providerMode === 'external') {
      const projectTokens = extractProjectContextTokens({
        name: projectName,
        description: projectDescription,
      });
      const minThreshold =
        thresholdRow?.enabled !== false && (thresholdRow?.scoreThreshold ?? 0) > 0
          ? thresholdRow?.scoreThreshold ?? 0
          : 0;
      const preFilteredItems: {
        id: string;
        confidence: number;
        reason: string;
      }[] = [];
      const keptFindings: typeof rawFindings = [];
      for (const row of rawFindings) {
        const h = classifyFindingHeuristic({
          quote: row.quote,
          author: row.author,
          source: row.source,
          noiseKeywords,
          projectContext: {
            name: projectName,
            description: projectDescription,
          },
          isDirectTag: row.isDirectTag,
        });
        const combinedText = `${row.quote} ${row.author}`.toLowerCase();
        const matchesProjectContext =
          projectTokens.length === 0 ||
          projectTokens.some((tok) => combinedText.includes(tok));
        const rowScore = row.score ?? 0;
        const isVeryLowScoreOffContext =
          row.source !== 'Play Store' &&
          !row.isDirectTag &&
          projectTokens.length > 0 &&
          !matchesProjectContext &&
          (rowScore <= 0 ||
            (minThreshold > 0 &&
              rowScore < Math.min(2, minThreshold) &&
              h.suggestedStatus === 'Raw / Perlu Triage'));

        if (h.suggestedStatus === 'Noise / Archived' && h.confidence >= 0.85) {
          preFilteredItems.push({
            id: row.id,
            confidence: h.confidence,
            reason: h.reason,
          });
        } else if (isVeryLowScoreOffContext) {
          preFilteredItems.push({
            id: row.id,
            confidence: 0.88,
            reason: `Tidak Relevan: Skor relevansi rendah (${rowScore}) dan tidak menyebut konteks "${projectName || 'project ini'}".`,
          });
        } else {
          keptFindings.push(row);
        }
      }
      if (preFilteredItems.length > 0) {
        const archivedRes = await this.prisma.$transaction(
          preFilteredItems.map((item) =>
            this.prisma.finding.update({
              where: { id: item.id },
              data: {
                status: FindingStatusEnum.noise,
                suggestedStatus: FindingStatusEnum.noise,
                suggestionConfidence: item.confidence,
                suggestionReason: item.reason,
                isIncludedInAnalysis: false,
              },
            })
          )
        );
        preFilteredNoiseCount = archivedRes.length;
        if (preFilteredNoiseCount > 0) {
          await this.events.emitWorkspaceEvent({
            type: 'finding-updated',
            ownerId: userId,
            projectId: owned.projectId,
            versionId,
          });
        }
      }
      workingFindings = keptFindings;
      if (workingFindings.length === 0) {
        return {
          versionId,
          mode,
          updatedCount: preFilteredNoiseCount,
        };
      }
    }

    const totalBatches = Math.max(
      1,
      Math.ceil(workingFindings.length / AI_TRIAGE_BATCH_SIZE)
    );
    const lang = settings?.synthesisLanguage === 'en' ? 'en' : 'id';
    const useExternalAi =
      (mode === 'ai_classify' || dto.providerMode === 'external') &&
      resolvedConfig.mode === 'cloud_token';
    const activeProviderName = useExternalAi
      ? resolvedConfig.runtimeConfig.llmProvider
      : 'local_heuristic';
    const activeModelName = useExternalAi
      ? resolvedConfig.model
      : 'signal-local-heuristic-v1';

    const runAutoTriagePipeline = async (
      signal?: AbortSignal,
      updateProgress?: (patch: Partial<AiBulkJobStateDto>) => Promise<void>
    ) => {
      let updatedCount = 0;
      const archivedExcludedCodes: string[] = [];
      const rowById = new Map(workingFindings.map((r) => [r.id, r]));

      await this.aiOrchestrator.classifyFindingsBatch({
        items: workingFindings,
        mode,
        noiseKeywords,
        projectContext: {
          title: projectName,
          description: projectDescription,
        },
        config:
          mode === 'ai_classify' || dto.providerMode === 'external'
            ? resolvedConfig
            : undefined,
        lang,
        signal,
        onStageChange: async (evt) => {
          await updateProgress?.({
            stage: evt.stage,
            currentBatch: evt.currentBatch,
            totalBatches: evt.totalBatches,
            processedItems: evt.processedItems,
            totalItems: evt.totalItems,
            retryAttempt: evt.retryAttempt,
            maxRetryAttempts: evt.maxRetryAttempts,
            modelName: evt.modelName || activeModelName,
            message: evt.message,
          });
        },
        onBatchComplete: async (batch) => {
          if (signal?.aborted) {
            return;
          }
          const updatedCodesInBatch: string[] = [];
          for (const d of batch.decisions) {
            updatedCodesInBatch.push(d.code);
            const orig = rowById.get(d.id);
            if (
              d.targetStatus === FindingStatusEnum.noise &&
              orig?.isIncludedInAnalysis
            ) {
              archivedExcludedCodes.push(d.code);
            }
          }

          let batchUpdated = 0;
          if (batch.decisions.length > 0) {
            const persistedRows = await this.prisma.$transaction(
              batch.decisions.map((d) => {
                const nextSentiment = toSentimentLabel(
                  fromFindingStatusEnum(d.targetStatus)
                );
                return this.prisma.finding.update({
                  where: { id: d.id },
                  data: {
                    status: d.targetStatus,
                    suggestedStatus: d.targetStatus,
                    ...(d.reason ? { suggestionReason: d.reason } : {}),
                    ...(nextSentiment ? { sentimentLabel: nextSentiment } : {}),
                    ...(d.targetStatus === FindingStatusEnum.noise
                      ? { isIncludedInAnalysis: false }
                      : {}),
                  },
                });
              })
            );
            batchUpdated = persistedRows.length;
          }
          updatedCount += batchUpdated;

          if (batchUpdated > 0) {
            await this.events.emitWorkspaceEvent({
              type: 'finding-updated',
              ownerId: userId,
              projectId: owned.projectId,
              versionId,
            });
          }

          const remainingQueuedCodes = workingFindings
            .slice((batch.batchIndex + 1) * AI_TRIAGE_BATCH_SIZE)
            .map((r) => r.code);

          await updateProgress?.({
            stage:
              batch.batchIndex + 1 >= batch.totalBatches ? 'saving' : 'preparing',
            processedItems: batch.processedItems,
            totalItems: batch.totalItems,
            completedBatches: batch.batchIndex + 1,
            currentBatch: Math.min(batch.totalBatches, batch.batchIndex + 2),
            totalBatches: batch.totalBatches,
            retryAttempt: 0,
            modelName: activeModelName,
            queuedItemIds: remainingQueuedCodes,
            recentlyUpdatedItemIds: updatedCodesInBatch,
            message: `Tersimpan Batch ${batch.batchIndex + 1}/${batch.totalBatches} (${batch.processedItems}/${batch.totalItems} temuan)...`,
          });
        },
      });

      if (archivedExcludedCodes.length > 0) {
        await this.pruneExcludedFromClustersAndTriggerRecluster({
          versionId,
          userId,
          projectId: owned.projectId,
          excludedCodes: archivedExcludedCodes,
          triggerRecluster: true,
        });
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
        updatedCount: updatedCount + preFilteredNoiseCount,
      };
    };

    if (dto.sync) {
      return runAutoTriagePipeline();
    }

    const preFilterNote =
      preFilteredNoiseCount > 0
        ? ` (${preFilteredNoiseCount} noise/CS/spam disaring instan)`
        : '';

    const job = await this.aiJobs.launchJob({
      ownerId: userId,
      projectId: owned.projectId,
      versionId,
      kind: 'findings_auto_triage',
      totalItems: workingFindings.length,
      totalBatches,
      batchSize: AI_TRIAGE_BATCH_SIZE,
      provider: activeProviderName,
      model: activeModelName,
      modelName: activeModelName,
      isExternal: useExternalAi,
      stage: 'preparing',
      queuedItemIds: workingFindings.map((r) => r.code),
      initialMessage: useExternalAi
        ? `Menunggu respons model ${activeModelName} · Batch 1/${totalBatches} (0/${workingFindings.length} temuan)${preFilterNote}...`
        : `Menjalankan Smart Pre-Filter (${activeModelName}) · Batch 1/${totalBatches} (0/${workingFindings.length} temuan)...`,
      runner: async ({ signal, updateProgress }) => {
        const result = await runAutoTriagePipeline(signal, updateProgress);
        const msg =
          mode === 'archive_generic_noise'
            ? `${result.updatedCount} temuan noise/CS/spam dipindahkan ke Noise`
            : mode === 'ai_classify' || dto.providerMode === 'external'
            ? `${result.updatedCount} temuan berhasil diproses oleh Smart Pre-Filter & LLM Eksternal${preFilterNote}`
            : `${result.updatedCount} temuan disaring oleh Smart Pre-Filter`;
        return {
          message: msg,
          result,
        };
      },
    });

    return {
      versionId,
      mode,
      updatedCount: 0,
      jobId: job.jobId,
      job,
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
        sentimentLabel:
          row.sentimentLabel === 'pain' ||
          row.sentimentLabel === 'workaround' ||
          row.sentimentLabel === 'positive'
            ? row.sentimentLabel
            : toSentimentLabel(fromFindingStatusEnum(row.status)),
        isIncludedInAnalysis: Boolean(row.isIncludedInAnalysis),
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
