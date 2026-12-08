import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { EventsService } from '../events/events.service';
import {
  fromFindingStatusEnum,
  fromMoscowCategoryEnum,
} from '../common/mappers';
import {
  clampTargetPerChannel,
  clampTimeoutSeconds,
  recoverStaleRunningKeywords,
} from '../common/keyword-recovery';
import { OwnershipService } from '../prisma/ownership.service';
import { PrismaService } from '../prisma/prisma.service';
import { CreateProjectDto, UpdateProjectDto } from './projects.dto';

@Injectable()
export class ProjectsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ownership: OwnershipService,
    private readonly events: EventsService
  ) {}

  private mapProjectRow(p: any) {
    return {
      id: p.id,
      name: p.name,
      description: p.description,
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
        keywords: (v.keywords || []).map((k: any) => ({
          id: k.id,
          query: k.query,
          operator: k.operator || 'AND',
          sources: Array.isArray(k.sources) ? k.sources : [],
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
        })),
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
          labels: Array.isArray(f.labels) ? f.labels : [],
          quadrant: f.empathyQuadrant || undefined,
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
}
