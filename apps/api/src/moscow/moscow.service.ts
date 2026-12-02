import { Injectable, NotFoundException } from '@nestjs/common';
import { toMoscowCategoryEnum } from '../common/mappers';
import { PrismaService } from '../prisma/prisma.service';
import { CreateMoscowItemDto, UpdateMoscowItemDto } from './moscow.dto';

@Injectable()
export class MoscowService {
  constructor(private readonly prisma: PrismaService) {}

  async create(versionId: string, dto: CreateMoscowItemDto) {
    const version = await this.prisma.researchVersion.findUnique({
      where: { id: versionId },
    });
    if (!version) {
      throw new NotFoundException(`Versi ${versionId} tidak ditemukan.`);
    }

    return this.prisma.moscowItem.create({
      data: {
        versionId,
        title: dto.title.trim(),
        category: toMoscowCategoryEnum(dto.category),
        sourceType: dto.sourceType || 'Manual',
        sourcePointId: dto.sourcePointId,
        notes: dto.notes,
        decisionNote: dto.decisionNote,
      },
    });
  }

  async update(id: string, dto: UpdateMoscowItemDto) {
    const existing = await this.prisma.moscowItem.findUnique({
      where: { id },
    });
    if (!existing) {
      throw new NotFoundException(`Item MoSCoW ${id} tidak ditemukan.`);
    }

    return this.prisma.moscowItem.update({
      where: { id },
      data: {
        title: dto.title,
        category:
          dto.category !== undefined
            ? toMoscowCategoryEnum(dto.category)
            : undefined,
        notes: dto.notes,
        decisionNote: dto.decisionNote,
      },
    });
  }

  async remove(id: string) {
    const existing = await this.prisma.moscowItem.findUnique({
      where: { id },
    });
    if (!existing) {
      throw new NotFoundException(`Item MoSCoW ${id} tidak ditemukan.`);
    }
    await this.prisma.moscowItem.delete({ where: { id } });
    return { deleted: true, id };
  }
}
