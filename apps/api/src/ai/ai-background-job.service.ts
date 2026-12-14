import { randomUUID } from 'node:crypto';
import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import {
  AiBulkJobKind,
  AiBulkJobStage,
  AiBulkJobStateDto,
} from '@signal/shared';
import { EventsService } from '../events/events.service';
import { OwnershipService } from '../prisma/ownership.service';
import {
  DEFAULT_LLM_RETRY_DELAYS_MS,
  isLlmCancelledError,
} from './llm-client.service';

interface StoredAiJob {
  ownerId: string;
  state: AiBulkJobStateDto;
  abortController: AbortController;
  cleanupTimer?: NodeJS.Timeout;
}

const FINISHED_JOB_TTL_MS = 15 * 60 * 1000;

@Injectable()
export class AiBackgroundJobService {
  private readonly logger = new Logger(AiBackgroundJobService.name);
  private readonly jobs = new Map<string, StoredAiJob>();

  constructor(
    private readonly events: EventsService,
    private readonly ownership: OwnershipService
  ) {}

  async getActiveJobsForVersion(
    versionId: string,
    ownerId: string
  ): Promise<AiBulkJobStateDto[]> {
    await this.ownership.assertVersionOwner(versionId, ownerId);
    const active: AiBulkJobStateDto[] = [];
    for (const entry of this.jobs.values()) {
      if (
        entry.ownerId === ownerId &&
        entry.state.versionId === versionId &&
        (entry.state.status === 'running' || entry.state.status === 'queued')
      ) {
        active.push({ ...entry.state });
      }
    }
    return active.sort((a, b) => a.startedAt.localeCompare(b.startedAt));
  }

  async getJob(
    versionId: string,
    jobId: string,
    ownerId: string
  ): Promise<AiBulkJobStateDto> {
    await this.ownership.assertVersionOwner(versionId, ownerId);
    const entry = this.jobs.get(jobId);
    if (
      !entry ||
      entry.ownerId !== ownerId ||
      entry.state.versionId !== versionId
    ) {
      throw new NotFoundException(`Job AI ${jobId} tidak ditemukan atau sudah kedaluwarsa.`);
    }
    return { ...entry.state };
  }

  findRunningJob(
    ownerId: string,
    versionId: string,
    kind: AiBulkJobKind
  ): AiBulkJobStateDto | null {
    for (const entry of this.jobs.values()) {
      if (
        entry.ownerId === ownerId &&
        entry.state.versionId === versionId &&
        entry.state.kind === kind &&
        (entry.state.status === 'running' || entry.state.status === 'queued')
      ) {
        return { ...entry.state };
      }
    }
    return null;
  }

  findRunningExternalJobForOwner(ownerId: string): AiBulkJobStateDto | null {
    for (const entry of this.jobs.values()) {
      if (
        entry.ownerId === ownerId &&
        entry.state.isExternal &&
        (entry.state.status === 'running' || entry.state.status === 'queued')
      ) {
        return { ...entry.state };
      }
    }
    return null;
  }

  async cancelJob(
    versionId: string,
    jobId: string,
    ownerId: string
  ): Promise<AiBulkJobStateDto> {
    const entry = this.jobs.get(jobId);
    if (
      !entry ||
      entry.ownerId !== ownerId ||
      entry.state.versionId !== versionId
    ) {
      throw new NotFoundException(`Job AI ${jobId} tidak ditemukan atau sudah kedaluwarsa.`);
    }

    if (
      entry.state.status === 'completed' ||
      entry.state.status === 'failed' ||
      entry.state.status === 'cancelled'
    ) {
      return { ...entry.state };
    }

    entry.abortController.abort();
    const finishedAt = new Date().toISOString();
    const processed = entry.state.processedItems;
    const cancelMsg =
      processed > 0
        ? `Proses AI dibatalkan setelah ${processed}/${entry.state.totalItems} temuan tersimpan.`
        : 'Proses AI dibatalkan oleh pengguna.';

    entry.state = {
      ...entry.state,
      status: 'cancelled',
      stage: 'cancelled',
      queuedItemIds: [],
      recentlyUpdatedItemIds: [],
      message: cancelMsg,
      updatedAt: finishedAt,
      finishedAt,
    };
    await this.emitProgress(ownerId, entry.state);
    this.scheduleCleanup(jobId);
    return { ...entry.state };
  }

  async launchJob<T extends Record<string, unknown>>(params: {
    ownerId: string;
    projectId: string;
    versionId: string;
    kind: AiBulkJobKind;
    totalItems: number;
    totalBatches: number;
    batchSize: number;
    provider?: string;
    model?: string;
    modelName?: string;
    isExternal?: boolean;
    stage?: AiBulkJobStage;
    queuedItemIds?: string[];
    initialMessage: string;
    runner: (ctx: {
      jobId: string;
      signal: AbortSignal;
      updateProgress: (
        patch: Partial<AiBulkJobStateDto>
      ) => Promise<void>;
    }) => Promise<{ message: string; result?: T }>;
  }): Promise<AiBulkJobStateDto> {
    const existing = this.findRunningJob(
      params.ownerId,
      params.versionId,
      params.kind
    );
    if (existing) {
      return existing;
    }
    if (params.isExternal) {
      const concurrentExternal = this.findRunningExternalJobForOwner(
        params.ownerId
      );
      if (concurrentExternal) {
        throw new ConflictException(
          'Proses AI eksternal lain masih berjalan. Tunggu hingga selesai atau batalkan terlebih dahulu agar tidak terkena batas concurrency provider AI.'
        );
      }
    }

    const now = new Date().toISOString();
    const jobId = `ai-${params.kind}-${randomUUID().slice(0, 8)}`;
    const abortController = new AbortController();
    const initialState: AiBulkJobStateDto = {
      jobId,
      versionId: params.versionId,
      projectId: params.projectId,
      kind: params.kind,
      status: 'running',
      stage: params.stage ?? 'preparing',
      totalItems: params.totalItems,
      processedItems: 0,
      totalBatches: Math.max(1, params.totalBatches),
      completedBatches: 0,
      currentBatch: params.totalBatches > 0 ? 1 : 0,
      batchSize: params.batchSize,
      provider: params.provider,
      model: params.model,
      modelName: params.modelName || params.model,
      isExternal: Boolean(params.isExternal),
      maxRetryAttempts: DEFAULT_LLM_RETRY_DELAYS_MS.length + 1,
      queuedItemIds: params.queuedItemIds,
      message: params.initialMessage,
      startedAt: now,
      updatedAt: now,
    };

    const stored: StoredAiJob = {
      ownerId: params.ownerId,
      state: initialState,
      abortController,
    };
    this.jobs.set(jobId, stored);

    await this.emitProgress(params.ownerId, initialState);

    const updateProgress = async (patch: Partial<AiBulkJobStateDto>) => {
      const current = this.jobs.get(jobId);
      if (!current || current.state.status === 'cancelled') return;
      current.state = {
        ...current.state,
        ...patch,
        updatedAt: new Date().toISOString(),
      };
      await this.emitProgress(params.ownerId, current.state);
    };

    void (async () => {
      try {
        const done = await params.runner({
          jobId,
          signal: abortController.signal,
          updateProgress,
        });
        const finishedAt = new Date().toISOString();
        const current = this.jobs.get(jobId);
        if (!current) return;
        if (current.state.status === 'cancelled' || abortController.signal.aborted) {
          if (current.state.status !== 'cancelled') {
            const processed = current.state.processedItems;
            current.state = {
              ...current.state,
              status: 'cancelled',
              stage: 'cancelled',
              queuedItemIds: [],
              recentlyUpdatedItemIds: [],
              message:
                processed > 0
                  ? `Proses AI dibatalkan setelah ${processed}/${current.state.totalItems} temuan tersimpan.`
                  : 'Proses AI dibatalkan oleh pengguna.',
              updatedAt: finishedAt,
              finishedAt,
            };
            await this.emitProgress(params.ownerId, current.state);
            this.scheduleCleanup(jobId);
          }
          return;
        }
        current.state = {
          ...current.state,
          status: 'completed',
          stage: 'completed',
          processedItems: current.state.totalItems,
          completedBatches: current.state.totalBatches,
          queuedItemIds: [],
          message: done.message,
          result: done.result,
          updatedAt: finishedAt,
          finishedAt,
        };
        await this.emitProgress(params.ownerId, current.state);
        this.scheduleCleanup(jobId);
      } catch (err) {
        const finishedAt = new Date().toISOString();
        const current = this.jobs.get(jobId);
        if (!current) return;
        if (isLlmCancelledError(err) || abortController.signal.aborted) {
          if (current.state.status !== 'cancelled') {
            const processed = current.state.processedItems;
            current.state = {
              ...current.state,
              status: 'cancelled',
              stage: 'cancelled',
              queuedItemIds: [],
              recentlyUpdatedItemIds: [],
              message:
                processed > 0
                  ? `Proses AI dibatalkan setelah ${processed}/${current.state.totalItems} temuan tersimpan.`
                  : 'Proses AI dibatalkan oleh pengguna.',
              updatedAt: finishedAt,
              finishedAt,
            };
            await this.emitProgress(params.ownerId, current.state);
          }
          this.scheduleCleanup(jobId);
          return;
        }
        const errorMessage =
          err instanceof Error
            ? err.message
            : 'Proses AI latar belakang mengalami kegagalan.';
        this.logger.warn(
          `AI background job ${jobId} (${params.kind}) failed: ${errorMessage}`
        );
        current.state = {
          ...current.state,
          status: 'failed',
          error: errorMessage,
          message: errorMessage,
          updatedAt: finishedAt,
          finishedAt,
        };
        await this.emitProgress(params.ownerId, current.state);
        this.scheduleCleanup(jobId);
      }
    })();

    return { ...initialState };
  }

  private async emitProgress(ownerId: string, state: AiBulkJobStateDto) {
    await this.events.emitWorkspaceEvent({
      type: 'ai-job-progress',
      ownerId,
      projectId: state.projectId,
      versionId: state.versionId,
      job: { ...state },
    });
  }

  private scheduleCleanup(jobId: string) {
    const entry = this.jobs.get(jobId);
    if (!entry) return;
    if (entry.cleanupTimer) clearTimeout(entry.cleanupTimer);
    entry.cleanupTimer = setTimeout(() => {
      this.jobs.delete(jobId);
    }, FINISHED_JOB_TTL_MS);
  }
}
