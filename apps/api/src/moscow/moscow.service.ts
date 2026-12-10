import { Injectable } from '@nestjs/common';
import { EventsService } from '../events/events.service';
import { toMoscowCategoryEnum } from '../common/mappers';
import { OwnershipService } from '../prisma/ownership.service';
import { PrismaService } from '../prisma/prisma.service';
import { CreateMoscowItemDto, UpdateMoscowItemDto } from './moscow.dto';

@Injectable()
export class MoscowService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ownership: OwnershipService,
    private readonly events: EventsService
  ) {}

  async create(versionId: string, userId: string, dto: CreateMoscowItemDto) {
    const owned = await this.ownership.assertVersionOwner(versionId, userId);

    const created = await this.prisma.moscowItem.create({
      data: {
        versionId,
        title: dto.title.trim(),
        category: toMoscowCategoryEnum(dto.category),
        sourceType: dto.sourceType || 'Manual',
        sourcePointId: dto.sourcePointId,
        notes: dto.notes,
        decisionNote: dto.decisionNote,
        impactLevel: dto.impactLevel || null,
        effortLevel: dto.effortLevel || null,
      },
    });
    await this.events.emitWorkspaceEvent({
      type: 'moscow-updated',
      ownerId: userId,
      projectId: owned.projectId,
      versionId,
    });
    return created;
  }

  async update(id: string, userId: string, dto: UpdateMoscowItemDto) {
    const owned = await this.ownership.assertMoscowOwner(id, userId);

    const updated = await this.prisma.moscowItem.update({
      where: { id },
      data: {
        title: dto.title,
        category:
          dto.category !== undefined
            ? toMoscowCategoryEnum(dto.category)
            : undefined,
        notes: dto.notes,
        decisionNote: dto.decisionNote,
        impactLevel:
          dto.impactLevel === undefined ? undefined : dto.impactLevel || null,
        effortLevel:
          dto.effortLevel === undefined ? undefined : dto.effortLevel || null,
      },
    });

    if (updated.sourcePointId && dto.category !== undefined) {
      await this.prisma.extractedPoint.updateMany({
        where: { id: updated.sourcePointId, versionId: owned.versionId },
        data: { suggestedMoscow: dto.category },
      });
      await this.events.emitWorkspaceEvent({
        type: 'point-updated',
        ownerId: userId,
        projectId: owned.projectId,
        versionId: owned.versionId,
      });
    }

    await this.events.emitWorkspaceEvent({
      type: 'moscow-updated',
      ownerId: userId,
      projectId: owned.projectId,
      versionId: owned.versionId,
    });
    return updated;
  }

  async remove(id: string, userId: string) {
    const owned = await this.ownership.assertMoscowOwner(id, userId);
    const existing = await this.prisma.moscowItem.findUnique({
      where: { id },
      select: { sourcePointId: true },
    });
    await this.prisma.moscowItem.deleteMany({ where: { id } });

    if (existing?.sourcePointId) {
      await this.prisma.extractedPoint.updateMany({
        where: { id: existing.sourcePointId, versionId: owned.versionId },
        data: { validationStatus: 'rejected' },
      });
      await this.events.emitWorkspaceEvent({
        type: 'point-updated',
        ownerId: userId,
        projectId: owned.projectId,
        versionId: owned.versionId,
      });
    }

    await this.events.emitWorkspaceEvent({
      type: 'moscow-updated',
      ownerId: userId,
      projectId: owned.projectId,
      versionId: owned.versionId,
    });
    return { deleted: true, id };
  }
}
