import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { EventsService } from '../events/events.service';
import { OwnershipService } from '../prisma/ownership.service';
import { PrismaService } from '../prisma/prisma.service';
import { CreateVersionDto, UpdateVersionDto } from './versions.dto';

@Injectable()
export class VersionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ownership: OwnershipService,
    private readonly events: EventsService
  ) {}

  async create(projectId: string, userId: string, dto: CreateVersionDto) {
    await this.ownership.assertProjectOwner(projectId, userId);
    const project = await this.prisma.project.findUnique({
      where: { id: projectId },
      include: {
        versions: {
          include: { keywords: true },
        },
      },
    });
    if (!project) {
      throw new NotFoundException(`Project ${projectId} tidak ditemukan.`);
    }

    const activeVersion =
      project.versions.find((v) => v.id === project.activeVersionId) ||
      project.versions[project.versions.length - 1];

    const newVersion = await this.prisma.researchVersion.create({
      data: {
        projectId,
        label: dto.label.trim() || `v${project.versions.length + 1}`,
        keywordQuery:
          dto.mode === 'continue_keywords' && activeVersion
            ? activeVersion.keywordQuery
            : '',
        notes: dto.notes?.trim() || '',
        schedule:
          dto.mode === 'continue_keywords' && activeVersion?.schedule
            ? (activeVersion.schedule as Prisma.InputJsonValue)
            : undefined,
      },
    });

    if (dto.mode === 'continue_keywords' && activeVersion) {
      for (const kw of activeVersion.keywords) {
        await this.prisma.keyword.create({
          data: {
            versionId: newVersion.id,
            query: kw.query,
            operator: kw.operator,
            sources: kw.sources as Prisma.InputJsonValue,
            schedule: kw.schedule
              ? (kw.schedule as Prisma.InputJsonValue)
              : undefined,
            scopeConfig: kw.scopeConfig
              ? (kw.scopeConfig as Prisma.InputJsonValue)
              : undefined,
            targetPerChannel: kw.targetPerChannel,
            timeoutSeconds: kw.timeoutSeconds,
            totalScraped: 0,
          },
        });
      }
    }

    await this.prisma.project.update({
      where: { id: projectId },
      data: { activeVersionId: newVersion.id },
    });

    await this.events.emitWorkspaceEvent({
      type: 'version-updated',
      ownerId: userId,
      projectId,
      versionId: newVersion.id,
    });

    return this.prisma.researchVersion.findUnique({
      where: { id: newVersion.id },
      include: {
        keywords: true,
        findings: true,
        clusters: true,
        extractedPoints: { include: { discussions: true } },
        moscowItems: true,
      },
    });
  }

  async update(id: string, userId: string, dto: UpdateVersionDto) {
    const owned = await this.ownership.assertVersionOwner(id, userId);

    const updated = await this.prisma.researchVersion.update({
      where: { id },
      data: {
        label: dto.label,
        notes: dto.notes,
        researchNotes: dto.researchNotes,
        isAiStale: dto.isAiStale,
        aiObjective: dto.aiObjective,
        aiExtraContext: dto.aiExtraContext,
        schedule: dto.schedule as Prisma.InputJsonValue | undefined,
        stickyNotes: dto.stickyNotes as Prisma.InputJsonValue | undefined,
      },
    });
    await this.events.emitWorkspaceEvent({
      type: 'version-updated',
      ownerId: userId,
      projectId: owned.projectId,
      versionId: id,
    });
    return updated;
  }

  async remove(id: string, userId: string) {
    await this.ownership.assertVersionOwner(id, userId);
    const existing = await this.prisma.researchVersion.findUnique({
      where: { id },
      include: {
        project: {
          include: {
            versions: { orderBy: { createdAt: 'asc' }, select: { id: true } },
          },
        },
      },
    });
    if (!existing) {
      throw new NotFoundException(`Versi ${id} tidak ditemukan.`);
    }
    if (existing.project.versions.length <= 1) {
      throw new BadRequestException(
        'Project wajib memiliki minimal satu versi riset.'
      );
    }

    await this.prisma.researchVersion.delete({ where: { id } });

    if (existing.project.activeVersionId === id) {
      const remaining = existing.project.versions.filter((v) => v.id !== id);
      const nextActive = remaining[remaining.length - 1];
      if (nextActive) {
        await this.prisma.project.update({
          where: { id: existing.projectId },
          data: { activeVersionId: nextActive.id },
        });
      }
    }

    await this.events.emitWorkspaceEvent({
      type: 'version-updated',
      ownerId: userId,
      projectId: existing.projectId,
      versionId: id,
    });

    return { deleted: true, id };
  }
}
