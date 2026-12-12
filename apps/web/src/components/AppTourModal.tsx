'use client';

import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  FolderPlus,
  Layers,
  Plug,
  Tags,
  X,
} from 'lucide-react';

export const APP_TOUR_STORAGE_KEY = 'signal_app_tour_completed_v1';

interface TourStep {
  number: number;
  tag: string;
  title: string;
  description: string;
  tip: string;
  Icon: React.ComponentType<{ className?: string; 'aria-hidden'?: boolean }>;
}

const TOUR_STEPS: TourStep[] = [
  {
    number: 1,
    tag: 'Langkah 1 · Persiapan Koneksi',
    title: 'Hubungkan Akun Media Sosial',
    description:
      'Pasang dan sinkronkan akun media sosial Anda melalui extension Signal Connector agar diskusi dari X, Instagram, TikTok, Threads, dan Facebook dapat ditarik.',
    tip: 'Buka menu Pengaturan > Sumber Data untuk mengunduh extension dan mengecek status sesi.',
    Icon: Plug,
  },
  {
    number: 2,
    tag: 'Langkah 2 · Setup Riset',
    title: 'Buat Project & Tentukan Target',
    description:
      'Buat project riset baru lalu tambahkan keyword pencarian, aplikasi Play Store, atau @akun pantauan (Deteksi Mention) yang ingin dipantau.',
    tip: 'Gunakan tab Keyword untuk menjadwalkan penarikan otomatis maupun menarik ulang data per platform.',
    Icon: FolderPlus,
  },
  {
    number: 3,
    tag: 'Langkah 3 · Kurasi Sentimen',
    title: 'Beri Label Sentimen & Arsipkan Noise',
    description:
      'Di tab Hasil Temuan, beri label sentimen (Kendala, Solusi Sementara, atau Apresiasi) dan arsipkan opini promosi atau komentar yang tidak relevan.',
    tip: 'Gunakan tombol "Labeli Otomatis" untuk memilah temuan yang belum berlabel satu per satu dengan cepat.',
    Icon: Tags,
  },
  {
    number: 4,
    tag: 'Langkah 4 · Bahan Analisa',
    title: 'Pilih Bahan Analisa untuk Clustering Otomatis',
    description:
      'Centang "Sertakan ke Analisa" pada temuan pilihan Anda (atau gunakan aksi massal). Pengelompokan topik (clustering) akan diperbarui otomatis.',
    tip: 'Hanya temuan yang dicentang yang akan masuk ke Peta Empati, Topik & Ringkasan AI, Prioritas Rencana, dan Laporan Akhir.',
    Icon: CheckSquare,
  },
  {
    number: 5,
    tag: 'Langkah 5 · Insight & Prioritas',
    title: 'Susun Ringkasan AI hingga Laporan Akhir',
    description:
      'Olah topik menjadi ringkasan di Topik & Ringkasan AI, tinjau di Tinjau & Diskusi, susun urutan di Prioritas Rencana, lalu cetak Laporan Akhir.',
    tip: 'Anda bisa membuka panduan ini kapan saja melalui tombol "? Panduan" di bilah atas.',
    Icon: Layers,
  },
];

interface AppTourModalProps {
  isOpen: boolean;
  onClose: () => void;
  onComplete: () => void;
}

export function AppTourModal({
  isOpen,
  onClose,
  onComplete,
}: AppTourModalProps) {
  const [stepIdx, setStepIdx] = useState(0);

  useEffect(() => {
    if (isOpen) {
      setStepIdx(0);
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      } else if (e.key === 'ArrowRight') {
        setStepIdx((prev) =>
          prev < TOUR_STEPS.length - 1 ? prev + 1 : prev
        );
      } else if (e.key === 'ArrowLeft') {
        setStepIdx((prev) => (prev > 0 ? prev - 1 : prev));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const step = TOUR_STEPS[stepIdx] || TOUR_STEPS[0];
  const StepIcon = step.Icon;
  const isLast = stepIdx === TOUR_STEPS.length - 1;

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#121224]/40 backdrop-blur-[2px] p-4"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Panduan Penggunaan Signal"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg bg-[#FCFBF7] border border-[#DFD7C5] rounded-2xl shadow-[0_20px_48px_rgba(18,18,36,0.18)] overflow-hidden"
      >
        {/* Header */}
        <div className="px-6 py-4 bg-[#EFE9DA] border-b border-[#DFD7C5] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="inline-flex items-center justify-center w-8 h-8 rounded-xl bg-[#1D28F2] text-white shrink-0">
              <StepIcon className="w-4 h-4" aria-hidden={true} />
            </span>
            <div className="min-w-0">
              <p className="font-mono text-[10.5px] font-semibold uppercase tracking-wider text-[#1D28F2]">
                {step.tag}
              </p>
              <h2 className="text-sm font-bold text-[#121224] truncate">
                Panduan Alur Riset Signal
              </h2>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup panduan"
            className="p-1.5 rounded-xl border border-[#DFD7C5] bg-[#FCFBF7] hover:bg-[#F4EFE2] text-[#4A4754] hover:text-[#121224] transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 space-y-4">
          {/* Step Progress Pills */}
          <div className="flex items-center gap-1.5">
            {TOUR_STEPS.map((s, idx) => (
              <button
                key={s.number}
                type="button"
                onClick={() => setStepIdx(idx)}
                aria-label={`Langkah ${s.number}: ${s.title}`}
                className={`h-1.5 rounded-full transition-all cursor-pointer ${
                  idx === stepIdx
                    ? 'flex-1 bg-[#1D28F2]'
                    : idx < stepIdx
                    ? 'w-7 bg-[#1D28F2]/40'
                    : 'w-7 bg-[#DFD7C5]'
                }`}
              />
            ))}
          </div>

          <div className="space-y-2 pt-1">
            <h3 className="disp text-lg font-bold text-[#121224] tracking-tight">
              {step.title}
            </h3>
            <p className="text-[13px] text-[#4A4754] leading-relaxed">
              {step.description}
            </p>
          </div>

          <div className="p-3.5 rounded-xl bg-[#F4EFE2] border border-[#DFD7C5] text-xs text-[#121224] leading-relaxed">
            <span className="font-semibold text-[#1D28F2]">Tips: </span>
            <span className="text-[#4A4754]">{step.tip}</span>
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-3.5 bg-[#EFE9DA] border-t border-[#DFD7C5] flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={onComplete}
            className="text-xs font-medium text-[#5B5A6E] hover:text-[#121224] cursor-pointer transition-colors"
          >
            Lewati Panduan
          </button>

          <div className="flex items-center gap-2">
            {stepIdx > 0 && (
              <button
                type="button"
                onClick={() => setStepIdx((i) => Math.max(0, i - 1))}
                className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-[#D5CCB8] bg-[#FCFBF7] hover:bg-[#F4EFE2] text-xs font-semibold text-[#121224] cursor-pointer transition-colors"
              >
                <ChevronLeft className="w-3.5 h-3.5" aria-hidden={true} />
                <span>Sebelumnya</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                if (isLast) {
                  onComplete();
                } else {
                  setStepIdx((i) => Math.min(TOUR_STEPS.length - 1, i + 1));
                }
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#1D28F2] hover:bg-[#1520D6] text-white text-xs font-semibold cursor-pointer transition-colors shadow-xs"
            >
              {isLast ? (
                <>
                  <CheckCircle2 className="w-3.5 h-3.5" aria-hidden={true} />
                  <span>Mulai Riset</span>
                </>
              ) : (
                <>
                  <span>Lanjut</span>
                  <ChevronRight className="w-3.5 h-3.5" aria-hidden={true} />
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
