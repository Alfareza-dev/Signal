import {
  BadRequestException,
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
import { HumanTalkRevision } from '@signal/shared';
import { AiOrchestratorService } from '../ai/ai-orchestrator.service';
import { LlmClientService } from '../ai/llm-client.service';
import { toMoscowCategoryEnum } from '../common/mappers';
import { decryptSecret } from '../common/secret-crypto';
import { EventsService } from '../events/events.service';
import { OwnershipService } from '../prisma/ownership.service';
import { PrismaService } from '../prisma/prisma.service';
import {
  CreateMessageDto,
  CreatePointDto,
  ResolvePointDto,
  UpdatePointDto,
} from './human-talk.dto';

interface LlmHumanTalkReplyPayload {
  replyText?: string;
  suggestedRevision?: HumanTalkRevision | null;
}

@Injectable()
export class HumanTalkService {
  private readonly logger = new Logger(HumanTalkService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly llmClient: LlmClientService,
    private readonly aiOrchestrator: AiOrchestratorService,
    private readonly ownership: OwnershipService,
    private readonly events: EventsService
  ) {}

  private async syncPointToMoscow(pointId: string, syncCategory = false) {
    const point = await this.prisma.extractedPoint.findUnique({
      where: { id: pointId },
    });
    if (!point) return;

    const existingMoscow = await this.prisma.moscowItem.findFirst({
      where: { versionId: point.versionId, sourcePointId: point.id },
    });

    if (point.validationStatus === 'rejected') {
      await this.prisma.moscowItem.deleteMany({
        where: { versionId: point.versionId, sourcePointId: point.id },
      });
      return;
    }

    const title = point.editedTitle || point.title;
    const notes = point.editedDescription || point.description;
    const category = toMoscowCategoryEnum(point.suggestedMoscow);

    const nextSourceType =
      point.validationStatus === 'manual' ? 'Diskusi Tim' : 'Sintesis AI';

    if (existingMoscow) {
      await this.prisma.moscowItem.update({
        where: { id: existingMoscow.id },
        data: {
          title,
          notes,
          decisionNote: point.decisionNote,
          sourceType: nextSourceType,
          category:
            syncCategory || point.moscowRevisionApplied ? category : undefined,
        },
      });
    } else {
      await this.prisma.moscowItem.create({
        data: {
          versionId: point.versionId,
          title,
          notes,
          decisionNote: point.decisionNote,
          category,
          sourceType: nextSourceType,
          sourcePointId: point.id,
        },
      });
    }
  }

  async createPoint(versionId: string, userId: string, dto: CreatePointDto) {
    const owned = await this.ownership.assertVersionOwner(versionId, userId);
    const normalizedTitle = dto.title.trim().toLowerCase();

    const activePoints = await this.prisma.extractedPoint.findMany({
      where: { versionId, validationStatus: { not: 'rejected' } },
      include: { discussions: true },
    });
    const duplicate = activePoints.find(
      (pt) => (pt.editedTitle || pt.title).trim().toLowerCase() === normalizedTitle
    );
    if (duplicate) {
      await this.syncPointToMoscow(duplicate.id);
      return duplicate;
    }

    const point = await this.prisma.extractedPoint.create({
      data: {
        versionId,
        title: dto.title.trim(),
        description: dto.description?.trim() || '',
        suggestedMoscow: dto.suggestedMoscow || 'Should-Have',
        evidenceIds: (dto.evidenceIds || []) as Prisma.InputJsonValue,
        validationStatus: 'manual',
      },
      include: { discussions: true },
    });

    await this.syncPointToMoscow(point.id);
    await this.events.emitWorkspaceEvent({
      type: 'point-updated',
      ownerId: userId,
      projectId: owned.projectId,
      versionId,
    });
    return point;
  }

  async updatePoint(id: string, userId: string, dto: UpdatePointDto) {
    const owned = await this.ownership.assertPointOwner(id, userId);

    const updated = await this.prisma.extractedPoint.update({
      where: { id },
      data: {
        title: dto.title,
        description: dto.description,
        suggestedMoscow: dto.suggestedMoscow,
        validationStatus: dto.validationStatus,
        editedTitle: dto.editedTitle,
        editedDescription: dto.editedDescription,
        decisionNote: dto.decisionNote,
        moscowRevisionApplied:
          dto.suggestedMoscow !== undefined
            ? true
            : dto.moscowRevisionApplied,
      },
      include: { discussions: true },
    });

    await this.syncPointToMoscow(
      id,
      dto.suggestedMoscow !== undefined || Boolean(dto.moscowRevisionApplied)
    );
    await this.events.emitWorkspaceEvent({
      type: 'point-updated',
      ownerId: userId,
      projectId: owned.projectId,
      versionId: owned.versionId,
    });
    return updated;
  }

  async deletePoint(id: string, userId: string) {
    const owned = await this.ownership.assertPointOwner(id, userId);
    await this.prisma.moscowItem.deleteMany({
      where: { versionId: owned.versionId, sourcePointId: id },
    });
    await this.prisma.extractedPoint.delete({ where: { id } });
    await this.events.emitWorkspaceEvent({
      type: 'point-updated',
      ownerId: userId,
      projectId: owned.projectId,
      versionId: owned.versionId,
    });
    return { deleted: true, id };
  }

  async addMessage(pointId: string, userId: string, dto: CreateMessageDto) {
    const owned = await this.ownership.assertPointOwner(pointId, userId);
    const point = await this.prisma.extractedPoint.findUnique({
      where: { id: pointId },
      include: {
        discussions: { orderBy: { createdAt: 'asc' } },
      },
    });
    if (!point) {
      throw new NotFoundException(`Poin ${pointId} tidak ditemukan.`);
    }

    if (dto.messageType === 'note') {
      const userMsg = await this.prisma.discussionMessage.create({
        data: {
          pointId,
          sender: DiscussionSenderEnum.user,
          messageType: DiscussionMessageTypeEnum.note,
          text: dto.text.trim(),
          tokensUsed: 0,
        },
      });
      await this.events.emitWorkspaceEvent({
        type: 'point-updated',
        ownerId: userId,
        projectId: owned.projectId,
        versionId: owned.versionId,
      });
      return { userMessage: userMsg, aiReply: null };
    }

    // AI Chat mode: check guardrails BEFORE persisting user message
    const settings = await this.prisma.workspaceSetting.findUnique({
      where: { userId },
    });
    if (settings?.strictZeroAI && dto.providerMode !== 'local') {
      throw new BadRequestException(
        'Strict 0% AI Mode aktif. Gunakan mode Catatan (0 token).'
      );
    }

    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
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
      dto.providerMode !== 'local' &&
      usedTokens >= (settings?.monthlyTokenCap ?? 20000)
    ) {
      throw new BadRequestException(
        'Kuota token bulanan mencapai 100%. Sesuaikan konfigurasi token atau gunakan mode Catatan.'
      );
    }

    const lang = settings?.synthesisLanguage === 'en' ? 'en' : 'id';
    const lowerPrompt = dto.text.trim().toLowerCase();
    const isEvidenceLookup =
      /(\d+)\s*(?:bukti|kutipan|contoh|temuan|quotes?|examples?|items?)/.test(
        lowerPrompt
      ) ||
      /\b(cek\s*bukti|daftar\s*bukti|bukti|kutipan|contoh|check\s+linked\s+evidence|evidence|quotes?)\b/i.test(
        lowerPrompt
      );

    if (dto.providerMode === 'local' && !isEvidenceLookup) {
      throw new BadRequestException(
        'Diskusi AI Human Talk membutuhkan LLM Eksternal. Gunakan tombol "Simpan Catatan" untuk catatan manual, "Cek Bukti" untuk mencari kutipan, atau atur LLM Eksternal di Pengaturan > Mesin AI.'
      );
    }

    const externalCheck = this.aiOrchestrator.resolveConfig(settings, {
      mode: 'cloud_token',
    });
    const hasExternalCreds = this.llmClient.canCallProvider(
      externalCheck.runtimeConfig
    );

    if (!isEvidenceLookup && !hasExternalCreds) {
      throw new BadRequestException(
        'LLM Eksternal belum dikonfigurasi. Buka Pengaturan > Mesin AI untuk mengisi API Key/Endpoint, atau gunakan "Simpan Catatan".'
      );
    }

    const resolvedConfig =
      isEvidenceLookup && (!hasExternalCreds || dto.providerMode === 'local')
        ? this.aiOrchestrator.resolveConfig(settings, {
            mode: 'local_heuristic',
          })
        : externalCheck;

    const userMsg = await this.prisma.discussionMessage.create({
      data: {
        pointId,
        sender: DiscussionSenderEnum.user,
        messageType: DiscussionMessageTypeEnum.ai_chat,
        text: dto.text.trim(),
        tokensUsed: 0,
      },
    });

    const evidenceCodes = Array.isArray(point.evidenceIds)
      ? (point.evidenceIds as string[])
      : [];
    const [evidenceFindings, candidateVersionFindings] = await Promise.all([
      evidenceCodes.length > 0
        ? this.prisma.finding.findMany({
            where: {
              versionId: point.versionId,
              code: { in: evidenceCodes },
            },
            select: {
              code: true,
              quote: true,
              source: true,
              author: true,
              score: true,
              status: true,
              interactions: true,
            },
          })
        : Promise.resolve([]),
      resolvedConfig.mode === 'local_heuristic'
        ? this.prisma.finding.findMany({
            where: {
              versionId: point.versionId,
              isIncludedInAnalysis: true,
              status: { not: FindingStatusEnum.noise },
              ...(evidenceCodes.length > 0
                ? { code: { notIn: evidenceCodes } }
                : {}),
            },
            select: {
              code: true,
              quote: true,
              source: true,
              author: true,
              score: true,
              status: true,
              interactions: true,
            },
            orderBy: [{ score: 'desc' }, { interactions: 'desc' }],
            take: 40,
          })
        : Promise.resolve([]),
    ]);

    const baseTitle = point.editedTitle || point.title;
    const baseDesc = point.editedDescription || point.description;

    let replyText = '';
    let suggestedRevision: HumanTalkRevision | null = null;
    let tokensUsed = 0;

    try {
      const history = point.discussions.slice(-8).map((d) => ({
        sender: d.sender,
        type: d.messageType,
        text: d.text,
      }));

      const replyRes = await this.aiOrchestrator.generateHumanTalkReply({
        config: resolvedConfig,
        lang,
        point: {
          title: baseTitle,
          description: baseDesc,
          currentMoscow: point.suggestedMoscow,
          validationStatus: point.validationStatus,
        },
        evidenceFindings,
        candidateVersionFindings,
        chatHistory: history,
        researcherMessage: dto.text.trim(),
      });
      replyText = replyRes.replyText;
      suggestedRevision = replyRes.suggestedRevision;
      tokensUsed = replyRes.tokensUsed;
    } catch (err) {
      await this.prisma.discussionMessage.delete({ where: { id: userMsg.id } });
      const msg = err instanceof Error ? err.message : 'Koneksi ke LLM gagal';
      this.logger.warn(`LLM HumanTalk call failed: ${msg}`);
      throw new BadRequestException(`Gagal menghubungi Signal AI: ${msg}`);
    }

    if (!replyText) {
      await this.prisma.discussionMessage.delete({ where: { id: userMsg.id } });
      throw new BadRequestException(
        'Model AI mengembalikan respons kosong. Silakan coba ulangi.'
      );
    }

    const aiReply = await this.prisma.discussionMessage.create({
      data: {
        pointId,
        sender: DiscussionSenderEnum.ai,
        messageType: DiscussionMessageTypeEnum.ai_chat,
        text: replyText,
        tokensUsed,
        suggestedRevision: suggestedRevision
          ? (suggestedRevision as unknown as Prisma.InputJsonValue)
          : undefined,
      },
    });

    await this.events.emitWorkspaceEvent({
      type: 'point-updated',
      ownerId: userId,
      projectId: owned.projectId,
      versionId: owned.versionId,
    });

    return { userMessage: userMsg, aiReply };
  }

  async applyRevision(pointId: string, userId: string, messageId: string) {
    const owned = await this.ownership.assertPointOwner(pointId, userId);
    const msg = await this.prisma.discussionMessage.findUnique({
      where: { id: messageId },
    });
    if (!msg || msg.pointId !== pointId) {
      throw new NotFoundException(`Pesan revisi ${messageId} tidak ditemukan.`);
    }

    const rev = (msg.suggestedRevision || {}) as {
      title?: string;
      description?: string;
      suggestedMoscow?: string;
      decisionSummary?: string;
    };

    await this.prisma.discussionMessage.update({
      where: { id: messageId },
      data: { applied: true, resolved: true },
    });

    const updatedPoint = await this.prisma.extractedPoint.update({
      where: { id: pointId },
      data: {
        editedTitle: rev.title,
        editedDescription: rev.description,
        suggestedMoscow: rev.suggestedMoscow,
        decisionNote: rev.decisionSummary,
        moscowRevisionApplied: Boolean(rev.suggestedMoscow),
        validationStatus: 'edited',
      },
      include: { discussions: true },
    });

    await this.syncPointToMoscow(pointId);
    await this.events.emitWorkspaceEvent({
      type: 'point-updated',
      ownerId: userId,
      projectId: owned.projectId,
      versionId: owned.versionId,
    });
    return updatedPoint;
  }

  async resolvePoint(pointId: string, userId: string, dto: ResolvePointDto) {
    const owned = await this.ownership.assertPointOwner(pointId, userId);
    const existing = await this.prisma.extractedPoint.findUnique({
      where: { id: pointId },
    });
    if (!existing) {
      throw new NotFoundException(`Poin ${pointId} tidak ditemukan.`);
    }

    await this.prisma.discussionMessage.updateMany({
      where: { pointId },
      data: { resolved: true },
    });

    const updated = await this.prisma.extractedPoint.update({
      where: { id: pointId },
      data: {
        validationStatus:
          existing.validationStatus === 'pending'
            ? 'accurate'
            : existing.validationStatus,
        decisionNote: dto.decisionNote ?? existing.decisionNote,
        suggestedMoscow: dto.suggestedMoscow ?? existing.suggestedMoscow,
        moscowRevisionApplied:
          existing.moscowRevisionApplied || Boolean(dto.suggestedMoscow),
      },
      include: { discussions: true },
    });

    await this.syncPointToMoscow(pointId);
    await this.events.emitWorkspaceEvent({
      type: 'point-updated',
      ownerId: userId,
      projectId: owned.projectId,
      versionId: owned.versionId,
    });
    return updated;
  }

  async resolveMessage(
    pointId: string,
    messageId: string,
    userId: string,
    updates: { resolved?: boolean; text?: string }
  ) {
    const owned = await this.ownership.assertPointOwner(pointId, userId);
    const messages = await this.prisma.discussionMessage.findMany({
      where: { pointId },
      orderBy: { createdAt: 'asc' },
    });
    const idx = messages.findIndex((m) => m.id === messageId);
    if (idx === -1) {
      throw new NotFoundException(`Pesan ${messageId} tidak ditemukan.`);
    }
    const targetIds = [messageId];
    const current = messages[idx];
    const nextMsg = messages[idx + 1];
    if (
      updates.resolved !== undefined &&
      current.sender === 'user' &&
      current.messageType === DiscussionMessageTypeEnum.ai_chat &&
      nextMsg &&
      nextMsg.sender === 'ai' &&
      nextMsg.messageType === 'ai_chat'
    ) {
      targetIds.push(nextMsg.id);
    }

    if (updates.resolved !== undefined) {
      await this.prisma.discussionMessage.updateMany({
        where: { id: { in: targetIds } },
        data: { resolved: updates.resolved },
      });
    }

    if (typeof updates.text === 'string') {
      const cleaned = updates.text.trim();
      if (!cleaned) {
        throw new BadRequestException('Isi catatan tidak boleh kosong.');
      }
      await this.prisma.discussionMessage.update({
        where: { id: messageId },
        data: { text: cleaned },
      });
    }

    await this.events.emitWorkspaceEvent({
      type: 'point-updated',
      ownerId: userId,
      projectId: owned.projectId,
      versionId: owned.versionId,
    });
    return {
      id: messageId,
      resolved: updates.resolved ?? current.resolved,
      ...(typeof updates.text === 'string' ? { text: updates.text.trim() } : {}),
    };
  }

  async deleteMessage(pointId: string, messageId: string, userId: string) {
    const owned = await this.ownership.assertPointOwner(pointId, userId);
    const messages = await this.prisma.discussionMessage.findMany({
      where: { pointId },
      orderBy: { createdAt: 'asc' },
    });
    const idx = messages.findIndex((m) => m.id === messageId);
    if (idx === -1) {
      throw new NotFoundException(`Catatan atau pesan ${messageId} tidak ditemukan.`);
    }

    const targetIds = [messageId];
    const current = messages[idx];
    const nextMsg = messages[idx + 1];
    if (
      current.sender === 'user' &&
      current.messageType === 'ai_chat' &&
      nextMsg &&
      nextMsg.sender === 'ai' &&
      nextMsg.messageType === 'ai_chat'
    ) {
      targetIds.push(nextMsg.id);
    }

    await this.prisma.discussionMessage.deleteMany({
      where: { id: { in: targetIds } },
    });

    await this.events.emitWorkspaceEvent({
      type: 'point-updated',
      ownerId: userId,
      projectId: owned.projectId,
      versionId: owned.versionId,
    });
    return { deleted: true, id: messageId };
  }
}
