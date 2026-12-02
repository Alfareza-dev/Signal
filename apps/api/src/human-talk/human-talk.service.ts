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
    private readonly llmClient: LlmClientService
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

    if (existingMoscow) {
      await this.prisma.moscowItem.update({
        where: { id: existingMoscow.id },
        data: {
          title,
          notes,
          decisionNote: point.decisionNote,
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
          sourceType:
            point.validationStatus === 'manual' ? 'Manual' : 'Rekomendasi',
          sourcePointId: point.id,
        },
      });
    }
  }

  async createPoint(versionId: string, dto: CreatePointDto) {
    const version = await this.prisma.researchVersion.findUnique({
      where: { id: versionId },
    });
    if (!version) {
      throw new NotFoundException(`Versi ${versionId} tidak ditemukan.`);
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
    return point;
  }

  async updatePoint(id: string, dto: UpdatePointDto) {
    const existing = await this.prisma.extractedPoint.findUnique({
      where: { id },
    });
    if (!existing) {
      throw new NotFoundException(`Poin ${id} tidak ditemukan.`);
    }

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
    return updated;
  }

  async deletePoint(id: string) {
    const existing = await this.prisma.extractedPoint.findUnique({
      where: { id },
    });
    if (!existing) {
      throw new NotFoundException(`Poin ${id} tidak ditemukan.`);
    }
    await this.prisma.moscowItem.deleteMany({
      where: { versionId: existing.versionId, sourcePointId: id },
    });
    await this.prisma.extractedPoint.delete({ where: { id } });
    return { deleted: true, id };
  }

  async postMessage(pointId: string, dto: CreateMessageDto) {
    return this.addMessage(pointId, dto);
  }

  async addMessage(pointId: string, dto: CreateMessageDto) {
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

    const lang = settings?.synthesisLanguage === 'en' ? 'en' : 'id';
    const provider = settings?.llmProvider || 'gemini-flash-lite';
    const runtimeConfig: LlmRuntimeConfig = {
      llmProvider: provider,
      apiKey: settings?.apiKey || '',
      ollamaBaseUrl: settings?.ollamaBaseUrl || 'http://localhost:11434',
      temperature: settings?.temperature ?? 0.2,
      maxOutputTokens: settings?.maxOutputTokens ?? 1500,
      strictStructuredJson: settings?.strictStructuredJson ?? true,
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

    let replyText = '';
    let suggestedRevision: HumanTalkRevision | null = null;
    let tokensUsed = 0;

    if (this.llmClient.canCallProvider(runtimeConfig)) {
      try {
        const systemPrompt =
          lang === 'en'
            ? 'You are Signal AI, a senior UX Research & Product Strategy co-pilot. Discuss the candidate point grounded in the evidence quotes and chat history. Respond strictly with JSON: {"replyText":"...","suggestedRevision":{"title":"...","description":"...","suggestedMoscow":"Must-Have|Should-Have|Could-Have|Won\'t-Have","decisionSummary":"...","newPointIdea":{"title":"...","description":"...","suggestedMoscow":"Should-Have"}}}. Omit fields in suggestedRevision that do not need changing.'
            : 'Anda adalah Signal AI, co-pilot riset UX & strategi produk. Diskusikan poin kandidat berdasarkan bukti kutipan dan riwayat percakapan. Balas ketat dalam format JSON: {"replyText":"...","suggestedRevision":{"title":"...","description":"...","suggestedMoscow":"Must-Have|Should-Have|Could-Have|Won\'t-Have","decisionSummary":"...","newPointIdea":{"title":"...","description":"...","suggestedMoscow":"Should-Have"}}}. Kosongkan field pada suggestedRevision yang tidak perlu diubah.';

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
        this.logger.warn(
          `LLM HumanTalk call failed, using deterministic fallback: ${
            err instanceof Error ? err.message : ''
          }`
        );
      }
    }

    if (!replyText) {
      const suggestedTitle =
        lang === 'en'
          ? `Refine: ${baseTitle}`
          : `Perjelas solusi: ${baseTitle}`;
      replyText =
        lang === 'en'
          ? `Based on your note ("${dto.text.trim()}") and ${evidenceFindings.length} evidence quote(s), I recommend narrowing the scope and updating the MoSCoW priority if needed.`
          : `Berdasarkan masukan Anda ("${dto.text.trim()}") serta ${evidenceFindings.length} kutipan bukti, disarankan memperjelas kriteria solusi pada "${baseTitle}" agar siap dieksekusi di MoSCoW.`;
      suggestedRevision = {
        title: suggestedTitle,
        description: `${baseDesc} (Disepakati bersama Signal AI)`,
        suggestedMoscow: point.suggestedMoscow as HumanTalkRevision['suggestedMoscow'],
        decisionSummary: dto.text.trim(),
      };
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

    return { userMessage: userMsg, aiReply };
  }

  async applyRevision(pointId: string, messageId: string) {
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
    return updatedPoint;
  }

  async resolvePoint(pointId: string, dto: ResolvePointDto) {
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
    return updated;
  }
}
