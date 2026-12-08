import {
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { PrismaService } from './prisma.service';

export interface AuthenticatedRequest {
  user?: {
    sub?: string;
    email?: string;
    role?: string;
  };
}

export function requireActorId(req?: AuthenticatedRequest): string {
  const userId = req?.user?.sub;
  if (!userId || typeof userId !== 'string') {
    throw new UnauthorizedException('Identitas pengguna tidak valid.');
  }
  return userId;
}

@Injectable()
export class OwnershipService {
  constructor(private readonly prisma: PrismaService) {}

  async assertProjectOwner(projectId: string, userId: string) {
    const project = await this.prisma.project.findUnique({
      where: { id: projectId },
      select: { id: true, ownerId: true },
    });
    if (!project) {
      throw new NotFoundException(`Project ${projectId} tidak ditemukan.`);
    }
    if (project.ownerId !== userId) {
      throw new ForbiddenException('Anda tidak memiliki akses ke project ini.');
    }
    return project;
  }

  async assertVersionOwner(versionId: string, userId: string) {
    const version = await this.prisma.researchVersion.findUnique({
      where: { id: versionId },
      select: {
        id: true,
        projectId: true,
        project: { select: { ownerId: true } },
      },
    });
    if (!version) {
      throw new NotFoundException(`Versi ${versionId} tidak ditemukan.`);
    }
    if (version.project.ownerId !== userId) {
      throw new ForbiddenException(
        'Anda tidak memiliki akses ke versi riset ini.'
      );
    }
    return {
      versionId: version.id,
      projectId: version.projectId,
      ownerId: version.project.ownerId,
    };
  }

  async assertKeywordOwner(keywordId: string, userId: string) {
    const keyword = await this.prisma.keyword.findUnique({
      where: { id: keywordId },
      select: {
        id: true,
        versionId: true,
        version: {
          select: {
            projectId: true,
            project: { select: { ownerId: true } },
          },
        },
      },
    });
    if (!keyword) {
      throw new NotFoundException(`Keyword ${keywordId} tidak ditemukan.`);
    }
    if (keyword.version.project.ownerId !== userId) {
      throw new ForbiddenException(
        'Anda tidak memiliki akses ke kata kunci ini.'
      );
    }
    return {
      keywordId: keyword.id,
      versionId: keyword.versionId,
      projectId: keyword.version.projectId,
      ownerId: keyword.version.project.ownerId,
    };
  }

  async assertFindingOwner(
    idOrCode: string,
    userId: string,
    versionId?: string
  ) {
    if (versionId) {
      await this.assertVersionOwner(versionId, userId);
    }

    const byId = await this.prisma.finding.findUnique({
      where: { id: idOrCode },
      select: {
        id: true,
        code: true,
        versionId: true,
        version: {
          select: {
            projectId: true,
            project: { select: { ownerId: true } },
          },
        },
      },
    });
    if (byId) {
      if (byId.version.project.ownerId !== userId) {
        throw new ForbiddenException('Anda tidak memiliki akses ke temuan ini.');
      }
      if (versionId && byId.versionId !== versionId) {
        throw new ForbiddenException('Temuan bukan milik versi riset ini.');
      }
      return {
        id: byId.id,
        code: byId.code,
        versionId: byId.versionId,
        projectId: byId.version.projectId,
        ownerId: byId.version.project.ownerId,
      };
    }

    const byCodeOwned = await this.prisma.finding.findFirst({
      where: {
        code: idOrCode,
        ...(versionId ? { versionId } : {}),
        version: { project: { ownerId: userId } },
      },
      select: {
        id: true,
        code: true,
        versionId: true,
        version: {
          select: {
            projectId: true,
            project: { select: { ownerId: true } },
          },
        },
      },
    });

    if (byCodeOwned) {
      return {
        id: byCodeOwned.id,
        code: byCodeOwned.code,
        versionId: byCodeOwned.versionId,
        projectId: byCodeOwned.version.projectId,
        ownerId: byCodeOwned.version.project.ownerId,
      };
    }

    const anyForeign = await this.prisma.finding.findFirst({
      where: { code: idOrCode, ...(versionId ? { versionId } : {}) },
      select: { id: true },
    });
    if (anyForeign) {
      throw new ForbiddenException('Anda tidak memiliki akses ke temuan ini.');
    }
    throw new NotFoundException(`Temuan ${idOrCode} tidak ditemukan.`);
  }

  async assertClusterOwner(clusterId: string, userId: string) {
    const cluster = await this.prisma.cluster.findUnique({
      where: { id: clusterId },
      select: {
        id: true,
        versionId: true,
        version: {
          select: {
            projectId: true,
            project: { select: { ownerId: true } },
          },
        },
      },
    });
    if (!cluster) {
      throw new NotFoundException(`Cluster ${clusterId} tidak ditemukan.`);
    }
    if (cluster.version.project.ownerId !== userId) {
      throw new ForbiddenException('Anda tidak memiliki akses ke cluster ini.');
    }
    return {
      clusterId: cluster.id,
      versionId: cluster.versionId,
      projectId: cluster.version.projectId,
      ownerId: cluster.version.project.ownerId,
    };
  }

  async assertPointOwner(pointId: string, userId: string) {
    const point = await this.prisma.extractedPoint.findUnique({
      where: { id: pointId },
      select: {
        id: true,
        versionId: true,
        version: {
          select: {
            projectId: true,
            project: { select: { ownerId: true } },
          },
        },
      },
    });
    if (!point) {
      throw new NotFoundException(`Poin ${pointId} tidak ditemukan.`);
    }
    if (point.version.project.ownerId !== userId) {
      throw new ForbiddenException('Anda tidak memiliki akses ke poin ini.');
    }
    return {
      pointId: point.id,
      versionId: point.versionId,
      projectId: point.version.projectId,
      ownerId: point.version.project.ownerId,
    };
  }

  async assertMoscowOwner(moscowId: string, userId: string) {
    const item = await this.prisma.moscowItem.findUnique({
      where: { id: moscowId },
      select: {
        id: true,
        versionId: true,
        version: {
          select: {
            projectId: true,
            project: { select: { ownerId: true } },
          },
        },
      },
    });
    if (!item) {
      throw new NotFoundException(`Item MoSCoW ${moscowId} tidak ditemukan.`);
    }
    if (item.version.project.ownerId !== userId) {
      throw new ForbiddenException(
        'Anda tidak memiliki akses ke item MoSCoW ini.'
      );
    }
    return {
      moscowId: item.id,
      versionId: item.versionId,
      projectId: item.version.projectId,
      ownerId: item.version.project.ownerId,
    };
  }
}
