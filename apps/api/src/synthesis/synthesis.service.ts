import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import {
  DiscussionMessageTypeEnum,
  DiscussionSenderEnum,
  FindingStatusEnum,
  Prisma,
} from '@prisma/client';
import {
  AiBulkJobStateDto,
  AutoPopulateEmpathyMapResponseDto,
  classifyFindingHeuristic,
  ClusteringScope,
  isValidEmpathyQuadrant,
  parseSynthesisImportPayload,
  SynthesisImportSummaryDto,
} from '@signal/shared';
import { createHash } from 'crypto';
import { AiBackgroundJobService } from '../ai/ai-background-job.service';
import {
  AI_BATCH_SIZE,
  AiOrchestratorService,
  EmpathyClassificationResult,
  isTutorialOrPromoContent,
} from '../ai/ai-orchestrator.service';
import {
  isLlmCancelledError,
  LlmClientService,
} from '../ai/llm-client.service';
import {
  toFindingStatusEnum,
  toMoscowCategoryEnum,
} from '../common/mappers';
import { decryptSecret } from '../common/secret-crypto';
import { EventsService } from '../events/events.service';
import { OwnershipService } from '../prisma/ownership.service';
import { PrismaService } from '../prisma/prisma.service';
import { WorkerBridgeService } from '../queues/worker-bridge.service';
import {
  AutoPopulateEmpathyMapDto,
  CreateManualClusterDto,
  ExtractSynthesisDto,
  RunLocalClusteringDto,
  UpdateClusterDto,
} from './synthesis.dto';

interface LlmExtractedPointsPayload {
  problemBrief?: {
    problemStatement?: string;
    impactMatrix?: {
      reach?: number;
      severity?: number;
      virality?: number;
    };
  };
  points?: {
    title?: string;
    description?: string;
    suggestedMoscow?: string;
    evidenceIds?: string[];
  }[];
}

function clampScore(val: unknown, fallback: number): number {
  const n = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(10, Math.max(1, Math.round(n)));
}

function normalizeMoscowLabel(val?: string): string {
  const s = (val || '').toLowerCase();
  if (s.includes('must')) return 'Must-Have';
  if (s.includes('should')) return 'Should-Have';
  if (s.includes('could')) return 'Could-Have';
  if (s.includes('won') || s.includes('wont')) return "Won't-Have";
  return 'Should-Have';
}

function getCurrentMonthStart(): Date {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
}

@Injectable()
export class SynthesisService {
  private readonly logger = new Logger(SynthesisService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly workerBridge: WorkerBridgeService,
    private readonly llmClient: LlmClientService,
    private readonly aiOrchestrator: AiOrchestratorService,
    private readonly aiJobs: AiBackgroundJobService,
    private readonly ownership: OwnershipService,
    private readonly events: EventsService
  ) {}

  async runLocalClustering(
    versionId: string,
    userId: string,
    dto?: RunLocalClusteringDto
  ) {
    const owned = await this.ownership.assertVersionOwner(versionId, userId);
    const version = await this.prisma.researchVersion.findUnique({
      where: { id: versionId },
      include: { findings: true },
    });
    if (!version) {
      throw new NotFoundException(`Versi ${versionId} tidak ditemukan.`);
    }

    const threshold =
      dto?.similarityThreshold !== undefined
        ? Math.min(0.75, Math.max(0.4, Number(dto.similarityThreshold)))
        : undefined;
    const scope: ClusteringScope = dto?.scope || 'valid_only';

    if (threshold !== undefined) {
      await this.prisma.workspaceSetting
        .updateMany({
          where: { userId },
          data: { clusteringSimilarityThreshold: threshold },
        })
        .catch(() => undefined);
    }

    await this.prisma.researchVersion.update({
      where: { id: versionId },
      data: { isAiStale: true },
    });

    const queued = await this.workerBridge.enqueueLocalClustering(versionId, {
      similarityThreshold: threshold,
      scope,
    });
    if (queued) {
      return {
        versionId,
        queued: true,
        jobId: queued.jobId,
      };
    }

    // Offline / fallback clustering: ONLY process findings mapped to Empathy Map & included in analysis
    const eligibleFindings = version.findings.filter(
      (f) =>
        Boolean(f.isIncludedInAnalysis) &&
        f.status !== FindingStatusEnum.noise &&
        isValidEmpathyQuadrant(f.empathyQuadrant)
    );
    const activeCodes = new Set(eligibleFindings.map((f) => f.code));

    const manualClusters = await this.prisma.cluster.findMany({
      where: { versionId, isManual: true },
    });
    for (const mc of manualClusters) {
      const currentIds = Array.isArray(mc.findingIds)
        ? (mc.findingIds as string[])
        : [];
      const prunedIds = currentIds.filter((code) => activeCodes.has(code));
      if (prunedIds.length !== currentIds.length) {
        await this.prisma.cluster
          .update({
            where: { id: mc.id },
            data: {
              findingIds: prunedIds as Prisma.InputJsonValue,
              frequency: prunedIds.length,
            },
          })
          .catch(() => undefined);
      }
    }

    const groups = new Map<string, { lane: 'pain' | 'workaround' | 'positive'; ids: string[] }>();
    for (const f of eligibleFindings) {
      const h = classifyFindingHeuristic({
        quote: f.quote,
        author: f.author,
        source: f.source,
      });
      const lane: 'pain' | 'workaround' | 'positive' =
        f.sentimentLabel === 'positive' || f.status === FindingStatusEnum.positive
          ? 'positive'
          : f.sentimentLabel === 'workaround' ||
            f.status === FindingStatusEnum.workaround
          ? 'workaround'
          : f.sentimentLabel === 'pain' || f.status === FindingStatusEnum.pain
          ? 'pain'
          : h.lane === 'positive'
          ? 'positive'
          : h.lane === 'workaround'
          ? 'workaround'
          : 'pain';

      const prefix =
        lane === 'positive'
          ? 'Apresiasi'
          : lane === 'workaround'
          ? 'Workaround & Saran'
          : 'Kendala';
      const labels = Array.isArray(f.labels) ? (f.labels as string[]) : [];
      const topic = labels[0] || f.keywordLabel || 'Topik Umum';
      const theme = topic.startsWith(prefix) ? topic : `${prefix}: ${topic}`;
      const existing = groups.get(`${lane}:${theme}`) || { lane, ids: [] };
      existing.ids.push(f.code);
      groups.set(`${lane}:${theme}`, existing);
    }

    await this.prisma.cluster.deleteMany({
      where: { versionId, isManual: false },
    });

    const created = [];
    for (const [key, entry] of groups.entries()) {
      const theme = key.slice(key.indexOf(':') + 1);
      const row = await this.prisma.cluster.create({
        data: {
          versionId,
          theme,
          description: `${entry.ids.length} temuan pada kelompok ${theme}`,
          findingIds: entry.ids as Prisma.InputJsonValue,
          frequency: entry.ids.length,
          selected: entry.lane !== 'positive',
          isManual: false,
        },
      });
      created.push(row);
    }

    await this.prisma.researchVersion.update({
      where: { id: versionId },
      data: { isAiStale: false },
    });

    await this.events.emitWorkspaceEvent({
      type: 'cluster-updated',
      ownerId: userId,
      projectId: owned.projectId,
      versionId,
    });

    return {
      mode: 'local-0-token',
      tokensUsed: 0,
      clusters: created,
    };
  }

  async triageCluster(
    clusterId: string,
    userId: string,
    statusLabel: string
  ) {
    const owned = await this.ownership.assertClusterOwner(clusterId, userId);
    const cluster = await this.prisma.cluster.findUnique({
      where: { id: clusterId },
    });
    if (!cluster) {
      throw new NotFoundException(`Cluster ${clusterId} tidak ditemukan.`);
    }
    const targetCodes = Array.isArray(cluster.findingIds)
      ? (cluster.findingIds as string[])
      : [];
    const targetStatus = toFindingStatusEnum(statusLabel);

    let updatedCount = 0;
    if (targetCodes.length > 0) {
      const updateData: Prisma.FindingUpdateManyMutationInput = {
        status: targetStatus,
      };
      if (
        targetStatus === FindingStatusEnum.pain ||
        targetStatus === FindingStatusEnum.workaround ||
        targetStatus === FindingStatusEnum.positive
      ) {
        updateData.sentimentLabel =
          targetStatus === FindingStatusEnum.pain
            ? 'pain'
            : targetStatus === FindingStatusEnum.workaround
            ? 'workaround'
            : 'positive';
      } else if (targetStatus === FindingStatusEnum.raw) {
        updateData.sentimentLabel = null;
      } else if (targetStatus === FindingStatusEnum.noise) {
        updateData.isIncludedInAnalysis = false;
      }
      const res = await this.prisma.finding.updateMany({
        where: {
          versionId: cluster.versionId,
          OR: [{ code: { in: targetCodes } }, { id: { in: targetCodes } }],
        },
        data: updateData,
      });
      updatedCount = res.count;
    }

    if (targetStatus === FindingStatusEnum.noise) {
      await this.prisma.cluster
        .delete({ where: { id: clusterId } })
        .catch(() => undefined);
      await this.workerBridge
        .enqueueDebouncedClustering(cluster.versionId, 2000)
        .catch(() => undefined);
    } else if (targetStatus === FindingStatusEnum.positive) {
      await this.prisma.cluster
        .update({ where: { id: clusterId }, data: { selected: false } })
        .catch(() => undefined);
    }

    await this.prisma.researchVersion
      .update({
        where: { id: cluster.versionId },
        data: { isAiStale: true },
      })
      .catch(() => undefined);

    await this.events.emitWorkspaceEvent({
      type: 'cluster-updated',
      ownerId: userId,
      projectId: owned.projectId,
      versionId: cluster.versionId,
    });

    return {
      clusterId,
      versionId: cluster.versionId,
      status: statusLabel,
      updatedCount,
    };
  }

  async createManualCluster(
    versionId: string,
    userId: string,
    dto: CreateManualClusterDto
  ) {
    const owned = await this.ownership.assertVersionOwner(versionId, userId);
    const requestedIds = Array.isArray(dto.findingIds)
      ? Array.from(
          new Set(
            dto.findingIds
              .map((id) => String(id).trim())
              .filter(Boolean)
          )
        )
      : [];

    const validVersionFindings =
      requestedIds.length > 0
        ? await this.prisma.finding.findMany({
            where: {
              versionId,
              OR: [{ code: { in: requestedIds } }, { id: { in: requestedIds } }],
              status: { not: FindingStatusEnum.noise },
            },
            select: { id: true, code: true, isIncludedInAnalysis: true },
          })
        : [];
    const byKey = new Map<string, string>();
    for (const f of validVersionFindings) {
      byKey.set(f.code, f.code);
      byKey.set(f.id, f.code);
    }
    const ids = Array.from(
      new Set(
        requestedIds
          .map((id) => byKey.get(id))
          .filter((code): code is string => Boolean(code))
      )
    );

    const toIncludeCodes = validVersionFindings
      .filter((f) => !f.isIncludedInAnalysis)
      .map((f) => f.code);
    if (toIncludeCodes.length > 0) {
      await this.prisma.finding.updateMany({
        where: { versionId, code: { in: toIncludeCodes } },
        data: { isIncludedInAnalysis: true },
      });
    }

    const created = await this.prisma.cluster.create({
      data: {
        versionId,
        theme: dto.theme.trim(),
        description:
          dto.description?.trim() ||
          'Cluster masalah manual yang disusun peneliti.',
        findingIds: ids as Prisma.InputJsonValue,
        frequency: ids.length,
        selected: true,
        isManual: true,
      },
    });
    await this.events.emitWorkspaceEvent({
      type: 'cluster-updated',
      ownerId: userId,
      projectId: owned.projectId,
      versionId,
    });
    return created;
  }

  async updateCluster(id: string, userId: string, dto: UpdateClusterDto) {
    const owned = await this.ownership.assertClusterOwner(id, userId);
    let nextFindingIds: string[] | undefined;

    if (Array.isArray(dto.findingIds)) {
      const requestedIds = Array.from(
        new Set(
          dto.findingIds.map((fid) => String(fid).trim()).filter(Boolean)
        )
      );
      const validVersionFindings =
        requestedIds.length > 0
          ? await this.prisma.finding.findMany({
              where: {
                versionId: owned.versionId,
                OR: [{ code: { in: requestedIds } }, { id: { in: requestedIds } }],
                status: { not: FindingStatusEnum.noise },
              },
              select: { id: true, code: true, isIncludedInAnalysis: true },
            })
          : [];
      const byKey = new Map<string, string>();
      for (const f of validVersionFindings) {
        byKey.set(f.code, f.code);
        byKey.set(f.id, f.code);
      }
      nextFindingIds = Array.from(
        new Set(
          requestedIds
            .map((fid) => byKey.get(fid))
            .filter((code): code is string => Boolean(code))
        )
      );

      const toIncludeCodes = validVersionFindings
        .filter((f) => !f.isIncludedInAnalysis)
        .map((f) => f.code);
      if (toIncludeCodes.length > 0) {
        await this.prisma.finding.updateMany({
          where: {
            versionId: owned.versionId,
            code: { in: toIncludeCodes },
          },
          data: { isIncludedInAnalysis: true },
        });
      }
    }

    const updated = await this.prisma.cluster.update({
      where: { id },
      data: {
        ...(dto.selected !== undefined ? { selected: dto.selected } : {}),
        ...(dto.theme !== undefined ? { theme: dto.theme } : {}),
        ...(dto.description !== undefined ? { description: dto.description } : {}),
        ...(nextFindingIds !== undefined
          ? {
              findingIds: nextFindingIds as Prisma.InputJsonValue,
              frequency: nextFindingIds.length,
            }
          : {}),
      },
    });
    await this.events.emitWorkspaceEvent({
      type: 'cluster-updated',
      ownerId: userId,
      projectId: owned.projectId,
      versionId: owned.versionId,
    });
    return updated;
  }

  async deleteCluster(id: string, userId: string) {
    const owned = await this.ownership.assertClusterOwner(id, userId);
    await this.prisma.cluster.delete({ where: { id } });
    await this.events.emitWorkspaceEvent({
      type: 'cluster-updated',
      ownerId: userId,
      projectId: owned.projectId,
      versionId: owned.versionId,
    });
    return { deleted: true, id };
  }

  async extractAndSynthesize(
    versionId: string,
    userId: string,
    dto: ExtractSynthesisDto
  ) {
    const owned = await this.ownership.assertVersionOwner(versionId, userId);
    const version = await this.prisma.researchVersion.findUnique({
      where: { id: versionId },
      include: { clusters: true, findings: true },
    });
    if (!version) {
      throw new NotFoundException(`Versi ${versionId} tidak ditemukan.`);
    }

    const settings = await this.prisma.workspaceSetting.findUnique({
      where: { userId },
    });

    if (settings?.strictZeroAI && !dto.providerMode) {
      throw new ForbiddenException(
        'Strict 0% AI Mode sedang aktif. Matikan di Pengaturan Workspace > AI Engine & Routing untuk menjalankan sintesis AI.'
      );
    }

    const monthStart = getCurrentMonthStart();
    const [aggTokens, monthVersions] = await Promise.all([
      this.prisma.discussionMessage.aggregate({
        where: {
          createdAt: { gte: monthStart },
          point: { version: { project: { ownerId: userId } } },
        },
        _sum: { tokensUsed: true },
      }),
      this.prisma.researchVersion.findMany({
        where: {
          updatedAt: { gte: monthStart },
          project: { ownerId: userId },
        },
        select: { brief: true },
      }),
    ]);
    const synthesisTokensThisMonth = monthVersions.reduce((sum, v) => {
      const b = v.brief as { tokensUsed?: number } | null;
      return sum + (typeof b?.tokensUsed === 'number' ? b.tokensUsed : 0);
    }, 0);
    const usedTokens = (aggTokens._sum.tokensUsed ?? 0) + synthesisTokensThisMonth;

    const enforceTokenBudget =
      process.env.SIGNAL_ENFORCE_TOKEN_BUDGET === 'true' &&
      Boolean(settings?.blockOnQuotaFull);
    if (
      enforceTokenBudget &&
      usedTokens >= (settings?.monthlyTokenCap ?? 20000)
    ) {
      throw new BadRequestException(
        'Kuota token bulanan sudah mencapai batas 100%. Sesuaikan konfigurasi token atau aktifkan Mode Lokal Penuh.'
      );
    }

    const empathyMappedFindings = version.findings.filter(
      (f) =>
        Boolean(f.isIncludedInAnalysis) &&
        f.status !== FindingStatusEnum.noise &&
        isValidEmpathyQuadrant(f.empathyQuadrant)
    );
    const empathyMappedCodes = new Set(
      empathyMappedFindings.map((f) => f.code)
    );

    if (empathyMappedFindings.length === 0) {
      throw new BadRequestException(
        'Empathy Map belum terisi. Petakan minimal 1 kutipan ke kuadran Says, Thinks, Feels, atau Does di tab Empathy Map sebelum menjalankan Generate Sintesis AI.'
      );
    }

    let selectedClusters =
      dto.clusterIds && dto.clusterIds.length > 0
        ? version.clusters.filter((c) => dto.clusterIds!.includes(c.id))
        : version.clusters.filter((c) => c.selected);

    if (selectedClusters.length === 0 && version.clusters.length > 0) {
      selectedClusters = version.clusters;
    }

    // Keep only clusters that still hold at least 1 Empathy Map mapped finding
    selectedClusters = selectedClusters.filter((c) => {
      const ids = Array.isArray(c.findingIds) ? (c.findingIds as string[]) : [];
      return ids.some((id) => empathyMappedCodes.has(id));
    });

    if (selectedClusters.length === 0) {
      const eligible = empathyMappedFindings;

      if (eligible.length === 0) {
        throw new BadRequestException(
          'Empathy Map belum terisi. Petakan minimal 1 kutipan ke kuadran Says, Thinks, Feels, atau Does di tab Empathy Map sebelum menjalankan Generate Sintesis AI.'
        );
      }

      const groups = new Map<
        string,
        { lane: 'pain' | 'workaround' | 'positive'; ids: string[] }
      >();
      for (const f of eligible) {
        const h = classifyFindingHeuristic({
          quote: f.quote,
          author: f.author,
          source: f.source,
        });
        const lane: 'pain' | 'workaround' | 'positive' =
          f.sentimentLabel === 'positive' || f.status === FindingStatusEnum.positive
            ? 'positive'
            : f.sentimentLabel === 'workaround' ||
              f.status === FindingStatusEnum.workaround
            ? 'workaround'
            : f.sentimentLabel === 'pain' || f.status === FindingStatusEnum.pain
            ? 'pain'
            : h.lane === 'positive'
            ? 'positive'
            : h.lane === 'workaround'
            ? 'workaround'
            : 'pain';
        const prefix =
          lane === 'positive'
            ? 'Apresiasi'
            : lane === 'workaround'
            ? 'Workaround & Saran'
            : 'Kendala';
        const labels = Array.isArray(f.labels) ? (f.labels as string[]) : [];
        const topic = labels[0] || f.keywordLabel || 'Topik Umum';
        const theme = topic.startsWith(prefix) ? topic : `${prefix}: ${topic}`;
        const existing = groups.get(`${lane}:${theme}`) || { lane, ids: [] };
        existing.ids.push(f.code);
        groups.set(`${lane}:${theme}`, existing);
      }

      const autoCreated = [];
      for (const [key, entry] of groups.entries()) {
        const theme = key.slice(key.indexOf(':') + 1);
        const row = await this.prisma.cluster.create({
          data: {
            versionId,
            theme,
            description: `${entry.ids.length} temuan pada kelompok ${theme}`,
            findingIds: entry.ids as Prisma.InputJsonValue,
            frequency: entry.ids.length,
            selected: true,
            isManual: false,
          },
        });
        autoCreated.push(row);
      }
      selectedClusters = autoCreated;
    }

    if (dto.providerMode === 'local') {
      throw new BadRequestException(
        'Generate Sintesis AI & prioritas MoSCoW membutuhkan LLM Eksternal. Silakan atur API Key atau Endpoint di Pengaturan > Mesin AI.'
      );
    }

    const lang = settings?.synthesisLanguage === 'en' ? 'en' : 'id';
    const resolvedConfig = this.aiOrchestrator.resolveConfig(settings, {
      providerMode: 'external',
    });
    const provider = resolvedConfig.cloudVendor;
    const modelName = resolvedConfig.model;

    if (!this.llmClient.canCallProvider(resolvedConfig.runtimeConfig)) {
      throw new BadRequestException(
        resolvedConfig.cloudVendor === 'custom'
          ? 'Endpoint Base URL LLM Eksternal belum diisi. Buka Pengaturan > Mesin AI untuk melengkapi konfigurasi.'
          : 'LLM Eksternal belum dikonfigurasi. Buka Pengaturan > Mesin AI untuk mengisi API Key atau Endpoint.'
      );
    }

    const cacheKey = createHash('sha256')
      .update(
        JSON.stringify({
          versionId,
          clusters: selectedClusters
            .map((c) => ({
              id: c.id,
              theme: c.theme,
              findingIds: Array.isArray(c.findingIds)
                ? [...(c.findingIds as string[])].sort()
                : [],
            }))
            .sort((a, b) => a.id.localeCompare(b.id)),
          empathyMap: empathyMappedFindings
            .map((f) => `${f.code}:${f.empathyQuadrant}`)
            .sort(),
          objective: dto.objective || '',
          extraContext: dto.extraContext || '',
          lang,
          aiMode: resolvedConfig.mode,
          provider,
          modelName,
        })
      )
      .digest('hex');

    if (settings?.enableCache) {
      const cached = await this.prisma.aiInsightCache.findUnique({
        where: {
          userId_cacheKey: { userId, cacheKey },
        },
      });
      if (cached && cached.expiresAt > new Date()) {
        const cachedPayload = cached.payload as {
          brief?: Record<string, unknown>;
          points?: {
            title?: string;
            description?: string;
            suggestedMoscow?: string;
            evidenceIds?: string[];
          }[];
        };
        if (cachedPayload?.brief) {
          const cachedThemes =
            Array.isArray(cachedPayload.brief.clusterThemes) &&
            cachedPayload.brief.clusterThemes.length > 0
              ? cachedPayload.brief.clusterThemes
              : Array.isArray(cachedPayload.points) &&
                cachedPayload.points.length > 0
              ? cachedPayload.points
                  .map((pt) => pt.title?.trim() || '')
                  .filter(Boolean)
              : selectedClusters.map((c) => c.theme).filter(Boolean);
          await this.prisma.researchVersion.update({
            where: { id: versionId },
            data: {
              isAiStale: false,
              brief: {
                ...cachedPayload.brief,
                clusterThemes: cachedThemes,
                cached: true,
                tokensUsed: 0,
              } as Prisma.InputJsonValue,
            },
          });
        }
        if (Array.isArray(cachedPayload?.points) && cachedPayload.points.length > 0) {
          const validPoints = cachedPayload.points
            .filter((pt) => Boolean(pt.title?.trim()))
            .map((pt) => ({
              title: pt.title!.trim(),
              description: (pt.description || '').trim(),
              suggestedMoscow: normalizeMoscowLabel(pt.suggestedMoscow),
              evidenceIds: Array.isArray(pt.evidenceIds) ? pt.evidenceIds : [],
            }));
          await this.persistExtractedPoints(versionId, validPoints);
        }
        await this.prisma.workspaceSetting.update({
          where: { userId },
          data: { cacheHits: { increment: 1 } },
        });
        await this.events.emitWorkspaceEvent({
          type: 'cluster-updated',
          ownerId: userId,
          projectId: owned.projectId,
          versionId,
        });
        return {
          ...(cached.payload as Record<string, unknown>),
          cached: true,
          tokensUsed: 0,
        };
      }
    }

    const isUnlimitedQuotes =
      resolvedConfig.mode === 'local_heuristic' ||
      resolvedConfig.maxQuotesPerRun === 0;
    const maxQuotes = isUnlimitedQuotes
      ? Number.MAX_SAFE_INTEGER
      : resolvedConfig.maxQuotesPerRun;
    const findingByCode = new Map(
      empathyMappedFindings.map((f) => [f.code, f])
    );

    let quoteBudget = maxQuotes;
    const clustersContext = selectedClusters.map((c) => {
      const codes = (
        Array.isArray(c.findingIds) ? (c.findingIds as string[]) : []
      ).filter((code) => empathyMappedCodes.has(code));
      const quotes: {
        id: string;
        quote: string;
        source: string;
        author?: string;
        status?: FindingStatusEnum;
        sentimentLabel?: string | null;
        score?: number | null;
        interactions?: number;
        isDirectTag?: boolean;
        quadrant?: string | null;
        empathyInsight?: string | null;
      }[] = [];
      for (const code of codes) {
        if (quoteBudget <= 0) break;
        const found = findingByCode.get(code);
        if (found) {
          quotes.push({
            id: found.code,
            quote: found.quote,
            source: found.source,
            author: found.author,
            status: found.status,
            sentimentLabel: found.sentimentLabel,
            score: found.score,
            interactions: found.interactions,
            isDirectTag: found.isDirectTag,
            quadrant: found.empathyQuadrant ?? null,
            empathyInsight: found.empathyInsight ?? null,
          });
          quoteBudget -= 1;
        }
      }
      return {
        id: c.id,
        theme: c.theme,
        description: c.description,
        findingIds: codes,
        frequency: c.frequency,
        evidenceQuotes: quotes,
      };
    });

    const allValidCodesList = Array.from(
      new Set(
        selectedClusters.flatMap((c) =>
          Array.isArray(c.findingIds) ? (c.findingIds as string[]) : []
        )
      )
    );
    const allValidCodes = new Set(allValidCodesList);

    const totalItems = Math.max(
      1,
      clustersContext.reduce(
        (acc, c) => acc + Math.max(1, c.evidenceQuotes.length),
        0
      )
    );
    const estimatedTotalBatches = Math.max(
      1,
      Math.ceil(totalItems / AI_BATCH_SIZE)
    );

    const runSynthesisPipeline = async (
      signal?: AbortSignal,
      updateProgress?: (patch: Partial<AiBulkJobStateDto>) => Promise<void>
    ) => {
      await this.clearPendingSynthesisPointsOnce(versionId);

      let synthOut: Awaited<
        ReturnType<AiOrchestratorService['generateSynthesis']>
      >;
      try {
        synthOut = await this.aiOrchestrator.generateSynthesis({
          config: resolvedConfig,
          lang,
          objective: dto.objective,
          extraContext: dto.extraContext,
          clustersContext,
          allValidCodes: allValidCodesList,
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
              modelName: evt.modelName || modelName,
              message: evt.message,
            });
          },
          onBatchComplete: async (batch) => {
            if (signal?.aborted) {
              return;
            }
            const batchPoints = batch.batchPoints.map((pt, idx) => {
              const fallbackCluster =
                selectedClusters[idx % selectedClusters.length];
              const clusterCodes = Array.isArray(fallbackCluster.findingIds)
                ? (fallbackCluster.findingIds as string[])
                : [];
              const verifiedEvidence = Array.isArray(pt.evidenceIds)
                ? pt.evidenceIds
                    .filter((id): id is string => typeof id === 'string')
                    .map((id) => id.trim())
                    .filter((id) => allValidCodes.has(id))
                : [];

              return {
                title: (pt.title || fallbackCluster.theme).trim(),
                description: (
                  pt.description || fallbackCluster.description
                ).trim(),
                suggestedMoscow: normalizeMoscowLabel(pt.suggestedMoscow),
                evidenceIds:
                  verifiedEvidence.length > 0 ? verifiedEvidence : clusterCodes,
              };
            });

            await this.persistExtractedPoints(versionId, batchPoints, {
              preserveExistingPending: true,
            });

            const partialReach = clampScore(
              batch.partialImpactMatrix.reach,
              6
            );
            const partialSeverity = clampScore(
              batch.partialImpactMatrix.severity,
              7
            );
            const partialVirality = clampScore(
              batch.partialImpactMatrix.virality,
              5
            );
            const partialImpactScore = Number(
              ((partialReach + partialSeverity + partialVirality) / 3).toFixed(1)
            );
            const partialImpactLevel =
              partialImpactScore >= 7.5
                ? 'High'
                : partialImpactScore >= 5
                ? 'Medium'
                : 'Low';

            await this.prisma.researchVersion.update({
              where: { id: versionId },
              data: {
                isAiStale: false,
                aiObjective: dto.objective,
                aiExtraContext: dto.extraContext,
                brief: {
                  id: `BRF-${versionId.slice(-6)}`,
                  generatedAt: new Date().toISOString().slice(0, 10),
                  clusterThemes: selectedClusters
                    .map((c) => c.theme)
                    .filter(Boolean),
                  problemStatement:
                    batch.partialProblemStatement ||
                    batchPoints.map((p) => p.title).join('; '),
                  impactScore: partialImpactScore,
                  impactLevel: partialImpactLevel,
                  impactMatrix: {
                    reach: partialReach,
                    severity: partialSeverity,
                    virality: partialVirality,
                  },
                  evidenceIds: Array.from(allValidCodes).slice(0, 12),
                  tokensUsed: batch.tokensUsed,
                  cached: false,
                } as unknown as Prisma.InputJsonValue,
              },
            });

            await this.events.emitWorkspaceEvent({
              type: 'cluster-updated',
              ownerId: userId,
              projectId: owned.projectId,
              versionId,
            });

            await updateProgress?.({
              stage:
                batch.batchIndex + 1 >= batch.totalBatches ? 'saving' : 'preparing',
              processedItems: batch.processedItems,
              totalItems: batch.totalItems,
              completedBatches: batch.batchIndex + 1,
              currentBatch: Math.min(batch.totalBatches, batch.batchIndex + 2),
              totalBatches: batch.totalBatches,
              retryAttempt: 0,
              modelName,
              message: `Tersimpan Sintesis AI Batch ${batch.batchIndex + 1}/${batch.totalBatches} (${batch.processedItems}/${batch.totalItems} temuan)...`,
            });
          },
        });
      } catch (err) {
        if (isLlmCancelledError(err)) {
          throw err;
        }
        const msg = err instanceof Error ? err.message : 'Koneksi ke AI gagal';
        this.logger.warn(`AI synthesis call failed (${provider}): ${msg}`);
        throw new BadRequestException(
          `Gagal menjalankan sintesis AI (${provider}): ${msg}`
        );
      }

      const generatedPoints = synthOut.points.map((pt, idx) => {
        const fallbackCluster =
          selectedClusters[idx % selectedClusters.length];
        const clusterCodes = Array.isArray(fallbackCluster.findingIds)
          ? (fallbackCluster.findingIds as string[])
          : [];
        const verifiedEvidence = Array.isArray(pt.evidenceIds)
          ? pt.evidenceIds
              .filter((id): id is string => typeof id === 'string')
              .map((id) => id.trim())
              .filter((id) => allValidCodes.has(id))
          : [];

        return {
          title: (pt.title || fallbackCluster.theme).trim(),
          description: (pt.description || fallbackCluster.description).trim(),
          suggestedMoscow: normalizeMoscowLabel(pt.suggestedMoscow),
          evidenceIds:
            verifiedEvidence.length > 0 ? verifiedEvidence : clusterCodes,
        };
      });

      const reach = clampScore(synthOut.problemBrief.impactMatrix.reach, 6);
      const severity = clampScore(
        synthOut.problemBrief.impactMatrix.severity,
        7
      );
      const virality = clampScore(
        synthOut.problemBrief.impactMatrix.virality,
        5
      );
      const impactScore = Number(
        ((reach + severity + virality) / 3).toFixed(1)
      );
      const impactLevel =
        impactScore >= 7.5 ? 'High' : impactScore >= 5 ? 'Medium' : 'Low';

      const clusterThemes = Array.from(
        new Set(
          (generatedPoints.length > 0
            ? generatedPoints.map((p) => p.title)
            : selectedClusters.map((c) => c.theme)
          )
            .map((t) => (t || '').trim())
            .filter(Boolean)
        )
      );

      const briefObject = {
        id: `BRF-${versionId.slice(-6)}`,
        generatedAt: new Date().toISOString().slice(0, 10),
        clusterThemes,
        problemStatement:
          synthOut.problemBrief.problemStatement?.trim() ||
          generatedPoints.map((p) => p.title).join('; '),
        impactScore,
        impactLevel,
        impactMatrix: { reach, severity, virality },
        evidenceIds: Array.from(allValidCodes).slice(0, 12),
        tokensUsed: synthOut.tokensUsed,
        cached: false,
      };

      const savedPoints = await this.prisma.extractedPoint.findMany({
        where: { versionId },
        include: { discussions: true },
        orderBy: { createdAt: 'desc' },
      });

      await this.prisma.researchVersion.update({
        where: { id: versionId },
        data: {
          isAiStale: false,
          aiObjective: dto.objective,
          aiExtraContext: dto.extraContext,
          brief: briefObject as unknown as Prisma.InputJsonValue,
        },
      });

      const responsePayload = {
        provider: synthOut.providerLabel,
        model: synthOut.model,
        mode: synthOut.modeLabel,
        cached: false,
        tokensUsed: synthOut.tokensUsed,
        brief: briefObject,
        points: savedPoints,
      };

      if (settings?.enableCache && synthOut.modeLabel !== 'local-heuristic') {
        const ttlDays =
          settings.cacheTtl === '7d' ? 7 : settings.cacheTtl === '30d' ? 30 : 365;
        const expiresAt = new Date(
          Date.now() + ttlDays * 24 * 60 * 60 * 1000
        );
        await this.prisma.aiInsightCache.upsert({
          where: {
            userId_cacheKey: { userId, cacheKey },
          },
          update: {
            payload: responsePayload as unknown as Prisma.InputJsonValue,
            tokensSaved: synthOut.tokensUsed,
            expiresAt,
          },
          create: {
            userId,
            cacheKey,
            payload: responsePayload as unknown as Prisma.InputJsonValue,
            tokensSaved: synthOut.tokensUsed,
            expiresAt,
          },
        });
      }

      await this.events.emitWorkspaceEvent({
        type: 'cluster-updated',
        ownerId: userId,
        projectId: owned.projectId,
        versionId,
      });

      return responsePayload;
    };

    if (dto.sync) {
      return runSynthesisPipeline();
    }

    const isExternalSynthesis = resolvedConfig.mode === 'cloud_token';
    const job = await this.aiJobs.launchJob({
      ownerId: userId,
      projectId: owned.projectId,
      versionId,
      kind: 'synthesis_generate',
      totalItems,
      totalBatches: estimatedTotalBatches,
      batchSize: AI_BATCH_SIZE,
      provider,
      model: modelName,
      modelName,
      isExternal: isExternalSynthesis,
      stage: 'preparing',
      initialMessage: isExternalSynthesis
        ? `Menunggu respons model ${modelName} · Batch 1/${estimatedTotalBatches} (0/${totalItems} temuan)...`
        : `Menyiapkan Sintesis Lokal (${modelName}) · Batch 1/${estimatedTotalBatches} (0/${totalItems} temuan)...`,
      runner: async ({ signal, updateProgress }) => {
        const result = await runSynthesisPipeline(signal, updateProgress);
        return {
          message: `Sintesis AI selesai: ${result.points.length} poin prioritas berhasil diperbarui (${result.tokensUsed} token).`,
          result,
        };
      },
    });

    return {
      queued: true,
      jobId: job.jobId,
      job,
    };
  }

  async autoPopulateEmpathyMap(
    versionId: string,
    userId: string,
    dto?: AutoPopulateEmpathyMapDto
  ): Promise<AutoPopulateEmpathyMapResponseDto> {
    if (dto?.providerMode === 'local') {
      throw new BadRequestException(
        'Auto-Isi Empathy Map membutuhkan LLM Eksternal. Silakan atur API Key atau Endpoint di Pengaturan > Mesin AI.'
      );
    }

    const owned = await this.ownership.assertVersionOwner(versionId, userId);
    const [version, settings, thresholdRow] = await Promise.all([
      this.prisma.researchVersion.findUnique({
        where: { id: versionId },
        include: {
          findings: {
            orderBy: [{ score: 'desc' }, { createdAt: 'desc' }],
          },
        },
      }),
      this.prisma.workspaceSetting.findUnique({
        where: { userId },
      }),
      this.prisma.thresholdConfig.findUnique({
        where: { userId },
      }),
    ]);

    if (!version) {
      throw new NotFoundException(`Versi ${versionId} tidak ditemukan.`);
    }

    const resolvedConfig = this.aiOrchestrator.resolveConfig(settings, {
      maxQuotesPerRun: dto?.maxQuotesPerRun,
      includeRawFindings: dto?.includeRawFindings,
      providerMode: 'external',
    });
    const separateJournal = settings?.separateJournalFromEmpathy ?? true;
    const lang = settings?.synthesisLanguage === 'en' ? 'en' : 'id';

    if (!this.llmClient.canCallProvider(resolvedConfig.runtimeConfig)) {
      throw new BadRequestException(
        resolvedConfig.cloudVendor === 'custom'
          ? 'Endpoint Base URL LLM Eksternal belum diisi. Buka Pengaturan > Mesin AI untuk melengkapi konfigurasi.'
          : 'LLM Eksternal belum dikonfigurasi. Buka Pengaturan > Mesin AI untuk mengisi API Key atau Endpoint.'
      );
    }

    const noiseKeywords = Array.isArray(thresholdRow?.noiseKeywords)
      ? (thresholdRow?.noiseKeywords as string[])
      : [];
    const replaceDrafts = Boolean(
      dto?.replaceExistingAiDrafts || dto?.remapAiMapped
    );
    const existingAiDrafts = version.findings.filter(
      (f) => Boolean(f.empathyQuadrant) && f.empathySource !== 'manual'
    );
    const candidates = version.findings.filter(
      (f) =>
        (!f.empathyQuadrant || (replaceDrafts && f.empathySource !== 'manual')) &&
        Boolean(f.isIncludedInAnalysis) &&
        f.status !== FindingStatusEnum.noise &&
        (!separateJournal || f.source !== 'Jurnal (OpenAlex)')
    );

    const isPreFilteredNoiseCandidate = (f: (typeof candidates)[number]) => {
      if (isTutorialOrPromoContent(f.quote)) return true;
      const h = classifyFindingHeuristic({
        quote: f.quote,
        author: f.author,
        source: f.source,
        noiseKeywords,
      });
      return h.suggestedStatus === 'Noise / Archived' && h.confidence >= 0.85;
    };

    const filteredCandidates = candidates.filter(
      (f) => !isPreFilteredNoiseCandidate(f)
    );
    const tutorialCandidates = candidates.filter((f) =>
      isPreFilteredNoiseCandidate(f)
    );
    const skippedTutorialCount = tutorialCandidates.length;
    const toProcess =
      resolvedConfig.maxQuotesPerRun === 0
        ? filteredCandidates
        : filteredCandidates.slice(0, resolvedConfig.maxQuotesPerRun);
    const draftsToClear = replaceDrafts
      ? existingAiDrafts
      : tutorialCandidates.filter((f) => Boolean(f.empathyQuadrant));

    if (toProcess.length === 0) {
      if (draftsToClear.length > 0) {
        await this.prisma.finding.updateMany({
          where: { id: { in: draftsToClear.map((f) => f.id) } },
          data: {
            empathyQuadrant: null,
            empathySource: null,
            empathyInsight: null,
            empathyCleanedQuote: null,
          },
        });
        await this.events.emitWorkspaceEvent({
          type: 'finding-updated',
          ownerId: userId,
          projectId: owned.projectId,
          versionId,
        });
      }
      return {
        versionId,
        mode: resolvedConfig.mode,
        model: resolvedConfig.model,
        totalAnalyzed: 0,
        totalAdded: 0,
        skippedTutorialCount,
        clearedTutorialCount: tutorialCandidates.filter((f) =>
          Boolean(f.empathyQuadrant)
        ).length,
        clearedDraftsCount: draftsToClear.length,
        counts: { says: 0, thinks: 0, feels: 0, does: 0 },
        message:
          draftsToClear.length > 0
            ? `${draftsToClear.length} draf AI lama dibersihkan (${skippedTutorialCount > 0 ? `${skippedTutorialCount} konten promo/tutorial disaring` : 'tidak ada temuan baru untuk dipetakan'}).`
            : skippedTutorialCount > 0
            ? `${skippedTutorialCount} kutipan dilewati karena terdeteksi konten tutorial/promosi. Tidak ada temuan pengalaman pengguna baru untuk dipetakan.`
            : !version.findings.some(
                (f) =>
                  Boolean(f.isIncludedInAnalysis) &&
                  f.status !== FindingStatusEnum.noise
              )
            ? 'Belum ada temuan yang dicentang “Sertakan menjadi bahan analisa” di tab Hasil Temuan.'
            : 'Semua temuan bahan analisa sudah berada pada kuadran Empathy Map.',
      };
    }

    const totalBatches = Math.max(1, Math.ceil(toProcess.length / AI_BATCH_SIZE));
    const clearedTutorialCount = tutorialCandidates.filter((f) =>
      Boolean(f.empathyQuadrant)
    ).length;

    const isExternalEmpathy = resolvedConfig.mode === 'cloud_token';
    const runEmpathyPipeline = async (
      signal?: AbortSignal,
      updateProgress?: (patch: Partial<AiBulkJobStateDto>) => Promise<void>
    ): Promise<AutoPopulateEmpathyMapResponseDto> => {
      if (draftsToClear.length > 0) {
        await this.prisma.finding.updateMany({
          where: { id: { in: draftsToClear.map((f) => f.id) } },
          data: {
            empathyQuadrant: null,
            empathySource: null,
            empathyInsight: null,
            empathyCleanedQuote: null,
          },
        });
        await this.events.emitWorkspaceEvent({
          type: 'finding-updated',
          ownerId: userId,
          projectId: owned.projectId,
          versionId,
        });
      }

      const findingByCode = new Map(toProcess.map((f) => [f.code, f]));
      const counts = { says: 0, thinks: 0, feels: 0, does: 0 };

      try {
        await this.aiOrchestrator.classifyEmpathyQuadrants(
          toProcess.map((f) => ({
            id: f.id,
            code: f.code,
            quote: f.quote,
            author: f.author,
            source: f.source,
            status: f.status,
            sentimentLabel: f.sentimentLabel,
            score: f.score,
          })),
          resolvedConfig,
          lang,
          {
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
                modelName: evt.modelName || resolvedConfig.model,
                message: evt.message,
              });
            },
            onBatchComplete: async (batch) => {
              if (signal?.aborted) {
                return;
              }
              const batchUpdates: Prisma.PrismaPromise<unknown>[] = [];
              const updatedCodesInBatch: string[] = [];
              for (const [code, mapped] of batch.batchResults.entries()) {
                const orig = findingByCode.get(code);
                if (!orig) continue;
                updatedCodesInBatch.push(orig.code);
                const quad = mapped.quadrant || 'Says';
                if (quad === 'Says') counts.says += 1;
                else if (quad === 'Thinks') counts.thinks += 1;
                else if (quad === 'Feels') counts.feels += 1;
                else counts.does += 1;

                batchUpdates.push(
                  this.prisma.finding.update({
                    where: { id: orig.id },
                    data: {
                      empathyQuadrant: quad,
                      empathySource: 'ai',
                      empathyInsight: mapped.insightSummary || null,
                      empathyCleanedQuote: mapped.cleanedQuote || null,
                    },
                  })
                );
              }

              if (batchUpdates.length > 0) {
                await this.prisma.$transaction(batchUpdates);
                await this.events.emitWorkspaceEvent({
                  type: 'finding-updated',
                  ownerId: userId,
                  projectId: owned.projectId,
                  versionId,
                });
              }

              const remainingQueuedCodes = toProcess
                .slice((batch.batchIndex + 1) * AI_BATCH_SIZE)
                .map((f) => f.code);

              await updateProgress?.({
                stage:
                  batch.batchIndex + 1 >= batch.totalBatches ? 'saving' : 'preparing',
                processedItems: batch.processedItems,
                totalItems: batch.totalItems,
                completedBatches: batch.batchIndex + 1,
                currentBatch: Math.min(batch.totalBatches, batch.batchIndex + 2),
                totalBatches: batch.totalBatches,
                retryAttempt: 0,
                modelName: resolvedConfig.model,
                queuedItemIds: remainingQueuedCodes,
                recentlyUpdatedItemIds: updatedCodesInBatch,
                message: `Tersimpan Batch ${batch.batchIndex + 1}/${batch.totalBatches} (${batch.processedItems}/${batch.totalItems} temuan)...`,
              });
            },
          }
        );
      } catch (err) {
        if (isLlmCancelledError(err)) {
          throw err;
        }
        const msg = err instanceof Error ? err.message : 'Gagal menjalankan AI.';
        throw new BadRequestException(`Auto-Isi Empathy Map gagal: ${msg}`);
      }

      const actionWord = replaceDrafts ? 'dipetakan ulang' : 'dipetakan otomatis';
      return {
        versionId,
        mode: resolvedConfig.mode,
        model: resolvedConfig.model,
        totalAnalyzed: toProcess.length,
        totalAdded: toProcess.length,
        skippedTutorialCount,
        clearedTutorialCount,
        clearedDraftsCount: draftsToClear.length,
        counts,
        message: `${toProcess.length} kutipan ${actionWord} (Says ${counts.says} · Thinks ${counts.thinks} · Feels ${counts.feels} · Does ${counts.does})${skippedTutorialCount > 0 ? ` · ${skippedTutorialCount} promo/tutorial disaring` : ''}.`,
      };
    };

    if (dto?.sync) {
      return runEmpathyPipeline();
    }

    const job = await this.aiJobs.launchJob({
      ownerId: userId,
      projectId: owned.projectId,
      versionId,
      kind: 'empathy_auto_populate',
      totalItems: toProcess.length,
      totalBatches,
      batchSize: AI_BATCH_SIZE,
      provider: resolvedConfig.runtimeConfig.llmProvider,
      model: resolvedConfig.model,
      modelName: resolvedConfig.model,
      isExternal: isExternalEmpathy,
      stage: 'preparing',
      queuedItemIds: toProcess.map((f) => f.code),
      initialMessage: isExternalEmpathy
        ? `Menunggu respons model ${resolvedConfig.model} · Batch 1/${totalBatches} (0/${toProcess.length} temuan)...`
        : `Menyiapkan AI Lokal (${resolvedConfig.model}) · Batch 1/${totalBatches} (0/${toProcess.length} temuan)...`,
      runner: async ({ signal, updateProgress }) => {
        const result = await runEmpathyPipeline(signal, updateProgress);
        return {
          message: result.message,
          result: result as unknown as Record<string, unknown>,
        };
      },
    });

    return {
      versionId,
      mode: resolvedConfig.mode,
      model: resolvedConfig.model,
      totalAnalyzed: toProcess.length,
      totalAdded: 0,
      skippedTutorialCount,
      clearedTutorialCount,
      clearedDraftsCount: draftsToClear.length,
      counts: { says: 0, thinks: 0, feels: 0, does: 0 },
      message: job.message,
      jobId: job.jobId,
      job,
    };
  }

  async clearEmpathyAiDrafts(
    versionId: string,
    userId: string
  ): Promise<{ clearedCount: number }> {
    const owned = await this.ownership.assertVersionOwner(versionId, userId);
    const result = await this.prisma.finding.updateMany({
      where: {
        versionId,
        empathyQuadrant: { not: null },
        OR: [{ empathySource: 'ai' }, { empathySource: null }],
      },
      data: {
        empathyQuadrant: null,
        empathySource: null,
        empathyInsight: null,
        empathyCleanedQuote: null,
      },
    });
    if (result.count > 0) {
      await this.events.emitWorkspaceEvent({
        type: 'finding-updated',
        ownerId: userId,
        projectId: owned.projectId,
        versionId,
      });
    }
    return { clearedCount: result.count };
  }

  private async clearPendingSynthesisPointsOnce(versionId: string) {
    // Keep pending AI points that already hold user notes/discussions so Generate / Perbarui never erases saved Catatan
    const existingPending = await this.prisma.extractedPoint.findMany({
      where: {
        versionId,
        validationStatus: 'pending',
        discussions: { none: {} },
      },
      select: { id: true },
    });
    if (existingPending.length > 0) {
      await this.prisma.moscowItem.deleteMany({
        where: {
          versionId,
          sourcePointId: { in: existingPending.map((p) => p.id) },
        },
      });
      await this.prisma.extractedPoint.deleteMany({
        where: { id: { in: existingPending.map((p) => p.id) } },
      });
    }
  }

  private async persistExtractedPoints(
    versionId: string,
    generatedPoints: {
      title: string;
      description: string;
      suggestedMoscow: string;
      evidenceIds: string[];
    }[],
    options?: { preserveExistingPending?: boolean }
  ) {
    if (!options?.preserveExistingPending) {
      await this.clearPendingSynthesisPointsOnce(versionId);
    }

    const [activePoints, activeMoscowItems] = await Promise.all([
      this.prisma.extractedPoint.findMany({
        where: { versionId, validationStatus: { not: 'rejected' } },
        select: { title: true, editedTitle: true },
      }),
      this.prisma.moscowItem.findMany({
        where: { versionId },
        select: { title: true },
      }),
    ]);

    const existingTitles = new Set<string>();
    for (const pt of activePoints) {
      const normalized = (pt.editedTitle || pt.title).trim().toLowerCase();
      if (normalized) existingTitles.add(normalized);
    }
    for (const item of activeMoscowItems) {
      const normalized = item.title.trim().toLowerCase();
      if (normalized) existingTitles.add(normalized);
    }

    const createdPoints = [];
    for (const pt of generatedPoints) {
      const cleanTitle = pt.title.trim();
      const normalized = cleanTitle.toLowerCase();
      if (!cleanTitle || existingTitles.has(normalized)) {
        continue;
      }
      existingTitles.add(normalized);

      const point = await this.prisma.extractedPoint.create({
        data: {
          versionId,
          title: cleanTitle,
          description: pt.description,
          suggestedMoscow: pt.suggestedMoscow,
          evidenceIds: pt.evidenceIds as Prisma.InputJsonValue,
          validationStatus: 'pending',
        },
        include: { discussions: true },
      });
      createdPoints.push(point);

      await this.prisma.moscowItem.create({
        data: {
          versionId,
          title: cleanTitle,
          category: toMoscowCategoryEnum(pt.suggestedMoscow),
          sourceType: 'Sintesis AI',
          sourcePointId: point.id,
          notes: pt.description,
        },
      });
    }

    return createdPoints;
  }

  async importSynthesisJson(
    versionId: string,
    userId: string,
    payload: Record<string, unknown>
  ): Promise<SynthesisImportSummaryDto> {
    const owned = await this.ownership.assertVersionOwner(versionId, userId);

    let parsed;
    try {
      parsed = parseSynthesisImportPayload(payload);
    } catch (err) {
      throw new BadRequestException(
        err instanceof Error
          ? err.message
          : 'Format JSON hasil analisa tidak valid.'
      );
    }

    const summary = await this.prisma.$transaction(
      async (tx) => {
        const [existingFindings, existingKeywords] = await Promise.all([
          tx.finding.findMany({
            where: { versionId },
            select: { id: true, code: true },
          }),
          tx.keyword.findMany({
            where: { versionId },
            select: { id: true, query: true },
          }),
        ]);

        const findingIdByCode = new Map<string, string>(
          existingFindings.map((f) => [f.code.trim().toUpperCase(), f.id])
        );
        const keywordIdByQuery = new Map<string, string>(
          existingKeywords.map((k) => [k.query.trim().toLowerCase(), k.id])
        );

        let updatedFindings = 0;
        let createdFindings = 0;

        for (const item of parsed.findings) {
          const statusEnum = toFindingStatusEnum(item.status);
          const existingId = findingIdByCode.get(item.code);

          if (existingId) {
            await tx.finding.update({
              where: { id: existingId },
              data: {
                status: statusEnum,
                sentimentLabel: item.sentimentLabel,
                isIncludedInAnalysis: item.isIncludedInAnalysis,
                labels: item.labels as Prisma.InputJsonValue,
                empathyQuadrant: item.empathyQuadrant,
                empathySource: item.empathySource,
                empathyInsight: item.empathyInsight,
                suggestedStatus: item.status === 'raw' ? null : statusEnum,
                suggestionConfidence: item.status === 'raw' ? null : 0.95,
                suggestionReason: item.suggestionReason,
              },
            });
            updatedFindings += 1;
          } else {
            const matchedKeywordId = item.keywordLabel
              ? keywordIdByQuery.get(item.keywordLabel.toLowerCase()) || null
              : null;
            const createdRow = await tx.finding.create({
              data: {
                code: item.code,
                versionId,
                keywordId: matchedKeywordId,
                keywordLabel: item.keywordLabel,
                quote: item.quote || item.suggestionReason || item.code,
                author: item.author || 'Responden',
                source: item.source || 'CSV / Manual',
                referenceUrl: item.referenceUrl,
                score: item.score,
                interactions: item.interactions,
                status: statusEnum,
                sentimentLabel: item.sentimentLabel,
                isIncludedInAnalysis: item.isIncludedInAnalysis,
                labels: item.labels as Prisma.InputJsonValue,
                empathyQuadrant: item.empathyQuadrant,
                empathySource: item.empathySource,
                empathyInsight: item.empathyInsight,
                suggestedStatus: item.status === 'raw' ? null : statusEnum,
                suggestionConfidence: item.status === 'raw' ? null : 0.95,
                suggestionReason: item.suggestionReason,
                ...(item.createdAt ? { createdAt: new Date(item.createdAt) } : {}),
              },
              select: { id: true },
            });
            findingIdByCode.set(item.code, createdRow.id);
            createdFindings += 1;
          }
        }

        if (parsed.clusters.length > 0) {
          await tx.cluster.deleteMany({ where: { versionId } });
          for (const cluster of parsed.clusters) {
            await tx.cluster.create({
              data: {
                versionId,
                theme: cluster.theme,
                description: cluster.description,
                findingIds: cluster.findingIds as Prisma.InputJsonValue,
                frequency: cluster.frequency,
                selected: true,
                isManual: false,
              },
            });
          }
        }

        let humanTalkNotesCount = 0;
        let moscowItemsCount = 0;

        if (parsed.moscowPoints.length > 0) {
          await tx.moscowItem.deleteMany({ where: { versionId } });
          await tx.extractedPoint.deleteMany({ where: { versionId } });

          for (const pt of parsed.moscowPoints) {
            const createdPoint = await tx.extractedPoint.create({
              data: {
                versionId,
                title: pt.title,
                description: pt.description,
                suggestedMoscow: pt.suggestedMoscow,
                evidenceIds: pt.evidenceIds as Prisma.InputJsonValue,
                validationStatus: 'pending',
              },
            });

            for (const note of pt.notes) {
              await tx.discussionMessage.create({
                data: {
                  pointId: createdPoint.id,
                  sender: DiscussionSenderEnum.user,
                  messageType: DiscussionMessageTypeEnum.note,
                  text: note.text,
                  resolved: false,
                  tokensUsed: 0,
                },
              });
              humanTalkNotesCount += 1;
            }

            await tx.moscowItem.create({
              data: {
                versionId,
                title: pt.title,
                category: toMoscowCategoryEnum(pt.suggestedMoscow),
                sourceType: 'Sintesis AI',
                sourcePointId: createdPoint.id,
                notes: pt.description,
                impactLevel: pt.impactLevel,
              },
            });
            moscowItemsCount += 1;
          }
        }

        await tx.researchVersion.update({
          where: { id: versionId },
          data: {
            isAiStale: false,
            ...(parsed.brief
              ? { brief: parsed.brief as unknown as Prisma.InputJsonValue }
              : {}),
            ...(parsed.researchNotes
              ? { researchNotes: parsed.researchNotes }
              : {}),
          },
        });

        return {
          updatedFindings,
          createdFindings,
          totalProcessedFindings: updatedFindings + createdFindings,
          empathyMappedCount: parsed.empathyMappedCount,
          clustersCount: parsed.clusters.length,
          extractedPointsCount: parsed.moscowPoints.length,
          humanTalkNotesCount,
          moscowItemsCount,
          hasResumeBrief: Boolean(parsed.brief),
        };
      },
      { timeout: 30_000 }
    );

    await this.events.emitWorkspaceEvent({
      type: 'cluster-updated',
      ownerId: userId,
      projectId: owned.projectId,
      versionId,
    });

    return summary;
  }
}
