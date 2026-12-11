'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Plus, X } from 'lucide-react';

interface NewVersionModalProps {
  isOpen: boolean;
  onClose: () => void;
  nextLabel: string;
  projectName: string;
  activeVersionLabel: string;
  activeKeywordsCount: number;
  onCreateVersion: (payload: {
    label: string;
    notes: string;
    mode: 'empty' | 'continue_keywords';
  }) => void | Promise<void>;
}

export function NewVersionModal({
  isOpen,
  onClose,
  nextLabel,
  projectName,
  activeVersionLabel,
  activeKeywordsCount,
  onCreateVersion,
}: NewVersionModalProps) {
  const [versionName, setVersionName] = useState(nextLabel);
  const [notes, setNotes] = useState('');
  const [mode, setMode] = useState<'empty' | 'continue_keywords'>(
    'continue_keywords'
  );

  useEffect(() => {
    if (isOpen) {
      setVersionName(nextLabel);
      setNotes('');
    }
  }, [isOpen, nextLabel]);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const sessionSeqRef = useRef(0);

  useEffect(() => {
    sessionSeqRef.current += 1;
    if (!isOpen) {
      setIsSubmitting(false);
      setSubmitError(null);
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    const seq = sessionSeqRef.current;
    setIsSubmitting(true);
    setSubmitError(null);
    try {
      await onCreateVersion({
        label: versionName.trim() || nextLabel,
        notes: notes.trim() || `Iterasi riset ${versionName.trim() || nextLabel}`,
        mode,
      });
      if (sessionSeqRef.current === seq) {
        onClose();
      }
    } catch (err) {
      if (sessionSeqRef.current !== seq) return;
      setSubmitError(
        err instanceof Error ? err.message : 'Gagal membuat versi baru.'
      );
    } finally {
      if (sessionSeqRef.current === seq) {
        setIsSubmitting(false);
      }
    }
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#111111]/35 backdrop-blur-[2px] p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md bg-[#F4EFE2] border border-[#DFD7C5] rounded-2xl shadow-[0_16px_40px_rgba(18,18,36,0.14)] overflow-hidden flex flex-col max-h-[90vh]"
      >
        <div className="px-6 py-4 border-b border-[#DFD7C5] bg-[#EFE9DA] flex items-start justify-between gap-4 shrink-0">
          <div className="min-w-0">
            <h3 className="text-sm font-bold text-[#18181B]">
              Buat Versi Baru ({nextLabel})
            </h3>
            <p className="text-xs text-[#52525B] mt-0.5 truncate">
              {projectName}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup dialog"
            className="p-1.5 rounded-lg text-[#52525B] hover:text-[#18181B] hover:bg-[#EFE9DA] transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4 overflow-y-auto">
          <div>
            <label
              htmlFor="new-version-name"
              className="block text-xs font-semibold text-[#18181B] mb-1.5"
            >
              Nama / Fokus Versi
            </label>
            <input
              id="new-version-name"
              type="text"
              required
              value={versionName}
              onChange={(e) => setVersionName(e.target.value)}
              placeholder={`${nextLabel} · Validasi Pasca Rilis`}
              className="w-full bg-[#FCFBF7] border border-[#D5CCB8] focus:border-[#1D28F2] focus:ring-2 focus:ring-[#1D28F2]/15 rounded-lg px-3 py-2 text-xs text-[#121224] placeholder:text-[#5B5A6E] focus:outline-none transition-colors"
            />
          </div>

          <div>
            <label
              htmlFor="new-version-notes"
              className="block text-xs font-semibold text-[#18181B] mb-1.5"
            >
              Deskripsi Singkat
            </label>
            <textarea
              id="new-version-notes"
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Contoh: Validasi pasca rilis perbaikan alur verifikasi..."
              className="w-full bg-[#FCFBF7] border border-[#D5CCB8] focus:border-[#1D28F2] focus:ring-2 focus:ring-[#1D28F2]/15 rounded-lg px-3 py-2 text-xs text-[#121224] placeholder:text-[#5B5A6E] focus:outline-none transition-colors resize-none"
            />
          </div>

          <div className="space-y-2">
            <label className="block text-xs font-semibold text-[#18181B]">
              Mode Awal Versi
            </label>

            <button
              type="button"
              onClick={() => setMode('empty')}
              className={`w-full text-left p-3.5 rounded-xl border transition-colors cursor-pointer ${
                mode === 'empty'
                  ? 'bg-[#EEF0FF]/70 border-[#1D28F2]'
                  : 'bg-[#FCFBF7] border-[#DFD7C5] hover:border-[#C7BDA8]'
              }`}
            >
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs font-semibold text-[#121224]">
                  Mulai Kosong
                </span>
                <span
                  className={`w-4 h-4 rounded-full border shrink-0 transition-all ${
                    mode === 'empty'
                      ? 'border-[5px] border-[#1D28F2]'
                      : 'border-[#CFC6B2]'
                  }`}
                />
              </div>
              <p className="text-[11px] text-[#52525B] mt-1">
                Versi baru bersih untuk menambah keyword dan temuan dari awal.
              </p>
            </button>

            <button
              type="button"
              onClick={() => setMode('continue_keywords')}
              className={`w-full text-left p-3.5 rounded-xl border transition-colors cursor-pointer ${
                mode === 'continue_keywords'
                  ? 'bg-[#EEF0FF]/70 border-[#1D28F2]'
                  : 'bg-[#FCFBF7] border-[#DFD7C5] hover:border-[#C7BDA8]'
              }`}
            >
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs font-semibold text-[#121224]">
                  Lanjutkan Keyword dari {activeVersionLabel} ({activeKeywordsCount} kw)
                </span>
                <span
                  className={`w-4 h-4 rounded-full border shrink-0 transition-all ${
                    mode === 'continue_keywords'
                      ? 'border-[5px] border-[#1D28F2]'
                      : 'border-[#CFC6B2]'
                  }`}
                />
              </div>
              <p className="text-[11px] text-[#52525B] mt-1">
                Menyalin daftar keyword &amp; jadwal aktif tanpa perlu mengetik ulang.
              </p>
            </button>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            {submitError && (
              <p className="text-xs font-medium text-rose-700 mr-auto">
                {submitError}
              </p>
            )}
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 rounded-xl border border-[#DFD7C5] bg-[#FCFBF7] text-xs font-semibold text-[#121224] hover:bg-[#EFE9DA] transition-colors cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#1D28F2] hover:bg-[#1620C9] text-white text-xs font-semibold transition-colors cursor-pointer shadow-sm disabled:opacity-60"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{isSubmitting ? 'Menyimpan...' : 'Buat Versi'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
