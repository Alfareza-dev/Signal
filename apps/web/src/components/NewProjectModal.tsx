'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronRight,
  Plus,
  X,
} from 'lucide-react';
import { getChannelReadiness } from '@signal/shared';
import { SourcePlatform, WorkspaceSettings } from '@/types/problemhub';
import { SourceIcon } from './SourceBadge';

export interface CreateProjectWizardPayload {
  name: string;
  description: string;
  initialKeywords: string[];
  sources: SourcePlatform[];
  autoSync: boolean;
  targetPerChannel: number;
}

interface NewProjectModalProps {
  isOpen: boolean;
  settings?: WorkspaceSettings;
  onClose: () => void;
  onCreateProject: (payload: CreateProjectWizardPayload) => void | Promise<void>;
}

const SOURCE_OPTIONS: Array<{ value: SourcePlatform; label: string }> = [
  { value: 'Play Store', label: 'Play Store' },
  { value: 'TikTok', label: 'TikTok' },
  { value: 'X / Twitter', label: 'X / Twitter' },
  { value: 'Instagram', label: 'Instagram' },
  { value: 'Threads', label: 'Threads' },
  { value: 'Jurnal (OpenAlex)', label: 'Jurnal (OpenAlex)' },
];

const TARGET_PRESETS = [25, 50, 100] as const;

function parseCommaKeywords(raw: string): string[] {
  return raw
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
}

function mergeUniqueKeywords(existing: string[], incoming: string[]): string[] {
  const result = [...existing];
  const seen = new Set(existing.map((k) => k.toLowerCase()));
  for (const item of incoming) {
    const clean = item.trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(clean);
  }
  return result;
}

export function NewProjectModal({
  isOpen,
  settings,
  onClose,
  onCreateProject,
}: NewProjectModalProps) {
  const [step, setStep] = useState<1 | 2>(1);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');

  const [keywordDraft, setKeywordDraft] = useState('');
  const [initialKeywords, setInitialKeywords] = useState<string[]>([]);
  const [selectedSources, setSelectedSources] = useState<SourcePlatform[]>([
    'Play Store',
    'Jurnal (OpenAlex)',
  ]);
  const [autoSync, setAutoSync] = useState(true);
  const [targetPerChannel, setTargetPerChannel] = useState<number>(25);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const nameInputRef = useRef<HTMLInputElement>(null);
  const keywordInputRef = useRef<HTMLInputElement>(null);

  const defaultReadySources = useMemo<SourcePlatform[]>(() => {
    const ready = SOURCE_OPTIONS.filter((opt) => {
      const readiness = getChannelReadiness(opt.value, settings);
      return (
        readiness.ready &&
        (readiness.reason === 'free_ready' ||
          readiness.reason === 'session_active')
      );
    }).map((opt) => opt.value);
    return ready.length > 0 ? ready : ['Play Store', 'Jurnal (OpenAlex)'];
  }, [settings]);

  // Reset form state & seed ready channels only when modal opens/closes
  useEffect(() => {
    if (!isOpen) {
      setStep(1);
      setName('');
      setDescription('');
      setKeywordDraft('');
      setInitialKeywords([]);
      setAutoSync(true);
      setTargetPerChannel(25);
      setIsSubmitting(false);
      setSubmitError(null);
      return;
    }

    setSelectedSources(defaultReadySources);
  }, [defaultReadySources, isOpen]);

  // Escape handler
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSubmitting) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, isSubmitting, onClose]);

  useEffect(() => {
    if (!isOpen) return;
    const id = window.setTimeout(() => {
      if (step === 1) {
        nameInputRef.current?.focus();
      } else {
        keywordInputRef.current?.focus();
      }
    }, 30);
    return () => window.clearTimeout(id);
  }, [isOpen, step]);

  const resolvedKeywords = useMemo(
    () => mergeUniqueKeywords(initialKeywords, parseCommaKeywords(keywordDraft)),
    [initialKeywords, keywordDraft]
  );
  const hasAnyKeyword = resolvedKeywords.length > 0;
  const willAutoSync = hasAnyKeyword && autoSync;

  if (!isOpen) return null;

  const handleAddKeywordChip = () => {
    const parsed = parseCommaKeywords(keywordDraft);
    if (parsed.length === 0) return;
    setInitialKeywords((prev) => mergeUniqueKeywords(prev, parsed));
    setKeywordDraft('');
    setSubmitError(null);
    keywordInputRef.current?.focus();
  };

  const handleRemoveKeywordChip = (kw: string) => {
    setInitialKeywords((prev) => prev.filter((item) => item !== kw));
  };

  const toggleSource = (src: SourcePlatform) => {
    setSelectedSources((prev) =>
      prev.includes(src) ? prev.filter((item) => item !== src) : [...prev, src]
    );
    setSubmitError(null);
  };

  const handleGoStep2 = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setSubmitError('Nama project wajib diisi.');
      nameInputRef.current?.focus();
      return;
    }
    setSubmitError(null);
    setStep(2);
  };

  const executeSubmit = async (skipKeywords = false) => {
    const cleanName = name.trim();
    if (!cleanName) {
      setStep(1);
      setSubmitError('Nama project wajib diisi.');
      nameInputRef.current?.focus();
      return;
    }
    if (isSubmitting) return;

    const finalKeywords = skipKeywords ? [] : resolvedKeywords;
    if (
      !skipKeywords &&
      finalKeywords.length > 0 &&
      selectedSources.length === 0
    ) {
      setSubmitError('Pilih minimal 1 sumber data penarikan.');
      return;
    }

    setIsSubmitting(true);
    setSubmitError(null);
    try {
      await onCreateProject({
        name: cleanName,
        description: description.trim(),
        initialKeywords: finalKeywords,
        sources: selectedSources,
        autoSync: !skipKeywords && finalKeywords.length > 0 && autoSync,
        targetPerChannel,
      });
      onClose();
    } catch (err) {
      setSubmitError(
        err instanceof Error ? err.message : 'Gagal membuat project baru.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      onClick={() => !isSubmitting && onClose()}
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#121224]/35 backdrop-blur-[1px] p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl bg-[#F4EFE2] rounded-2xl border border-[#DFD7C5] shadow-[0_16px_40px_rgba(18,18,36,0.16)] overflow-hidden"
      >
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-[#DFD7C5] bg-[#EFE9DA] flex items-center justify-between">
          <h2 className="disp text-sm font-bold text-[#121224]">
            Buat Project Riset Baru
          </h2>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onClose}
            aria-label="Tutup dialog"
            className="p-1.5 rounded-lg text-[#5B5A6E] hover:text-[#121224] hover:bg-[#EAE5D6] transition-colors cursor-pointer disabled:opacity-50"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* 2-Step Indicator */}
        <div className="px-5 py-2.5 border-b border-[#DFD7C5] bg-[#FCFBF7]/80 flex items-center gap-2 text-xs">
          <button
            type="button"
            disabled={isSubmitting}
            onClick={() => {
              if (step === 2) {
                setSubmitError(null);
                setStep(1);
              }
            }}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg font-semibold transition-colors ${
              step === 1
                ? 'bg-[#EEF0FF] text-[#1D28F2] border border-[#CFD6FF]'
                : 'text-[#121224] hover:bg-[#EFE9DA] cursor-pointer'
            }`}
          >
            {step === 2 && (
              <Check
                className="w-3.5 h-3.5 text-emerald-700"
                aria-hidden="true"
              />
            )}
            <span>1. Identitas Project</span>
          </button>

          <ChevronRight
            className="w-3.5 h-3.5 text-[#8C857B] shrink-0"
            aria-hidden="true"
          />

          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg font-semibold ${
              step === 2
                ? 'bg-[#EEF0FF] text-[#1D28F2] border border-[#CFD6FF]'
                : 'text-[#6B645C]'
            }`}
          >
            <span>2. Keyword &amp; Sumber Data</span>
          </span>
        </div>

        {step === 1 ? (
          <form onSubmit={handleGoStep2} className="p-5 space-y-4">
            <div>
              <label
                htmlFor="new-project-name"
                className="block text-xs font-semibold text-[#121224] mb-1.5"
              >
                Nama Project
              </label>
              <input
                ref={nameInputRef}
                id="new-project-name"
                type="text"
                autoFocus
                required
                value={name}
                onChange={(e) => {
                  setSubmitError(null);
                  setName(e.target.value);
                }}
                placeholder="Contoh: Riset Pembayaran QRIS"
                className="w-full h-10 bg-[#FCFBF7] border border-[#D5CCB8] rounded-xl px-3.5 text-xs text-[#121224] placeholder:text-[#6B645C] focus:border-[#1D28F2] focus:ring-2 focus:ring-[#1D28F2]/15 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="new-project-desc"
                className="block text-xs font-semibold text-[#121224] mb-1.5"
              >
                Deskripsi Singkat (Opsional)
              </label>
              <textarea
                id="new-project-desc"
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Fokus eksplorasi kendala dan segmen pengguna..."
                className="w-full bg-[#FCFBF7] border border-[#D5CCB8] rounded-xl px-3.5 py-2.5 text-xs text-[#121224] placeholder:text-[#6B645C] focus:border-[#1D28F2] focus:ring-2 focus:ring-[#1D28F2]/15 focus:outline-none resize-none"
              />
            </div>

            {submitError && (
              <p className="text-xs font-medium text-rose-700">{submitError}</p>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#DFD7C5]">
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => void executeSubmit(true)}
                className="text-xs font-medium text-[#5B5A6E] hover:text-[#1D28F2] hover:underline underline-offset-2 cursor-pointer disabled:opacity-50"
              >
                Lewati, buat project kosong
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={onClose}
                  className="px-3.5 h-9.5 rounded-xl border border-[#DFD7C5] bg-[#FCFBF7] text-xs font-semibold text-[#121224] hover:bg-[#EFE9DA] transition-colors cursor-pointer disabled:opacity-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="inline-flex items-center gap-1.5 px-4 h-9.5 rounded-xl bg-[#1D28F2] hover:bg-[#1620C9] text-white text-xs font-semibold shadow-sm transition-colors cursor-pointer disabled:opacity-60"
                >
                  <span>Lanjut: Atur Keyword</span>
                  <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
          </form>
        ) : (
          <div className="p-5 space-y-4">
            {/* Input Tambah Keyword Cepat */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="wizard-keyword-input"
                  className="block text-xs font-semibold text-[#121224]"
                >
                  Keyword Riset Awal
                </label>
                <span className="text-[11px] text-[#6B645C]">
                  Pisahkan dengan koma untuk banyak keyword
                </span>
              </div>
              <div className="flex items-center gap-2">
                <input
                  ref={keywordInputRef}
                  id="wizard-keyword-input"
                  type="text"
                  value={keywordDraft}
                  onChange={(e) => {
                    setSubmitError(null);
                    setKeywordDraft(e.target.value);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddKeywordChip();
                    }
                  }}
                  placeholder="Misal: gagal bayar, otp lama, saldo terpotong..."
                  className="flex-1 min-w-0 h-10 bg-[#FCFBF7] border border-[#D5CCB8] rounded-xl px-3.5 text-xs text-[#121224] placeholder:text-[#6B645C] focus:border-[#1D28F2] focus:ring-2 focus:ring-[#1D28F2]/15 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={handleAddKeywordChip}
                  disabled={!keywordDraft.trim()}
                  className="h-10 px-3.5 rounded-xl border border-[#D5CCB8] bg-[#FCFBF7] hover:border-[#1D28F2] hover:text-[#1D28F2] text-xs font-semibold text-[#121224] inline-flex items-center gap-1 transition-colors cursor-pointer disabled:opacity-50 shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Tambah</span>
                </button>
              </div>

              {initialKeywords.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {initialKeywords.map((kw) => (
                    <span
                      key={kw}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#FCFBF7] border border-[#D5CCB8] text-xs font-medium text-[#121224]"
                    >
                      <span>{kw}</span>
                      <button
                        type="button"
                        onClick={() => handleRemoveKeywordChip(kw)}
                        aria-label={`Hapus keyword ${kw}`}
                        className="text-[#6B645C] hover:text-rose-600 cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>

            {/* Grid 2x3 Sumber Data Penarikan */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#121224]">
                  Sumber Data Penarikan
                </span>
                <span className="text-[11px] text-[#6B645C]">
                  {selectedSources.length} dipilih
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {SOURCE_OPTIONS.map((opt) => {
                  const selected = selectedSources.includes(opt.value);
                  const readiness = getChannelReadiness(opt.value, settings);
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => toggleSource(opt.value)}
                      className={`w-full min-h-[52px] px-3.5 py-2.5 rounded-xl border text-left flex items-center justify-between gap-2.5 transition-colors cursor-pointer ${
                        selected
                          ? 'border-[#1D28F2] bg-[#EEF0FF] text-[#1D28F2] font-medium'
                          : 'border-[#DFD7C5] bg-[#FCFBF7] text-[#4A463F] hover:border-[#BDB29E]'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <SourceIcon
                          source={opt.value}
                          className="w-4 h-4 shrink-0"
                        />
                        <div className="min-w-0">
                          <span className="block text-xs leading-tight">
                            {opt.label}
                          </span>
                          {!readiness.ready && (
                            <span className="block text-[10.5px] text-[#8A5A00] mt-0.5 font-normal">
                              {readiness.badgeLabel}
                            </span>
                          )}
                        </div>
                      </div>

                      <span
                        aria-hidden="true"
                        className={`w-4 h-4 rounded-full flex items-center justify-center shrink-0 ${
                          selected
                            ? 'bg-[#1D28F2] text-white'
                            : 'border border-[#D5CBB8] bg-[#FCFBF7]'
                        }`}
                      >
                        {selected && <Check className="w-2.5 h-2.5" />}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Opsi Langsung Tarik Data */}
            <div
              className={`rounded-xl bg-[#FCFBF7] border border-[#DFD7C5] p-3.5 space-y-2.5 transition-opacity ${
                !hasAnyKeyword ? 'opacity-50 pointer-events-none' : ''
              }`}
            >
              <label className="flex items-start gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  disabled={!hasAnyKeyword}
                  checked={autoSync}
                  onChange={(e) => {
                    setSubmitError(null);
                    setAutoSync(e.target.checked);
                  }}
                  className="mt-0.5 w-4 h-4 rounded border-[#D5CCB8] accent-[#1D28F2] cursor-pointer"
                />
                <div className="space-y-0.5">
                  <span className="block text-xs font-semibold text-[#121224]">
                    Langsung tarik data setelah project dibuat
                  </span>
                  {!hasAnyKeyword && (
                    <span className="block text-[11px] text-[#6B645C]">
                      Isi minimal 1 keyword di atas untuk mengaktifkan penarikan otomatis.
                    </span>
                  )}
                </div>
              </label>

              {hasAnyKeyword && autoSync && (
                <div className="flex flex-wrap items-center justify-between gap-2 pl-6 pt-2 border-t border-[#EFE9DA]">
                  <span className="text-[11px] text-[#5B5A6E]">
                    Target kutipan per sumber:
                  </span>
                  <div className="inline-flex rounded-xl border border-[#DFD7C5] bg-[#F4EFE2] p-0.5">
                    {TARGET_PRESETS.map((val) => {
                      const active = targetPerChannel === val;
                      return (
                        <button
                          key={val}
                          type="button"
                          onClick={() => setTargetPerChannel(val)}
                          className={`px-3 py-1 rounded-[9px] font-mono text-[11px] font-semibold transition-colors cursor-pointer ${
                            active
                              ? 'bg-[#1D28F2] text-white shadow-xs'
                              : 'text-[#5B5A6E] hover:text-[#121224]'
                          }`}
                        >
                          {val}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {submitError && (
              <p className="text-xs font-medium text-rose-700">{submitError}</p>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#DFD7C5]">
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => {
                  setSubmitError(null);
                  setStep(1);
                }}
                className="inline-flex items-center gap-1.5 px-3 h-9.5 rounded-xl border border-[#DFD7C5] bg-[#FCFBF7] hover:bg-[#EFE9DA] text-xs font-semibold text-[#121224] transition-colors cursor-pointer disabled:opacity-50"
              >
                <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Kembali</span>
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={onClose}
                  className="px-3.5 h-9.5 rounded-xl border border-[#DFD7C5] bg-[#FCFBF7] text-xs font-semibold text-[#121224] hover:bg-[#EFE9DA] transition-colors cursor-pointer disabled:opacity-50"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => void executeSubmit(false)}
                  className="px-4 h-9.5 rounded-xl bg-[#1D28F2] hover:bg-[#1620C9] text-white text-xs font-semibold shadow-sm transition-colors cursor-pointer disabled:opacity-60"
                >
                  {isSubmitting
                    ? 'Menyiapkan Project...'
                    : willAutoSync
                    ? 'Buat & Tarik Data'
                    : 'Buat Project'}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
