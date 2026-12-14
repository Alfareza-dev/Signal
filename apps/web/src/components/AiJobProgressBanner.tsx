'use client';

import { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  AlertTriangle,
  Clock,
  RefreshCw,
  X,
  XCircle,
} from 'lucide-react';
import type { AiBulkJobStateDto } from '@signal/shared';
import { DotMatrixPenguin } from './DotMatrixPenguin';

interface AiJobProgressBannerProps {
  job?: AiBulkJobStateDto | null;
  isActiveFallback?: boolean;
  fallbackMessage?: string;
  compact?: boolean;
  onCancel?: (job: AiBulkJobStateDto) => Promise<void> | void;
  isCancelling?: boolean;
  onDismiss?: () => void;
}

function formatDurationShort(totalSeconds: number): string {
  const sec = Math.max(0, Math.floor(totalSeconds));
  if (sec < 60) {
    return `${sec} dtk`;
  }
  const mins = Math.floor(sec / 60);
  const rem = sec % 60;
  return rem > 0 ? `${mins} mnt ${rem} dtk` : `${mins} mnt`;
}

function getStageBadgeMeta(job?: AiBulkJobStateDto | null): {
  label: string;
  className: string;
  barColorClass: string;
} {
  switch (job?.stage) {
    case 'retrying':
      return {
        label:
          job.retryAttempt && job.maxRetryAttempts
            ? `Coba Ulang ${job.retryAttempt + 1}/${job.maxRetryAttempts}`
            : 'Mencoba Ulang',
        className: 'bg-amber-50 text-amber-800 border-amber-300',
        barColorClass: 'bg-amber-500',
      };
    case 'saving':
      return {
        label: 'Menyimpan Hasil',
        className: 'bg-emerald-50 text-emerald-800 border-emerald-200',
        barColorClass: 'bg-[#1D28F2]',
      };
    case 'waiting_llm':
      return {
        label: job.isExternal ? 'Menunggu Model' : 'Memproses Lokal',
        className: 'bg-[#EEF0FF] text-[#1D28F2] border-[#CFD6FF]',
        barColorClass: 'bg-[#1D28F2]',
      };
    default:
      return {
        label: 'Menyiapkan',
        className: 'bg-[#F4EFE2] text-[#4E4C63] border-[#DFD7C5]',
        barColorClass: 'bg-[#1D28F2]',
      };
  }
}

export function AiJobProgressBanner({
  job,
  isActiveFallback = false,
  fallbackMessage = 'Memproses permintaan AI...',
  compact = false,
  onCancel,
  isCancelling = false,
  onDismiss,
}: AiJobProgressBannerProps) {
  const isRunning = Boolean(
    (job && (job.status === 'running' || job.status === 'queued')) ||
      isActiveFallback
  );
  const isFailed = job?.status === 'failed';
  const isCancelled = job?.status === 'cancelled';

  const fallbackStartRef = useRef<number | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    if (!isRunning) {
      fallbackStartRef.current = null;
      return;
    }
    if (!job?.startedAt && fallbackStartRef.current === null) {
      fallbackStartRef.current = Date.now();
    }
    setNowMs(Date.now());
    const timer = setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => clearInterval(timer);
  }, [isRunning, job?.startedAt]);

  if (!isRunning && !isFailed && !isCancelled) {
    return null;
  }

  if (isFailed && job) {
    return (
      <div
        className={`rounded-xl border border-rose-200 bg-rose-50/90 ${
          compact ? 'px-3.5 py-2.5' : 'p-4'
        } flex items-start justify-between gap-2.5 text-xs text-rose-800`}
      >
        <div className="flex items-start gap-2.5 min-w-0">
          <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
          <div className="min-w-0 space-y-0.5">
            <p className="font-semibold text-rose-900">Proses AI Gagal</p>
            <p className="text-[11.5px] leading-relaxed break-words">
              {job.error || job.message}
            </p>
          </div>
        </div>
        {onDismiss && (
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Tutup pemberitahuan"
            className="p-1 rounded-lg text-rose-600 hover:bg-rose-100 cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    );
  }

  if (isCancelled && job) {
    return (
      <div
        className={`rounded-xl border border-[#D8D0BE] bg-[#F7F3E8] ${
          compact ? 'px-3.5 py-2.5' : 'p-4'
        } flex items-start justify-between gap-2.5 text-xs text-[#4E4C63]`}
      >
        <div className="flex items-start gap-2.5 min-w-0">
          <XCircle className="w-4 h-4 text-[#6C6A82] shrink-0 mt-0.5" aria-hidden="true" />
          <div className="min-w-0 space-y-0.5">
            <p className="font-semibold text-[#121224]">Proses AI Dibatalkan</p>
            <p className="text-[11.5px] leading-relaxed break-words">
              {job.message}
            </p>
          </div>
        </div>
        {onDismiss && (
          <button
            type="button"
            onClick={onDismiss}
            className="px-3 py-1 rounded-full border border-[#D8D0BE] bg-[#FCFBF7] hover:bg-white text-[11px] font-medium text-[#121224] cursor-pointer shrink-0 transition-colors"
          >
            Tutup
          </button>
        )}
      </div>
    );
  }

  const total = job?.totalItems ?? 0;
  const processed = job?.processedItems ?? 0;
  const completedBatches = job?.completedBatches ?? 0;
  const currentBatch =
    job?.currentBatch ?? Math.min(job?.totalBatches ?? 1, completedBatches + 1);
  const totalBatches = job?.totalBatches ?? 1;
  const rawPct =
    total > 0 ? Math.min(100, Math.round((processed / total) * 100)) : 0;
  // Give Batch 1 a subtle minimum bar width so the shimmer feels alive before Batch 1 returns
  const visualPct = rawPct > 0 ? Math.max(8, rawPct) : 12;

  const startedAtMs = job?.startedAt
    ? new Date(job.startedAt).getTime()
    : fallbackStartRef.current ?? nowMs;
  const elapsedSec = Math.max(0, Math.floor((nowMs - startedAtMs) / 1000));

  let etaLabel: string | null = null;
  if (
    job &&
    completedBatches >= 1 &&
    processed > 0 &&
    total > processed &&
    elapsedSec >= 2
  ) {
    const remainingItems = total - processed;
    const estRemainingSec = Math.max(
      2,
      Math.round((elapsedSec / processed) * remainingItems)
    );
    etaLabel = `Est. sisa ~${formatDurationShort(estRemainingSec)}`;
  }

  const activeModelName = job?.modelName || job?.model;
  const stageMeta = getStageBadgeMeta(job);
  const showCancelButton = Boolean(isRunning && job && onCancel);

  return (
    <div
      className={`rounded-xl border border-[#CFD6FF] bg-[#FCFBF7] shadow-sm ${
        compact ? 'px-3.5 py-3 space-y-2.5' : 'p-4 space-y-3'
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-2.5">
        <div className="flex items-start gap-2.5 min-w-0 flex-1">
          <DotMatrixPenguin
            mode="morphing"
            size={compact ? 22 : 24}
            className="shrink-0 mt-0.5"
          />
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10.5px] font-semibold ${stageMeta.className}`}
              >
                {job?.stage === 'retrying' && (
                  <RefreshCw className="w-2.5 h-2.5 animate-spin" />
                )}
                <span>{stageMeta.label}</span>
              </span>
              {activeModelName && (
                <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-[#F4EFE2] border border-[#DFD7C5] text-[10.5px] font-mono font-medium text-[#121224]">
                  {activeModelName}
                </span>
              )}
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#F7F4EC] text-[10.5px] font-medium text-[#4E4C63] tabular-nums">
                <Clock className="w-2.5 h-2.5 text-[#6C6A82]" />
                <span>{formatDurationShort(elapsedSec)} berjalan</span>
              </span>
              {etaLabel && (
                <span className="text-[10.5px] font-medium text-[#5B5A6E] tabular-nums">
                  · {etaLabel}
                </span>
              )}
            </div>

            <p className="text-xs font-semibold text-[#121224] leading-snug">
              {job?.message || fallbackMessage}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {job && (
            <span className="text-[11px] font-mono font-semibold text-[#1D28F2] px-3 py-1 rounded-full bg-[#EEF0FF] border border-[#CFD6FF]/70 tabular-nums">
              Batch {Math.min(totalBatches, Math.max(1, currentBatch))}/
              {totalBatches} · {processed}/{total} ({rawPct}%)
            </span>
          )}
          {showCancelButton && job && (
            <button
              type="button"
              onClick={() => void onCancel?.(job)}
              disabled={isCancelling}
              className="inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium bg-rose-50/90 text-rose-700 border border-rose-200 hover:bg-rose-100 hover:border-rose-300 transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-wait"
            >
              <X className="w-3.5 h-3.5" />
              <span>{isCancelling ? 'Membatalkan...' : 'Batalkan'}</span>
            </button>
          )}
        </div>
      </div>

      <div className="relative h-2 w-full rounded-full bg-[#ECE6D8] overflow-hidden">
        <motion.div
          className={`relative h-full rounded-full overflow-hidden transition-colors duration-300 ${stageMeta.barColorClass}`}
          initial={{ width: '10%' }}
          animate={{ width: `${visualPct}%` }}
          transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
        >
          <motion.div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-r from-transparent via-white/45 to-transparent"
            animate={{ x: ['-100%', '200%'] }}
            transition={{
              repeat: Infinity,
              duration: 1.4,
              ease: 'linear',
            }}
          />
        </motion.div>
      </div>
    </div>
  );
}
