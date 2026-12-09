import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import {
  DiscussionMessageTypeEnum,
  DiscussionSenderEnum,
  Prisma,
} from '@prisma/client';
import { HumanTalkRevision } from '@signal/shared';
import { LlmClientService, LlmRuntimeConfig } from '../ai/llm-client.service';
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
    private readonly ownership: OwnershipService,
    private readonly events: EventsService
  ) {}

  private async syncPointToMoscow(pointId: string) {
    const point = await this.prisma.extractedPoint.findUnique({
      where: { id: pointId },
    });
    if (!point) return;

    const existingMoscow = await this.prisma.moscowItem.findFirst({
      where: { versionId: point.versionId, sourcePointId: point.id },
    });

    if (point.validationStatus === 'rejected') {
      if (existingMoscow) {
        await this.prisma.moscowItem.delete({
          where: { id: existingMoscow.id },
        });
      }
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
          category: point.moscowRevisionApplied ? category : undefined,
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
        moscowRevisionApplied: dto.moscowRevisionApplied,
      },
      include: { discussions: true },
    });

    await this.syncPointToMoscow(id);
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

    const userMsg = await this.prisma.discussionMessage.create({
      data: {
        pointId,
        sender: DiscussionSenderEnum.user,
        messageType:
          dto.messageType === 'ai_chat'
            ? DiscussionMessageTypeEnum.ai_chat
            : DiscussionMessageTypeEnum.note,
        text: dto.text.trim(),
        tokensUsed: 0,
      },
    });

    if (dto.messageType === 'note') {
      await this.events.emitWorkspaceEvent({
        type: 'point-updated',
        ownerId: userId,
        projectId: owned.projectId,
        versionId: owned.versionId,
      });
      return { userMessage: userMsg, aiReply: null };
    }

    // AI Chat mode: check guardrails
    const settings = await this.prisma.workspaceSetting.findUnique({
      where: { id: 'default' },
    });
    if (settings?.strictZeroAI) {
      throw new BadRequestException(
        'Strict 0% AI Mode aktif. Gunakan mode Catatan (0 token).'
      );
    }

    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
    const [aggTokens, monthVersions] = await Promise.all([
      this.prisma.discussionMessage.aggregate({
        where: { createdAt: { gte: monthStart } },
        _sum: { tokensUsed: true },
      }),
      this.prisma.researchVersion.findMany({
        where: { updatedAt: { gte: monthStart } },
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
        'Kuota token bulanan mencapai 100%. Sesuaikan konfigurasi token atau gunakan mode Catatan.'
      );
    }

    const lang = settings?.synthesisLanguage === 'en' ? 'en' : 'id';
    const provider = settings?.llmProvider || 'claude';
    const runtimeConfig: LlmRuntimeConfig = {
      llmProvider: provider,
      apiKey: decryptSecret(settings?.apiKey),
      llmBaseUrl: settings?.llmBaseUrl || '',
      llmModelName: settings?.llmModelName || '',
      ollamaBaseUrl: settings?.ollamaBaseUrl || 'http://localhost:11434',
      temperature: 0.2,
      maxOutputTokens: settings?.maxOutputTokens ?? 1500,
      strictStructuredJson: true,
    };

    const evidenceCodes = Array.isArray(point.evidenceIds)
      ? (point.evidenceIds as string[])
      : [];
    const evidenceFindings =
      evidenceCodes.length > 0
        ? await this.prisma.finding.findMany({
            where: {
              versionId: point.versionId,
              code: { in: evidenceCodes },
            },
            select: { code: true, quote: true, source: true, author: true },
          })
        : [];

    const baseTitle = point.editedTitle || point.title;
    const baseDesc = point.editedDescription || point.description;

    if (!this.llmClient.canCallProvider(runtimeConfig)) {
      await this.prisma.discussionMessage.delete({ where: { id: userMsg.id } });
      throw new BadRequestException(
        'API Key / AI Endpoint belum diatur di Pengaturan Workspace. Gunakan tombol Simpan Catatan (0 token) atau isi kredensial LLM terlebih dahulu.'
      );
    }

    let replyText = '';
    let suggestedRevision: HumanTalkRevision | null = null;
    let tokensUsed = 0;

    try {
      const systemPrompt =
        lang === 'en'
          ? 'You are Signal AI, a senior UX Research & Product Strategy co-pilot. Write your reply and all revision fields (replyText, title, description, decisionSummary) strictly in natural English grounded only in the provided real evidence quotes and chat history. Respond strictly with JSON: {"replyText":"...","suggestedRevision":{"title":"...","description":"...","suggestedMoscow":"Must-Have|Should-Have|Could-Have|Won\'t-Have","decisionSummary":"...","newPointIdea":{"title":"...","description":"...","suggestedMoscow":"Should-Have"}}}. Set suggestedRevision to null if no revision is needed.'
          : 'Anda adalah Signal AI, co-pilot riset UX & strategi produk. Tulis seluruh balasan dan bidang revisi (replyText, title, description, decisionSummary) dalam Bahasa Indonesia yang ringkas dan jelas berdasarkan kutipan bukti riil serta riwayat percakapan tanpa mengarang data. Balas ketat dalam format JSON: {"replyText":"...","suggestedRevision":{"title":"...","description":"...","suggestedMoscow":"Must-Have|Should-Have|Could-Have|Won\'t-Have","decisionSummary":"...","newPointIdea":{"title":"...","description":"...","suggestedMoscow":"Should-Have"}}}. Isi suggestedRevision dengan null bila tidak ada usulan perubahan.';

      const history = point.discussions.slice(-8).map((d) => ({
        sender: d.sender,
        type: d.messageType,
        text: d.text,
      }));

      const userPrompt = JSON.stringify({
        language: lang,
        point: {
          title: baseTitle,
          description: baseDesc,
          currentMoscow: point.suggestedMoscow,
          validationStatus: point.validationStatus,
        },
        evidenceQuotes: evidenceFindings,
        chatHistory: history,
        researcherMessage: dto.text.trim(),
      });

      const llmRes =
        await this.llmClient.completeJson<LlmHumanTalkReplyPayload>(
          systemPrompt,
          userPrompt,
          runtimeConfig
        );

      if (llmRes.data?.replyText) {
        replyText = llmRes.data.replyText.trim();
        suggestedRevision = llmRes.data.suggestedRevision ?? null;
        tokensUsed = llmRes.tokensUsed;
      } else if (llmRes.rawText.trim()) {
        replyText = llmRes.rawText.trim();
        tokensUsed = llmRes.tokensUsed;
      }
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

    await this.prisma.discussionMessage.update({
      where: { id: messageId },
      data: { applied: true, resolved: true },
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

    const updated = await this.prisma.extractedPoint.update({
      where: { id: pointId },
      data: {
        validationStatus:
          existing.validationStatus === 'pending'
            ? 'accurate'
            : existing.validationStatus,
        decisionNote: dto.decisionNote ?? existing.decisionNote,
        suggestedMoscow: dto.suggestedMoscow ?? existing.suggestedMoscow,
        moscowRevisionApplied: Boolean(dto.suggestedMoscow),
      },
      include: { discussions: true },
    });

    await this.prisma.discussionMessage.updateMany({
      where: { pointId },
      data: { resolved: true },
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
    resolved: boolean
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
      current.sender === 'user' &&
      nextMsg &&
      nextMsg.sender === 'ai' &&
      nextMsg.messageType === 'ai_chat'
    ) {
      targetIds.push(nextMsg.id);
    }

    await this.prisma.discussionMessage.updateMany({
      where: { id: { in: targetIds } },
      data: { resolved },
    });

    await this.events.emitWorkspaceEvent({
      type: 'point-updated',
      ownerId: userId,
      projectId: owned.projectId,
      versionId: owned.versionId,
    });
    return { id: messageId, resolved };
  }
}
