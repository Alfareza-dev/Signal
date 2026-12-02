'use client';

import React, { useEffect } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertCircle,
  Archive,
  CheckCircle2,
  Heart,
  MessageCircle,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import { Finding, FindingStatus, ThresholdConfig } from '@/types/problemhub';
import { getActiveKeywords, HighlightQuote } from './HighlightQuote';
import { DotMatrixPenguin } from './DotMatrixPenguin';
import { WildflowerAccents } from './WildflowerAccents';
import { SourceBadge } from './SourceBadge';

interface QuickTriageModalProps {
  isOpen: boolean;
  rawFindings: Finding[];
  thresholdConfig: ThresholdConfig;
  onClose: () => void;
  onTriageItem: (findingId: string, nextStatus: FindingStatus) => void;
}

export function QuickTriageModal({
  isOpen,
  rawFindings,
  thresholdConfig,
  onClose,
  onTriageItem,
}: QuickTriageModalProps) {
  const currentItem = rawFindings[0] || null;
  const keywords = getActiveKeywords(thresholdConfig);

  useEffect(() => {
    if (!isOpen || !currentItem) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
        return;
      }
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
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 backdrop-blur-[2px] p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl rounded-2xl bg-[#FBF8F0] border border-[#121224] shadow-2xl p-6 space-y-5 overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-[#EAE5D6] text-[#121224] flex items-center justify-center shrink-0">
              <Zap className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-[#121224]">
                Mode Triage Cepat
              </h2>
              <p className="text-xs text-[#5B5A6E]">
                {rawFindings.length > 0
                  ? `${rawFindings.length} temuan tersisa · Tekan tombol 1–4 di keyboard`
                  : 'Semua temuan Raw selesai dipilah'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-[#5B5A6E] hover:text-[#121224] hover:bg-[#EAE5D6] transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Clean Progress Bar */}
        <div className="w-full h-1.5 bg-[#EAE5D6] rounded-full overflow-hidden">
          <motion.div
            className="h-full bg-[#1A1AFF]"
            initial={{ width: '15%' }}
            animate={{
              width: currentItem
                ? `${Math.max(15, 100 - rawFindings.length * 12)}%`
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
                className="bg-[#FBF8F0] rounded-xl border border-[#121224] shadow-sm p-6 space-y-5"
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

                <div className="flex items-center gap-4 text-xs text-[#5B5A6E] pt-3 border-t border-[#121224]">
                  <span className="inline-flex items-center gap-1.5">
                    <Heart className="w-3.5 h-3.5 text-rose-500" />
                    {currentItem.likes ?? currentItem.interactions ?? 18}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <MessageCircle className="w-3.5 h-3.5 text-[#5B5A6E]" />
                    {currentItem.comments ?? 3}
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
                <span>2 · Workaround</span>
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
                className="flex flex-col items-center justify-center gap-1 py-3 px-3 rounded-lg bg-[#EAE5D6] text-zinc-700 border border-[#121224] hover:bg-zinc-700 hover:text-white hover:border-zinc-700 text-xs font-semibold transition-colors cursor-pointer"
              >
                <Archive className="w-4 h-4" />
                <span>4 · Noise</span>
              </button>
            </div>
          </div>
        ) : (
          <motion.div
            initial={{ opacity: 0, scale: 0.96 }}
            animate={{ opacity: 1, scale: 1 }}
            className="bg-[#F4EFE2] rounded-xl border border-[#121224] p-8 text-center space-y-4"
          >
            <WildflowerAccents variant="corner" className="w-28 h-10 mx-auto" />
            <div className="flex justify-center">
              <DotMatrixPenguin mode="filled" size={88} />
            </div>
            <div className="space-y-1">
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md bg-emerald-50 text-emerald-700 text-xs font-semibold border border-emerald-200">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Inbox Triage Bersih</span>
              </div>
              <h3 className="text-base font-bold text-[#121224] pt-1">
                Semua temuan Raw sudah selesai di-triage
              </h3>
              <p className="text-xs text-[#5B5A6E] max-w-sm mx-auto">
                Data siap dipetakan ke Empathy Map atau langsung dikelompokkan di AI Synthesis.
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
