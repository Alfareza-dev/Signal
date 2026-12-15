'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ChevronDown,
  AlertCircle,
  Archive,
  CheckCircle2,
  Heart,
  Keyboard,
  MessageCircle,
  Wrench,
  X,
} from 'lucide-react';
import {
  calculateFindingScore,
  Finding,
  FindingStatus,
  hasContentMention,
  SourcePlatform,
  ThresholdConfig,
} from '@signal/shared';
import { InfoTooltip } from '@/components/ui';
import { getActiveKeywords, HighlightQuote } from './HighlightQuote';
import { DotMatrixPenguin } from './DotMatrixPenguin';
import { WildflowerAccents } from './WildflowerAccents';
import { SourceBadge } from './SourceBadge';

interface QuickTriageModalProps {
  isOpen: boolean;
  rawFindings: Finding[];
  thresholdConfig: ThresholdConfig;
  monitoredHandles?: string[];
  authorFreqMap?: Record<string, number>;
  onClose: () => void;
  onTriageItem: (findingId: string, nextStatus: FindingStatus) => void;
  onBulkTriage?: (findingIds: string[], nextStatus: FindingStatus) => void;
}

export function QuickTriageModal({
  isOpen,
  rawFindings,
  thresholdConfig,
  monitoredHandles = [],
  authorFreqMap,
  onClose,
  onTriageItem,
  onBulkTriage,
}: QuickTriageModalProps) {
  const [focusMode, setFocusMode] = useState<'all' | 'priority'>('all');
  const [sourceFilter, setSourceFilter] = useState<'All' | SourcePlatform>('All');

  const scoredQueue = useMemo(() => {
    return rawFindings.map((f) => ({
      finding: f,
      hasMention: hasContentMention(f.quote),
      score: calculateFindingScore(f, thresholdConfig, monitoredHandles, authorFreqMap),
    }));
  }, [rawFindings, thresholdConfig, monitoredHandles, authorFreqMap]);

  const priorityCount = useMemo(
    () => scoredQueue.filter((x) => x.hasMention).length,
    [scoredQueue]
  );

  const lowScoreIds = useMemo(
    () =>
      scoredQueue
        .filter((x) => !x.hasMention && !x.score.passedThreshold)
        .map((x) => x.finding.id),
    [scoredQueue]
  );

  const sourceCounts = useMemo(() => {
    const counts = new Map<SourcePlatform, number>();
    for (const f of rawFindings) {
      counts.set(f.source, (counts.get(f.source) ?? 0) + 1);
    }
    return counts;
  }, [rawFindings]);

  const availableSources = useMemo(
    () => Array.from(new Set(rawFindings.map((f) => f.source))),
    [rawFindings]
  );

  const filteredQueue = useMemo(() => {
    return scoredQueue
      .filter((x) => {
        if (focusMode === 'priority' && !x.hasMention) {
          return false;
        }
        if (sourceFilter !== 'All' && x.finding.source !== sourceFilter) {
          return false;
        }
        return true;
      })
      .sort((a, b) => b.score.totalScore - a.score.totalScore)
      .map((x) => x.finding);
  }, [scoredQueue, focusMode, sourceFilter]);

  const currentItem = filteredQueue[0] || null;
  const keywords = getActiveKeywords(thresholdConfig);

  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
        return;
      }
      if (!currentItem) return;
      if (e.key === '1') {
        onTriageItem(currentItem.id, 'Pain Point');
      } else if (e.key === '2') {
        onTriageItem(currentItem.id, 'Workaround');
      } else if (e.key === '3') {
        onTriageItem(currentItem.id, 'Positif / Delighter');
      } else if (e.key === '4') {
        onTriageItem(currentItem.id, 'Noise / Archived');
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, currentItem, onClose, onTriageItem]);

  if (!isOpen) return null;

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#121224]/35 backdrop-blur-[2px] p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl bg-[#F4EFE2] border border-[#DFD7C5] shadow-[0_16px_40px_rgba(18,18,36,0.14)] p-6 space-y-5"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-[#EAE5D6] text-[#121224] flex items-center justify-center shrink-0">
              <Keyboard className="w-4 h-4" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-[#121224]">
                Mode Pilah Manual
              </h2>
              <p className="text-xs text-[#5B5A6E]">
                {filteredQueue.length > 0
                  ? `Pelabelan manual cepat dengan shortcut keyboard 1-4 (bukan proses AI) · ${filteredQueue.length} temuan tersisa`
                  : 'Pelabelan manual cepat dengan shortcut keyboard 1-4 · Antrean filter saat ini kosong'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup mode pilah cepat"
            className="p-2 rounded-lg text-[#5B5A6E] hover:text-[#121224] hover:bg-[#EAE5D6] transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* High-Volume Focus Filter & Batch Noise Archive */}
        {rawFindings.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-xl bg-[#EFE9DA] border border-[#DFD7C5]">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setFocusMode('all')}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer ${
                  focusMode === 'all'
                    ? 'bg-[#1D28F2] text-white shadow-xs'
                    : 'bg-[#FCFBF7] text-[#4A4754] hover:text-[#121224]'
                }`}
              >
                Semua ({rawFindings.length})
              </button>
              <button
                type="button"
                onClick={() => setFocusMode('priority')}
                title="Temuan belum berlabel yang memuat @username di isi kutipan (diurutkan dari skor tertinggi)"
                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer ${
                  focusMode === 'priority'
                    ? 'bg-[#1A1AFF] text-white'
                    : 'bg-[#FCFBF7] text-[#5B5A6E] hover:text-[#121224]'
                }`}
              >
                Prioritas &amp; Mention ({priorityCount})
              </button>
              {availableSources.length > 1 && (
                <div className="relative inline-flex items-center shrink-0">
                  <select
                    value={sourceFilter}
                    onChange={(e) =>
                      setSourceFilter(e.target.value as 'All' | SourcePlatform)
                    }
                    aria-label="Filter sumber triage"
                    className="appearance-none h-7 pl-2.5 pr-7 rounded-lg bg-[#FCFBF7] border border-[#D5CCB8] hover:border-[#B9B6CC] text-[11px] font-semibold text-[#121224] focus:outline-none focus:border-[#1D28F2] cursor-pointer max-w-[195px] truncate transition-colors"
                  >
                    <option value="All">Semua Sumber ({rawFindings.length})</option>
                    {availableSources.map((src) => (
                      <option key={src} value={src}>
                        {src} ({sourceCounts.get(src) ?? 0})
                      </option>
                    ))}
                  </select>
                  <ChevronDown
                    aria-hidden="true"
                    className="w-3.5 h-3.5 pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-[#5B5A6E]"
                  />
                </div>
              )}
            </div>

            {onBulkTriage && lowScoreIds.length > 0 && (
              <button
                type="button"
                onClick={() => onBulkTriage(lowScoreIds, 'Noise / Archived')}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#FCFBF7] hover:bg-[#F4EFE2] border border-[#DFD7C5] text-[11px] font-semibold text-[#121224] cursor-pointer"
              >
                <Archive className="w-3 h-3 text-[#5B5A6E]" />
                <span>Arsipkan Skor Rendah ({lowScoreIds.length})</span>
              </button>
            )}
          </div>
        )}

        {/* Clean Progress Bar */}
        <div className="w-full h-1.5 bg-[#EAE5D6] rounded-full overflow-hidden">
          <motion.div
            className="h-full bg-[#1A1AFF]"
            initial={{ width: '15%' }}
            animate={{
              width: currentItem
                ? `${Math.max(15, 100 - filteredQueue.length * 8)}%`
                : '100%',
            }}
            transition={{ type: 'spring', stiffness: 120, damping: 20 }}
          />
        </div>

        {/* Focus Card Area (No Score Gimmick, No Folder) */}
        {currentItem ? (
          <div className="space-y-5">
            <AnimatePresence mode="wait">
              <motion.div
                key={currentItem.id}
                initial={{ opacity: 0, x: 30 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -40 }}
                transition={{ duration: 0.18 }}
                className="bg-[#FCFBF7] rounded-xl border border-[#DFD7C5] shadow-sm p-6 space-y-5"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <span className="text-xs font-mono font-semibold text-[#5B5A6E] bg-[#EAE5D6] px-2.5 py-1 rounded-md">
                      {currentItem.id}
                    </span>
                    <SourceBadge source={currentItem.source} />
                    <span className="text-xs text-[#5B5A6E]">
                      {currentItem.author}
                    </span>
                  </div>
                  <span className="text-xs text-[#5B5A6E]">
                    {currentItem.createdAt}
                  </span>
                </div>

                <p className="text-[16px] leading-relaxed font-medium text-[#121224]">
                  “
                  <HighlightQuote
                    text={currentItem.quote}
                    keywords={keywords}
                  />
                  ”
                </p>

                <div className="flex items-center gap-4 text-xs text-[#5B5A6E] pt-3 border-t border-[#DFD7C5]">
                  <span className="inline-flex items-center gap-1.5">
                    <Heart className="w-3.5 h-3.5 text-rose-500" />
                    {currentItem.likes ?? currentItem.interactions ?? 0}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <MessageCircle className="w-3.5 h-3.5 text-[#5B5A6E]" />
                    {currentItem.comments ?? 0}
                  </span>
                </div>
              </motion.div>
            </AnimatePresence>

            {/* 4 Soft-Tinted Semantic Classification Buttons */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <button
                type="button"
                onClick={() => onTriageItem(currentItem.id, 'Pain Point')}
                className="flex flex-col items-center justify-center gap-1 py-3 px-3 rounded-lg bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-600 hover:text-white hover:border-rose-600 text-xs font-semibold transition-colors cursor-pointer"
              >
                <AlertCircle className="w-4 h-4" />
                <span>1 · Pain Point</span>
              </button>

              <button
                type="button"
                onClick={() => onTriageItem(currentItem.id, 'Workaround')}
                className="flex flex-col items-center justify-center gap-1 py-3 px-3 rounded-lg bg-amber-50 text-amber-800 border border-amber-200 hover:bg-amber-500 hover:text-white hover:border-amber-500 text-xs font-semibold transition-colors cursor-pointer"
              >
                <Wrench className="w-4 h-4" />
                <span className="inline-flex items-center gap-1">
                  <span>2 · Workaround</span>
                  <InfoTooltip
                    text="Cara pengguna mengakali kendala saat fitur utama bermasalah"
                    position="top"
                  />
                </span>
              </button>

              <button
                type="button"
                onClick={() =>
                  onTriageItem(currentItem.id, 'Positif / Delighter')
                }
                className="flex flex-col items-center justify-center gap-1 py-3 px-3 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-600 hover:text-white hover:border-emerald-600 text-xs font-semibold transition-colors cursor-pointer"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>3 · Positif</span>
              </button>

              <button
                type="button"
                onClick={() => onTriageItem(currentItem.id, 'Noise / Archived')}
                className="flex flex-col items-center justify-center gap-1 py-3 px-3 rounded-lg bg-[#EAE5D6] text-zinc-700 border border-[#DFD7C5] hover:bg-zinc-700 hover:text-white hover:border-zinc-700 text-xs font-semibold transition-colors cursor-pointer"
              >
                <Archive className="w-4 h-4" />
                <span>4 · Arsipkan</span>
              </button>
            </div>
          </div>
        ) : rawFindings.length > 0 ? (
          <div className="bg-[#FCFBF7] rounded-xl border border-[#DFD7C5] p-6 text-center space-y-3">
            <p className="text-sm font-bold text-[#121224]">
              Tidak ada temuan Perlu Label Sentimen pada filter ini
            </p>
            <p className="text-xs text-[#5B5A6E]">
              Masih ada {rawFindings.length} temuan yang perlu label sentimen di filter lain.
            </p>
            <button
              type="button"
              onClick={() => {
                setFocusMode('all');
                setSourceFilter('All');
              }}
              className="px-4 py-2 rounded-lg bg-[#1A1AFF] hover:bg-[#0F0FD6] text-white text-xs font-semibold cursor-pointer"
            >
              Tampilkan Semua ({rawFindings.length})
            </button>
          </div>
        ) : (
          <motion.div
            initial={{ opacity: 0, scale: 0.96 }}
            animate={{ opacity: 1, scale: 1 }}
            className="bg-[#FCFBF7] rounded-xl border border-[#DFD7C5] p-8 text-center space-y-4"
          >
            <WildflowerAccents variant="corner" className="w-28 h-10 mx-auto" />
            <div className="flex justify-center">
              <DotMatrixPenguin mode="filled" size={88} />
            </div>
            <div className="space-y-1">
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md bg-emerald-50 text-emerald-700 text-xs font-semibold border border-emerald-200">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Semua Temuan Sudah Berlabel</span>
              </div>
              <h3 className="text-base font-bold text-[#121224] pt-1">
                Seluruh temuan sudah diberi label sentimen
              </h3>
              <p className="text-xs text-[#5B5A6E] max-w-sm mx-auto">
                Centang “Sertakan menjadi bahan analisa” pada temuan yang relevan untuk melanjutkan ke Empathy Map &amp; AI Synthesis.
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="px-5 py-2.5 rounded-lg bg-[#1A1AFF] hover:bg-[#0F0FD6] text-white text-xs font-semibold transition-colors cursor-pointer"
            >
              Selesai &amp; Kembali ke Hasil Temuan
            </button>
          </motion.div>
        )}
      </div>
    </div>
  );
}
