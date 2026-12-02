import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { CreateProjectDto, UpdateProjectDto } from './projects.dto';

@Injectable()
export class ProjectsService {
  constructor(private readonly prisma: PrismaService) {}

  async findAll() {
    return this.prisma.project.findMany({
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
  }

  async create(dto: CreateProjectDto) {
    const project = await this.prisma.project.create({
      data: {
        name: dto.name.trim(),
        description: dto.description?.trim() || '',
      },
    });

    const version = await this.prisma.researchVersion.create({
      data: {
        projectId: project.id,
        label: 'v1',
        keywordQuery: project.name,
        notes: project.description || 'Versi awal riset',
      },
    });

    await this.prisma.project.update({
      where: { id: project.id },
      data: { activeVersionId: version.id },
    });

    return this.prisma.project.findUnique({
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
  }

  async update(id: string, dto: UpdateProjectDto) {
    const existing = await this.prisma.project.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundException(`Project ${id} tidak ditemukan.`);
    }

    return this.prisma.project.update({
      where: { id },
      data: {
        name: dto.name,
        description: dto.description,
        activeVersionId: dto.activeVersionId,
        farmingPresets: dto.farmingPresets as Prisma.InputJsonValue | undefined,
      },
    });
  }

  async remove(id: string) {
    const existing = await this.prisma.project.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundException(`Project ${id} tidak ditemukan.`);
    }
    await this.prisma.project.delete({ where: { id } });
    return { deleted: true, id };
  }
}
