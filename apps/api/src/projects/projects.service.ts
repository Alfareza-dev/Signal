import { BadRequestException, Injectable } from '@nestjs/common';
import {
  DiscussionMessageTypeEnum,
  DiscussionSenderEnum,
  Prisma,
} from '@prisma/client';
import { ConfigService } from '../config/config.service';
import { UpdateSettingsDto } from '../config/config.dto';
import { EventsService } from '../events/events.service';
import {
  fromFindingStatusEnum,
  fromMoscowCategoryEnum,
  toFindingStatusEnum,
  toMoscowCategoryEnum,
} from '../common/mappers';
import {
  clampTargetPerChannel,
  clampTimeoutSeconds,
  recoverStaleRunningKeywords,
} from '../common/keyword-recovery';
import { normalizeKeywordScopeConfig, toSentimentLabel } from '@signal/shared';
import { OwnershipService } from '../prisma/ownership.service';
import { PrismaService } from '../prisma/prisma.service';
import {
  CreateProjectDto,
  ImportBackupDto,
  UpdateProjectDto,
} from './projects.dto';

function slugifyProjectName(value: string): string {
  return (
    value
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'project'
  );
}

function resolveUniqueProjectName(
  baseName: string,
  usedNames: Set<string>,
  usedSlugs: Set<string>
): string {
  const clean = baseName.trim().slice(0, 140) || 'Project Impor';
  const baseSlug = slugifyProjectName(clean);
  if (!usedNames.has(clean.toLowerCase()) && !usedSlugs.has(baseSlug)) {
    usedNames.add(clean.toLowerCase());
    usedSlugs.add(baseSlug);
    return clean;
  }

  let suffixIdx = 1;
  while (suffixIdx < 500) {
    const candidate =
      suffixIdx === 1
        ? `${clean} (Hasil Impor)`
        : `${clean} (Hasil Impor ${suffixIdx})`;
    const candidateSlug = slugifyProjectName(candidate);
    if (
      !usedNames.has(candidate.toLowerCase()) &&
      !usedSlugs.has(candidateSlug)
    ) {
      usedNames.add(candidate.toLowerCase());
      usedSlugs.add(candidateSlug);
      return candidate;
    }
    suffixIdx += 1;
  }
  const fallback = `${clean} (${Date.now()})`;
  usedNames.add(fallback.toLowerCase());
  usedSlugs.add(slugifyProjectName(fallback));
  return fallback;
}

const ALLOWED_RESTORE_SETTING_KEYS = new Set<keyof UpdateSettingsDto>([
  'strictZeroAI',
  'localClusteringModel',
  'clusteringSimilarityThreshold',
  'clusteringConcurrency',
  'aiProviderMode',
  'cloudAiVendor',
  'aiMaxQuotesPerRun',
  'aiIncludeRawFindings',
  'llmProvider',
  'apiKey',
  'localApiKey',
  'llmBaseUrl',
  'llmModelName',
  'ollamaBaseUrl',
  'synthesisLanguage',
  'monthlyTokenCap',
  'quotaWarningPct',
  'blockOnQuotaFull',
  'maxQuotesPerCall',
  'maxOutputTokens',
  'enableCache',
  'cacheTtl',
  'enabledSources',
  'sessionCookies',
  'maxItemsPerScrape',
  'requestDelayMs',
  'maxRetries',
  'proxyEndpoint',
  'rotateUserAgent',
  'schedulerTimezone',
  'schedulerDefaultTime',
  'separateJournalFromEmpathy',
  'autoHighlightKeywords',
  'humanTalkAccuracyTarget',
  'pdfPaperSize',
  'pdfSections',
]);

@Injectable()
export class ProjectsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ownership: OwnershipService,
    private readonly events: EventsService,
    private readonly configService: ConfigService
  ) {}

  private mapProjectRow(p: any) {
    return {
      id: p.id,
      name: p.name,
      description: p.description,
      brandKeywords: p.brandKeywords || '',
      createdAt:
        p.createdAt instanceof Date
          ? p.createdAt.toISOString().slice(0, 10)
          : String(p.createdAt || ''),
      activeVersionId: p.activeVersionId || p.versions?.[0]?.id || '',
      farmingPresets: Array.isArray(p.farmingPresets) ? p.farmingPresets : [],
      versions: (p.versions || []).map((v: any) => ({
        id: v.id,
        label: v.label,
        keywordQuery: v.keywordQuery,
        createdAt:
          v.createdAt instanceof Date
            ? v.createdAt.toISOString().slice(0, 10)
            : String(v.createdAt || ''),
        notes: v.notes,
        researchNotes: v.researchNotes || '',
        isAiStale: Boolean(v.isAiStale),
        schedule: v.schedule || undefined,
        aiObjective: v.aiObjective || undefined,
        aiExtraContext: v.aiExtraContext || undefined,
        brief: v.brief || null,
        finalReport: v.finalReport || null,
        stickyNotes: Array.isArray(v.stickyNotes) ? v.stickyNotes : [],
        keywords: (v.keywords || []).map((k: any) => {
          const scope = normalizeKeywordScopeConfig(k.scopeConfig);
          return {
            id: k.id,
            query: k.query,
            operator: k.operator || 'OR',
            sources: Array.isArray(k.sources) ? k.sources : [],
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
            syncStartedAt:
              k.syncStartedAt instanceof Date
                ? k.syncStartedAt.toISOString()
                : k.syncStartedAt || null,
            lastSyncReport: Array.isArray(k.lastSyncReport) ? k.lastSyncReport : [],
            lastSyncedAt:
              k.lastSyncedAt instanceof Date
                ? k.lastSyncedAt.toISOString()
                : k.lastSyncedAt || null,
            createdAt:
              k.createdAt instanceof Date
                ? k.createdAt.toISOString().slice(0, 10)
                : String(k.createdAt || ''),
            schedule: k.schedule || undefined,
          };
        }),
        findings: (v.findings || []).map((f: any) => ({
          id: f.code || f.id,
          dbId: f.id,
          keywordId: f.keywordId || '',
          keywordLabel: f.keywordLabel || '',
          quote: f.quote,
          author: f.author,
          source: f.source,
          referenceUrl: f.referenceUrl || '',
          createdAt:
            f.createdAt instanceof Date
              ? f.createdAt.toISOString().slice(0, 10)
              : String(f.createdAt || ''),
          status: fromFindingStatusEnum(f.status),
          sentimentLabel:
            f.sentimentLabel === 'pain' ||
            f.sentimentLabel === 'workaround' ||
            f.sentimentLabel === 'positive'
              ? f.sentimentLabel
              : toSentimentLabel(fromFindingStatusEnum(f.status)),
          isIncludedInAnalysis: Boolean(f.isIncludedInAnalysis),
          labels: Array.isArray(f.labels) ? f.labels : [],
          quadrant: f.empathyQuadrant || undefined,
          empathySource:
            f.empathySource === 'ai'
              ? 'ai'
              : f.empathySource === 'manual'
              ? 'manual'
              : undefined,
          empathyInsight: f.empathyInsight || undefined,
          empathyCleanedQuote: f.empathyCleanedQuote || undefined,
          score: f.score ?? 0,
          isMentionCollection: Boolean(f.isMentionCollection),
          interactions: f.interactions ?? 0,
          likes: f.likes ?? 0,
          shares: f.shares ?? 0,
          comments: f.comments ?? 0,
          isVerified: Boolean(f.isVerified),
          hasMedia: Boolean(f.hasMedia),
          isDirectTag: Boolean(f.isDirectTag),
          mentionedAccount: f.mentionedAccount || undefined,
          suggestedStatus: f.suggestedStatus
            ? fromFindingStatusEnum(f.suggestedStatus)
            : undefined,
          suggestionConfidence:
            typeof f.suggestionConfidence === 'number'
              ? f.suggestionConfidence
              : undefined,
          suggestionReason: f.suggestionReason || undefined,
        })),
        clusters: (v.clusters || []).map((c: any) => ({
          id: c.id,
          theme: c.theme,
          description: c.description,
          findingIds: Array.isArray(c.findingIds) ? c.findingIds : [],
          frequency: c.frequency ?? 0,
          selected: Boolean(c.selected),
          isManual: Boolean(c.isManual),
        })),
        extractedPoints: (v.extractedPoints || []).map((pt: any) => ({
          id: pt.id,
          title: pt.title,
          description: pt.description,
          suggestedMoscow: pt.suggestedMoscow,
          evidenceIds: Array.isArray(pt.evidenceIds) ? pt.evidenceIds : [],
          validationStatus: pt.validationStatus,
          editedTitle: pt.editedTitle || undefined,
          editedDescription: pt.editedDescription || undefined,
          decisionNote: pt.decisionNote || undefined,
          moscowRevisionApplied: Boolean(pt.moscowRevisionApplied),
          discussions: pt.discussions || [],
        })),
        humanComments: (v.extractedPoints || []).flatMap((pt: any) => {
          const rows: any[] = Array.isArray(pt.discussions)
            ? pt.discussions
            : [];
          const threads: any[] = [];
          for (let i = 0; i < rows.length; i++) {
            const d = rows[i];
            const fmtTime =
              d.createdAt instanceof Date
                ? d.createdAt.toLocaleTimeString('id-ID', {
                    hour: '2-digit',
                    minute: '2-digit',
                  })
                : '';
            if (d.messageType === 'note') {
              threads.push({
                id: d.id,
                pointId: pt.id,
                author: 'Anda',
                kind: 'note',
                text: d.text,
                timestamp: fmtTime,
                resolved: Boolean(d.resolved),
                tokensUsed: 0,
                replies: [],
              });
            } else if (d.sender === 'user') {
              const nextMsg = rows[i + 1];
              const hasAiReply =
                nextMsg &&
                nextMsg.sender === 'ai' &&
                nextMsg.messageType === 'ai_chat';
              if (hasAiReply) i += 1;
              const rev = hasAiReply ? nextMsg.suggestedRevision : null;
              threads.push({
                id: d.id,
                pointId: pt.id,
                author: 'Anda',
                kind: 'ai_discussion',
                text: d.text,
                timestamp: fmtTime,
                resolved: Boolean(d.resolved || (hasAiReply && nextMsg.resolved)),
                tokensUsed: 0,
                replies: hasAiReply
                  ? [
                      {
                        id: nextMsg.id,
                        author: 'Signal AI',
                        isAI: true,
                        text: nextMsg.text,
                        timestamp:
                          nextMsg.createdAt instanceof Date
                            ? nextMsg.createdAt.toLocaleTimeString('id-ID', {
                                hour: '2-digit',
                                minute: '2-digit',
                              })
                            : fmtTime,
                        tokensUsed: nextMsg.tokensUsed ?? 0,
                        suggestedRevision: rev
                          ? { ...rev, applied: Boolean(nextMsg.applied) }
                          : undefined,
                      },
                    ]
                  : [],
              });
            }
          }
          return threads.reverse();
        }),
        moscowItems: (() => {
          const pointById = new Map<string, any>(
            (v.extractedPoints || []).map((pt: any) => [pt.id, pt])
          );
          return (v.moscowItems || []).map((m: any) => {
            const linked = m.sourcePointId
              ? pointById.get(m.sourcePointId)
              : undefined;
            const evidenceIds: string[] =
              linked && Array.isArray(linked.evidenceIds)
                ? linked.evidenceIds
                : [];
            const normalizedSourceType =
              m.sourceType === 'Rekomendasi' || m.sourceType === 'Cluster'
                ? 'Sintesis AI'
                : m.sourceType === 'Manual' && m.sourcePointId
                ? 'Diskusi Tim'
                : m.sourceType || 'Manual';
            return {
              id: m.id,
              sourcePointId: m.sourcePointId || undefined,
              title: m.title,
              sourceType: normalizedSourceType,
              category: fromMoscowCategoryEnum(m.category),
              notes: m.notes || undefined,
              decisionNote: m.decisionNote || undefined,
              impactLevel: m.impactLevel || undefined,
              effortLevel: m.effortLevel || undefined,
              evidenceIds,
              evidenceCount: evidenceIds.length,
              validationStatus:
                linked?.validationStatus ||
                (m.sourcePointId ? undefined : 'manual'),
            };
          });
        })(),
      })),
    };
  }

  async findAll(userId: string) {
    const rows = await this.prisma.project.findMany({
      where: { ownerId: userId },
      orderBy: { createdAt: 'asc' },
      include: {
        versions: {
          orderBy: { createdAt: 'asc' },
          include: {
            keywords: { orderBy: { createdAt: 'asc' } },
            findings: { orderBy: { createdAt: 'desc' } },
            clusters: { orderBy: { createdAt: 'asc' } },
            extractedPoints: {
              orderBy: { createdAt: 'asc' },
              include: {
                discussions: { orderBy: { createdAt: 'asc' } },
              },
            },
            moscowItems: { orderBy: { createdAt: 'asc' } },
          },
        },
      },
    });
    const allKeywords = rows.flatMap((p) =>
      p.versions.flatMap((v) => v.keywords)
    );
    const recoveredKeywords = await recoverStaleRunningKeywords(
      this.prisma,
      allKeywords
    );
    const recoveredMap = new Map(recoveredKeywords.map((k) => [k.id, k]));

    const hydrated = rows.map((p) => ({
      ...p,
      versions: p.versions.map((v) => ({
        ...v,
        keywords: v.keywords.map((k) => recoveredMap.get(k.id) || k),
      })),
    }));

    return hydrated.map((p) => this.mapProjectRow(p));
  }

  async create(userId: string, dto: CreateProjectDto) {
    const project = await this.prisma.project.create({
      data: {
        ownerId: userId,
        name: dto.name.trim(),
        description: dto.description?.trim() || '',
        brandKeywords: dto.brandKeywords?.trim() || '',
      },
    });

    const version = await this.prisma.researchVersion.create({
      data: {
        projectId: project.id,
        label: 'v1',
        keywordQuery: '',
        notes: project.description || 'Versi awal riset',
      },
    });

    await this.prisma.project.update({
      where: { id: project.id },
      data: { activeVersionId: version.id },
    });

    const created = await this.prisma.project.findUnique({
      where: { id: project.id },
      include: {
        versions: {
          include: {
            keywords: true,
            findings: true,
            clusters: true,
            extractedPoints: { include: { discussions: true } },
            moscowItems: true,
          },
        },
      },
    });

    await this.events.emitWorkspaceEvent({
      type: 'project-updated',
      ownerId: userId,
      projectId: project.id,
      versionId: version.id,
    });

    return created ? this.mapProjectRow(created) : project;
  }

  async update(id: string, userId: string, dto: UpdateProjectDto) {
    await this.ownership.assertProjectOwner(id, userId);

    const updated = await this.prisma.project.update({
      where: { id },
      data: {
        name: dto.name,
        description: dto.description,
        brandKeywords:
          dto.brandKeywords === undefined ? undefined : dto.brandKeywords.trim(),
        activeVersionId: dto.activeVersionId,
        farmingPresets: dto.farmingPresets as Prisma.InputJsonValue | undefined,
      },
    });
    await this.events.emitWorkspaceEvent({
      type: 'project-updated',
      ownerId: userId,
      projectId: id,
    });
    return updated;
  }

  async remove(id: string, userId: string) {
    await this.ownership.assertProjectOwner(id, userId);
    await this.prisma.project.delete({ where: { id } });
    await this.events.emitWorkspaceEvent({
      type: 'project-updated',
      ownerId: userId,
      projectId: id,
    });
    return { deleted: true, id };
  }

  async importBackup(userId: string, dto: ImportBackupDto) {
    if (!Array.isArray(dto.projects) || dto.projects.length === 0) {
      throw new BadRequestException(
        'Cadangan wajib memuat minimal 1 project yang valid.'
      );
    }

    for (const rawProj of dto.projects) {
      if (
        !rawProj ||
        typeof rawProj !== 'object' ||
        typeof rawProj.name !== 'string' ||
        !rawProj.name.trim() ||
        !Array.isArray(rawProj.versions)
      ) {
        throw new BadRequestException(
          'Format project pada file cadangan tidak valid (wajib memiliki nama dan daftar versi).'
        );
      }
    }

    const createdProjectIds = await this.prisma.$transaction(
      async (tx) => {
        const existingProjects = await tx.project.findMany({
          where: { ownerId: userId },
          select: { name: true },
        });
        const usedNames = new Set(
          existingProjects.map((p) => p.name.trim().toLowerCase())
        );
        const usedSlugs = new Set(
          existingProjects.map((p) => slugifyProjectName(p.name))
        );

        const ids: string[] = [];

        for (const rawProj of dto.projects) {
          const projName = resolveUniqueProjectName(
            String(rawProj.name),
            usedNames,
            usedSlugs
          );
          const createdProject = await tx.project.create({
            data: {
              ownerId: userId,
              name: projName,
              description:
                typeof rawProj.description === 'string'
                  ? rawProj.description
                  : '',
              brandKeywords:
                typeof rawProj.brandKeywords === 'string'
                  ? rawProj.brandKeywords.slice(0, 300)
                  : '',
              farmingPresets: Array.isArray(rawProj.farmingPresets)
                ? (rawProj.farmingPresets as Prisma.InputJsonValue)
                : undefined,
            },
          });

          const rawVersions = Array.isArray(rawProj.versions)
            ? (rawProj.versions as Record<string, unknown>[])
            : [];
          const normalizedVersions =
            rawVersions.length > 0
              ? rawVersions
              : [
                  {
                    id: 'v1',
                    label: 'v1',
                    keywordQuery: '',
                    notes: 'Versi awal riset',
                  },
                ];

          let resolvedActiveVersionId: string | null = null;

          for (const rawVer of normalizedVersions) {
            const createdVersion = await tx.researchVersion.create({
              data: {
                projectId: createdProject.id,
                label:
                  typeof rawVer.label === 'string' && rawVer.label.trim()
                    ? rawVer.label.trim()
                    : 'v1',
                keywordQuery:
                  typeof rawVer.keywordQuery === 'string'
                    ? rawVer.keywordQuery
                    : '',
                notes: typeof rawVer.notes === 'string' ? rawVer.notes : '',
                researchNotes:
                  typeof rawVer.researchNotes === 'string'
                    ? rawVer.researchNotes
                    : '',
                isAiStale: Boolean(rawVer.isAiStale),
                schedule:
                  rawVer.schedule && typeof rawVer.schedule === 'object'
                    ? (rawVer.schedule as Prisma.InputJsonValue)
                    : undefined,
                aiObjective:
                  typeof rawVer.aiObjective === 'string'
                    ? rawVer.aiObjective
                    : undefined,
                aiExtraContext:
                  typeof rawVer.aiExtraContext === 'string'
                    ? rawVer.aiExtraContext
                    : undefined,
                brief:
                  rawVer.brief && typeof rawVer.brief === 'object'
                    ? (rawVer.brief as Prisma.InputJsonValue)
                    : undefined,
                finalReport:
                  rawVer.finalReport && typeof rawVer.finalReport === 'object'
                    ? (rawVer.finalReport as Prisma.InputJsonValue)
                    : undefined,
                stickyNotes: Array.isArray(rawVer.stickyNotes)
                  ? (rawVer.stickyNotes as Prisma.InputJsonValue)
                  : [],
              },
            });

            if (
              !resolvedActiveVersionId ||
              (rawProj.activeVersionId &&
                String(rawProj.activeVersionId) === String(rawVer.id))
            ) {
              resolvedActiveVersionId = createdVersion.id;
            }

            const keywordIdMap = new Map<string, string>();
            const rawKeywords = Array.isArray(rawVer.keywords)
              ? (rawVer.keywords as Record<string, unknown>[])
              : [];
            for (const kw of rawKeywords) {
              const createdKw = await tx.keyword.create({
                data: {
                  versionId: createdVersion.id,
                  query:
                    typeof kw.query === 'string' && kw.query.trim()
                      ? kw.query.trim()
                      : 'riset',
                  operator:
                    typeof kw.operator === 'string' ? kw.operator : 'OR',
                  sources: Array.isArray(kw.sources)
                    ? (kw.sources as Prisma.InputJsonValue)
                    : [],
                  schedule:
                    kw.schedule && typeof kw.schedule === 'object'
                      ? (kw.schedule as Prisma.InputJsonValue)
                      : undefined,
                  scopeConfig: normalizeKeywordScopeConfig(
                    kw.scopeConfig || kw
                  ) as unknown as Prisma.InputJsonValue,
                  targetPerChannel: clampTargetPerChannel(
                    typeof kw.targetPerChannel === 'number'
                      ? kw.targetPerChannel
                      : undefined
                  ),
                  timeoutSeconds: clampTimeoutSeconds(
                    typeof kw.timeoutSeconds === 'number'
                      ? kw.timeoutSeconds
                      : undefined
                  ),
                  totalScraped:
                    typeof kw.totalScraped === 'number' ? kw.totalScraped : 0,
                  syncStatus: 'idle',
                  lastSyncReport: Array.isArray(kw.lastSyncReport)
                    ? (kw.lastSyncReport as Prisma.InputJsonValue)
                    : [],
                },
              });
              if (kw.id) {
                keywordIdMap.set(String(kw.id), createdKw.id);
              }
            }

            const rawFindings = Array.isArray(rawVer.findings)
              ? (rawVer.findings as Record<string, unknown>[])
              : [];
            if (rawFindings.length > 0) {
              const usedCodes = new Set<string>();
              let fallbackIdx = 101;
              const findingsRows: Prisma.FindingCreateManyInput[] =
                rawFindings.map((f) => {
                  const candidate =
                    typeof f.id === 'string' && f.id.trim()
                      ? f.id.trim()
                      : `FND-${fallbackIdx++}`;
                  let code = candidate;
                  while (usedCodes.has(code)) {
                    code = `FND-${fallbackIdx++}`;
                  }
                  usedCodes.add(code);
                  const mappedStatus = toFindingStatusEnum(
                    typeof f.status === 'string' ? f.status : undefined
                  );
                  const importedSentiment =
                    f.sentimentLabel === 'pain' ||
                    f.sentimentLabel === 'workaround' ||
                    f.sentimentLabel === 'positive'
                      ? f.sentimentLabel
                      : toSentimentLabel(
                          typeof f.status === 'string' ? f.status : undefined
                        );
                  const importedIncluded =
                    mappedStatus === 'noise'
                      ? false
                      : typeof f.isIncludedInAnalysis === 'boolean'
                      ? f.isIncludedInAnalysis
                      : mappedStatus === 'pain' ||
                        mappedStatus === 'workaround' ||
                        mappedStatus === 'positive';
                  return {
                    code,
                    versionId: createdVersion.id,
                    keywordId:
                      f.keywordId && keywordIdMap.has(String(f.keywordId))
                        ? keywordIdMap.get(String(f.keywordId))!
                        : null,
                    keywordLabel:
                      typeof f.keywordLabel === 'string' ? f.keywordLabel : '',
                    quote: typeof f.quote === 'string' ? f.quote : '',
                    author: typeof f.author === 'string' ? f.author : '-',
                    source:
                      typeof f.source === 'string' ? f.source : 'CSV / Manual',
                    referenceUrl:
                      typeof f.referenceUrl === 'string' ? f.referenceUrl : '',
                    score: typeof f.score === 'number' ? f.score : 0,
                    status: mappedStatus,
                    sentimentLabel: importedSentiment,
                    isIncludedInAnalysis: importedIncluded,
                    labels: Array.isArray(f.labels)
                      ? (f.labels as Prisma.InputJsonValue)
                      : [],
                    empathyQuadrant:
                      typeof f.quadrant === 'string' ? f.quadrant : null,
                    empathySource:
                      f.empathySource === 'ai' || f.empathySource === 'manual'
                        ? f.empathySource
                        : null,
                    empathyInsight:
                      typeof f.empathyInsight === 'string'
                        ? f.empathyInsight
                        : null,
                    empathyCleanedQuote:
                      typeof f.empathyCleanedQuote === 'string'
                        ? f.empathyCleanedQuote
                        : null,
                    isMentionCollection: Boolean(f.isMentionCollection),
                    interactions:
                      typeof f.interactions === 'number' ? f.interactions : 0,
                    likes: typeof f.likes === 'number' ? f.likes : 0,
                    shares: typeof f.shares === 'number' ? f.shares : 0,
                    comments: typeof f.comments === 'number' ? f.comments : 0,
                    isVerified: Boolean(f.isVerified),
                    hasMedia: Boolean(f.hasMedia),
                    isDirectTag: Boolean(f.isDirectTag),
                    mentionedAccount:
                      typeof f.mentionedAccount === 'string'
                        ? f.mentionedAccount
                        : null,
                    suggestedStatus:
                      typeof f.suggestedStatus === 'string'
                        ? toFindingStatusEnum(f.suggestedStatus)
                        : null,
                    suggestionConfidence:
                      typeof f.suggestionConfidence === 'number'
                        ? f.suggestionConfidence
                        : null,
                    suggestionReason:
                      typeof f.suggestionReason === 'string'
                        ? f.suggestionReason
                        : null,
                  };
                });

              await tx.finding.createMany({ data: findingsRows });
            }

            const rawClusters = Array.isArray(rawVer.clusters)
              ? (rawVer.clusters as Record<string, unknown>[])
              : [];
            if (rawClusters.length > 0) {
              await tx.cluster.createMany({
                data: rawClusters.map((c) => ({
                  versionId: createdVersion.id,
                  theme:
                    typeof c.theme === 'string' && c.theme.trim()
                      ? c.theme
                      : 'Topik Masalah',
                  description:
                    typeof c.description === 'string' ? c.description : '',
                  findingIds: Array.isArray(c.findingIds)
                    ? (c.findingIds as Prisma.InputJsonValue)
                    : [],
                  frequency:
                    typeof c.frequency === 'number' ? c.frequency : 0,
                  selected: c.selected !== false,
                  isManual: Boolean(c.isManual),
                })),
              });
            }

            const pointIdMap = new Map<string, string>();
            const rawPoints = Array.isArray(rawVer.extractedPoints)
              ? (rawVer.extractedPoints as Record<string, unknown>[])
              : [];
            const rawComments = Array.isArray(rawVer.humanComments)
              ? (rawVer.humanComments as Record<string, unknown>[])
              : [];

            for (const pt of rawPoints) {
              const createdPt = await tx.extractedPoint.create({
                data: {
                  versionId: createdVersion.id,
                  title:
                    typeof pt.title === 'string' && pt.title.trim()
                      ? pt.title
                      : 'Poin Riset',
                  description:
                    typeof pt.description === 'string' ? pt.description : '',
                  suggestedMoscow:
                    typeof pt.suggestedMoscow === 'string'
                      ? pt.suggestedMoscow
                      : 'Should-Have',
                  evidenceIds: Array.isArray(pt.evidenceIds)
                    ? (pt.evidenceIds as Prisma.InputJsonValue)
                    : [],
                  validationStatus:
                    typeof pt.validationStatus === 'string'
                      ? pt.validationStatus
                      : 'pending',
                  editedTitle:
                    typeof pt.editedTitle === 'string' ? pt.editedTitle : null,
                  editedDescription:
                    typeof pt.editedDescription === 'string'
                      ? pt.editedDescription
                      : null,
                  decisionNote:
                    typeof pt.decisionNote === 'string'
                      ? pt.decisionNote
                      : null,
                  moscowRevisionApplied: Boolean(pt.moscowRevisionApplied),
                },
              });

              const oldPointId = pt.id ? String(pt.id) : '';
              if (oldPointId) {
                pointIdMap.set(oldPointId, createdPt.id);
              }

              const rawDiscussions = Array.isArray(pt.discussions)
                ? (pt.discussions as Record<string, unknown>[])
                : [];
              if (rawDiscussions.length > 0) {
                await tx.discussionMessage.createMany({
                  data: rawDiscussions.map((d) => ({
                    pointId: createdPt.id,
                    sender:
                      d.sender === 'ai'
                        ? DiscussionSenderEnum.ai
                        : DiscussionSenderEnum.user,
                    messageType:
                      d.messageType === 'ai_chat'
                        ? DiscussionMessageTypeEnum.ai_chat
                        : DiscussionMessageTypeEnum.note,
                    text: typeof d.text === 'string' ? d.text : '',
                    suggestedRevision:
                      d.suggestedRevision &&
                      typeof d.suggestedRevision === 'object'
                        ? (d.suggestedRevision as Prisma.InputJsonValue)
                        : Prisma.JsonNull,
                    applied: Boolean(d.applied),
                    resolved: Boolean(d.resolved),
                    tokensUsed:
                      typeof d.tokensUsed === 'number' ? d.tokensUsed : 0,
                  })),
                });
              } else if (oldPointId) {
                const matchingThreads = rawComments.filter(
                  (c) => String(c.pointId || '') === oldPointId
                );
                for (const thread of matchingThreads) {
                  const isAiKind = thread.kind === 'ai_discussion';
                  await tx.discussionMessage.create({
                    data: {
                      pointId: createdPt.id,
                      sender: DiscussionSenderEnum.user,
                      messageType: isAiKind
                        ? DiscussionMessageTypeEnum.ai_chat
                        : DiscussionMessageTypeEnum.note,
                      text: typeof thread.text === 'string' ? thread.text : '',
                      resolved: Boolean(thread.resolved),
                      tokensUsed:
                        typeof thread.tokensUsed === 'number'
                          ? thread.tokensUsed
                          : 0,
                    },
                  });

                  const replies = Array.isArray(thread.replies)
                    ? (thread.replies as Record<string, unknown>[])
                    : [];
                  for (const rep of replies) {
                    const rev =
                      rep.suggestedRevision &&
                      typeof rep.suggestedRevision === 'object'
                        ? (rep.suggestedRevision as Record<string, unknown>)
                        : null;
                    await tx.discussionMessage.create({
                      data: {
                        pointId: createdPt.id,
                        sender: rep.isAI
                          ? DiscussionSenderEnum.ai
                          : DiscussionSenderEnum.user,
                        messageType: DiscussionMessageTypeEnum.ai_chat,
                        text: typeof rep.text === 'string' ? rep.text : '',
                        suggestedRevision: rev
                          ? (rev as Prisma.InputJsonValue)
                          : Prisma.JsonNull,
                        applied: Boolean(rev?.applied),
                        resolved: Boolean(thread.resolved),
                        tokensUsed:
                          typeof rep.tokensUsed === 'number'
                            ? rep.tokensUsed
                            : 0,
                      },
                    });
                  }
                }
              }
            }

            const rawMoscow = Array.isArray(rawVer.moscowItems)
              ? (rawVer.moscowItems as Record<string, unknown>[])
              : [];
            if (rawMoscow.length > 0) {
              await tx.moscowItem.createMany({
                data: rawMoscow.map((m) => ({
                  versionId: createdVersion.id,
                  title:
                    typeof m.title === 'string' && m.title.trim()
                      ? m.title
                      : 'Item Prioritas',
                  category: toMoscowCategoryEnum(
                    typeof m.category === 'string' ? m.category : undefined
                  ),
                  sourceType:
                    typeof m.sourceType === 'string' && m.sourceType.trim()
                      ? m.sourceType
                      : 'Manual',
                  sourcePointId:
                    m.sourcePointId && pointIdMap.has(String(m.sourcePointId))
                      ? pointIdMap.get(String(m.sourcePointId))!
                      : null,
                  notes: typeof m.notes === 'string' ? m.notes : null,
                  decisionNote:
                    typeof m.decisionNote === 'string' ? m.decisionNote : null,
                  impactLevel:
                    typeof m.impactLevel === 'string' ? m.impactLevel : null,
                  effortLevel:
                    typeof m.effortLevel === 'string' ? m.effortLevel : null,
                })),
              });
            }
          }

          if (resolvedActiveVersionId) {
            await tx.project.update({
              where: { id: createdProject.id },
              data: { activeVersionId: resolvedActiveVersionId },
            });
          }

          ids.push(createdProject.id);
        }

        return ids;
      },
      { timeout: 30000 }
    );

    let updatedSettings: unknown = undefined;
    if (dto.restoreSettings && dto.settings && typeof dto.settings === 'object') {
      const sanitizedSettings: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(dto.settings)) {
        if (ALLOWED_RESTORE_SETTING_KEYS.has(k as keyof UpdateSettingsDto)) {
          sanitizedSettings[k] = v;
        }
      }
      if (Object.keys(sanitizedSettings).length > 0) {
        updatedSettings = await this.configService.updateSettings(
          userId,
          sanitizedSettings as UpdateSettingsDto
        );
      }
    }

    const importedProjects = await this.prisma.project.findMany({
      where: { id: { in: createdProjectIds }, ownerId: userId },
      orderBy: { createdAt: 'asc' },
      include: {
        versions: {
          orderBy: { createdAt: 'asc' },
          include: {
            keywords: { orderBy: { createdAt: 'asc' } },
            findings: { orderBy: { createdAt: 'desc' } },
            clusters: { orderBy: { createdAt: 'asc' } },
            extractedPoints: {
              orderBy: { createdAt: 'asc' },
              include: {
                discussions: { orderBy: { createdAt: 'asc' } },
              },
            },
            moscowItems: { orderBy: { createdAt: 'asc' } },
          },
        },
      },
    });

    await this.events.emitWorkspaceEvent({
      type: 'project-updated',
      ownerId: userId,
      projectId: createdProjectIds[0],
    });

    return {
      importedCount: importedProjects.length,
      projects: importedProjects.map((p) => this.mapProjectRow(p)),
      settings: updatedSettings,
    };
  }
}
