import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { FindingStatusEnum, Prisma } from '@prisma/client';
import { createHash } from 'crypto';
import { LlmClientService, LlmRuntimeConfig } from '../ai/llm-client.service';
import { toMoscowCategoryEnum } from '../common/mappers';
import { PrismaService } from '../prisma/prisma.service';
import { WorkerBridgeService } from '../queues/worker-bridge.service';
import { ExtractSynthesisDto } from './synthesis.dto';

interface LlmExtractedPointsPayload {
  points?: {
    title?: string;
    description?: string;
    suggestedMoscow?: string;
    evidenceIds?: string[];
  }[];
}

@Injectable()
export class SynthesisService {
  private readonly logger = new Logger(SynthesisService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly workerBridge: WorkerBridgeService,
    private readonly llmClient: LlmClientService
  ) {}

  async runLocalClustering(versionId: string) {
    const queued = await this.workerBridge.enqueueLocalClustering(versionId);
    if (queued) {
      return {
        versionId,
        queued: true,
        jobId: queued.jobId,
      };
    }

    const version = await this.prisma.researchVersion.findUnique({
      where: { id: versionId },
      include: { findings: true },
    });
    if (!version) {
      throw new NotFoundException(`Versi ${versionId} tidak ditemukan.`);
    }

    const validFindings = version.findings.filter(
      (f) =>
        f.status === FindingStatusEnum.pain ||
        f.status === FindingStatusEnum.workaround ||
        f.status === FindingStatusEnum.positive
    );

    const groups = new Map<string, string[]>();
    for (const f of validFindings) {
      const labels = Array.isArray(f.labels) ? (f.labels as string[]) : [];
      const theme =
        labels[0] ||
        (f.status === FindingStatusEnum.positive
          ? 'Keunggulan & Delighter'
          : f.keywordLabel || 'Temuan Umum');
      const list = groups.get(theme) || [];
      list.push(f.code);
      groups.set(theme, list);
    }

    await this.prisma.cluster.deleteMany({
      where: { versionId, isManual: false },
    });

    const created = [];
    for (const [theme, findingIds] of groups.entries()) {
      const row = await this.prisma.cluster.create({
        data: {
          versionId,
          theme,
          description: `${findingIds.length} temuan pendukung pada tema ${theme}`,
          findingIds: findingIds as Prisma.InputJsonValue,
          frequency: findingIds.length,
          selected: true,
          isManual: false,
        },
      });
      created.push(row);
    }

    await this.prisma.researchVersion.update({
      where: { id: versionId },
      data: { isAiStale: false },
    });

    return {
      mode: 'local-0-token',
      tokensUsed: 0,
      clusters: created,
    };
  }

  async extractPoints(versionId: string, dto: ExtractSynthesisDto) {
    return this.extractAndSynthesize(versionId, dto);
  }

  async extractAndSynthesize(versionId: string, dto: ExtractSynthesisDto) {
    const version = await this.prisma.researchVersion.findUnique({
      where: { id: versionId },
      include: { clusters: true, findings: true },
    });
    if (!version) {
      throw new NotFoundException(`Versi ${versionId} tidak ditemukan.`);
    }

    const settings = await this.prisma.workspaceSetting.findUnique({
      where: { id: 'default' },
    });

    if (settings?.strictZeroAI) {
      throw new ForbiddenException(
        'Strict 0% AI Mode aktif. Matikan di Pengaturan untuk menjalankan ekstraksi AI.'
      );
    }

    const aggTokens = await this.prisma.discussionMessage.aggregate({
      _sum: { tokensUsed: true },
    });
    const usedTokens = aggTokens._sum.tokensUsed ?? 0;

    if (
      settings?.blockOnQuotaFull &&
      usedTokens >= (settings?.monthlyTokenCap ?? 20000)
    ) {
      throw new BadRequestException(
        'Kuota token bulanan sudah mencapai batas 100%.'
      );
    }

    const selectedClusters =
      dto.clusterIds && dto.clusterIds.length > 0
        ? version.clusters.filter((c) => dto.clusterIds!.includes(c.id))
        : version.clusters.filter((c) => c.selected);

    if (selectedClusters.length === 0) {
      throw new BadRequestException(
        'Pilih minimal 1 cluster untuk dijalankan sintesis.'
      );
    }

    const lang = settings?.synthesisLanguage === 'en' ? 'en' : 'id';
    const provider = settings?.llmProvider || 'gemini-flash-lite';
    const cacheKey = createHash('sha256')
      .update(
        JSON.stringify({
          versionId,
          clusterIds: selectedClusters.map((c) => c.id),
          objective: dto.objective || '',
          extraContext: dto.extraContext || '',
          lang,
          provider,
        })
      )
      .digest('hex');

    if (settings?.enableCache) {
      const cached = await this.prisma.aiInsightCache.findUnique({
        where: { cacheKey },
      });
      if (cached && cached.expiresAt > new Date()) {
        await this.prisma.workspaceSetting.update({
          where: { id: 'default' },
          data: { cacheHits: { increment: 1 } },
        });
        return {
          ...(cached.payload as Record<string, unknown>),
          cached: true,
          tokensUsed: 0,
        };
      }
    }

    const runtimeConfig: LlmRuntimeConfig = {
      llmProvider: provider,
      apiKey: settings?.apiKey || '',
      ollamaBaseUrl: settings?.ollamaBaseUrl || 'http://localhost:11434',
      temperature: settings?.temperature ?? 0.2,
      maxOutputTokens: settings?.maxOutputTokens ?? 1500,
      strictStructuredJson: settings?.strictStructuredJson ?? true,
    };

    const maxQuotes = settings?.maxQuotesPerCall ?? 35;
    const findingByCode = new Map(version.findings.map((f) => [f.code, f]));

    let generatedPoints: {
      title: string;
      description: string;
      suggestedMoscow: string;
      evidenceIds: string[];
    }[] = [];
    let tokensUsed = 0;
    let modeUsed: 'live-llm' | 'deterministic-fallback' =
      'deterministic-fallback';

    if (this.llmClient.canCallProvider(runtimeConfig)) {
      try {
        let quoteBudget = maxQuotes;
        const clustersContext = selectedClusters.map((c) => {
          const codes = Array.isArray(c.findingIds)
            ? (c.findingIds as string[])
            : [];
          const quotes: { id: string; quote: string; source: string }[] = [];
          for (const code of codes) {
            if (quoteBudget <= 0) break;
            const found = findingByCode.get(code);
            if (found) {
              quotes.push({
                id: found.code,
                quote: found.quote,
                source: found.source,
              });
              quoteBudget -= 1;
            }
          }
          return {
            theme: c.theme,
            frequency: c.frequency,
            evidenceQuotes: quotes,
          };
        });

        const systemPrompt =
          lang === 'en'
            ? 'You are Signal UXR Synthesis AI. Synthesize user research clusters into actionable MoSCoW candidate points. Respond strictly with JSON: {"points":[{"title":"...","description":"...","suggestedMoscow":"Must-Have|Should-Have|Could-Have|Won\'t-Have","evidenceIds":["FND-101"]}]}'
            : 'Anda adalah Signal UXR Synthesis AI. Ekstrak klaster riset pengguna menjadi kandidat poin aksi prioritas MoSCoW. Balas ketat dalam format JSON: {"points":[{"title":"...","description":"...","suggestedMoscow":"Must-Have|Should-Have|Could-Have|Won\'t-Have","evidenceIds":["FND-101"]}]}';

        const userPrompt = JSON.stringify({
          language: lang,
          objective: dto.objective || '',
          extraContext: dto.extraContext || '',
          clusters: clustersContext,
        });

        const llmRes =
          await this.llmClient.completeJson<LlmExtractedPointsPayload>(
            systemPrompt,
            userPrompt,
            runtimeConfig
          );

        const rawPoints = llmRes.data?.points;
        if (Array.isArray(rawPoints) && rawPoints.length > 0) {
          generatedPoints = rawPoints.map((pt, idx) => {
            const fallbackCluster =
              selectedClusters[idx % selectedClusters.length];
            const fallbackEvidence = Array.isArray(fallbackCluster.findingIds)
              ? (fallbackCluster.findingIds as string[])
              : [];
            return {
              title: (pt.title || fallbackCluster.theme).trim(),
              description: (pt.description || fallbackCluster.description).trim(),
              suggestedMoscow: pt.suggestedMoscow || 'Should-Have',
              evidenceIds:
                Array.isArray(pt.evidenceIds) && pt.evidenceIds.length > 0
                  ? pt.evidenceIds
                  : fallbackEvidence,
            };
          });
          tokensUsed = llmRes.tokensUsed;
          modeUsed = 'live-llm';
        }
      } catch (err) {
        this.logger.warn(
          `LLM synthesis call failed, falling back to deterministic extractor: ${
            err instanceof Error ? err.message : ''
          }`
        );
      }
    }

    // Fallback deterministik jika API key kosong atau endpoint gagal dihubungi
    if (generatedPoints.length === 0) {
      generatedPoints = selectedClusters.map((c, idx) => {
        const evidenceIds = Array.isArray(c.findingIds)
          ? (c.findingIds as string[])
          : [];
        const suggestedMoscow =
          idx === 0 ? 'Must-Have' : idx === 1 ? 'Should-Have' : 'Could-Have';
        const title =
          lang === 'en'
            ? `Resolve friction on "${c.theme}"`
            : `Selesaikan friksi pada tema "${c.theme}"`;
        const description =
          lang === 'en'
            ? `${c.frequency} supporting findings. ${
                dto.objective ? `Focus: ${dto.objective}` : ''
              }`.trim()
            : `${c.frequency} temuan pendukung. ${
                dto.objective ? `Fokus: ${dto.objective}` : ''
              }`.trim();

        return {
          title,
          description,
          suggestedMoscow,
          evidenceIds,
        };
      });
    }

    await this.prisma.extractedPoint.deleteMany({
      where: { versionId, validationStatus: 'pending' },
    });

    const createdPoints = [];
    for (const pt of generatedPoints) {
      const point = await this.prisma.extractedPoint.create({
        data: {
          versionId,
          title: pt.title,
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
          title: pt.title,
          category: toMoscowCategoryEnum(pt.suggestedMoscow),
          sourceType: 'Rekomendasi',
          sourcePointId: point.id,
          notes: pt.description,
        },
      });
    }

    await this.prisma.researchVersion.update({
      where: { id: versionId },
      data: {
        aiObjective: dto.objective,
        aiExtraContext: dto.extraContext,
      },
    });

    const responsePayload = {
      provider,
      mode: modeUsed,
      cached: false,
      tokensUsed,
      points: createdPoints,
    };

    if (settings?.enableCache) {
      const ttlDays =
        settings.cacheTtl === '7d' ? 7 : settings.cacheTtl === '30d' ? 30 : 365;
      const expiresAt = new Date(Date.now() + ttlDays * 24 * 60 * 60 * 1000);
      await this.prisma.aiInsightCache.upsert({
        where: { cacheKey },
        update: {
          payload: responsePayload as unknown as Prisma.InputJsonValue,
          tokensSaved: tokensUsed,
          expiresAt,
        },
        create: {
          cacheKey,
          payload: responsePayload as unknown as Prisma.InputJsonValue,
          tokensSaved: tokensUsed,
          expiresAt,
        },
      });
    }

    return responsePayload;
  }
}
