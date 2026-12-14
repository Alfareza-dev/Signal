'use client';

import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowRight,
  BookOpen,
  Check,
  Cpu,
  Loader2,
  Plus,
  RotateCcw,
  Search,
  StickyNote as StickyIcon,
  Trash2,
  X,
} from 'lucide-react';
import {
  AiExecutionOverrideMode,
  AutoPopulateEmpathyMapResponseDto,
  EmpathyQuadrant,
  Finding,
  KeywordEntry,
  StickyNote,
  WorkspaceSettings,
} from '@/types/problemhub';
import { extractHttpErrorMessage } from '@/lib/apiClient';
import { getSelectedAiModelBadge } from '@/lib/workspaceDefaults';
import {
  AiBulkJobStateDto,
  getFindingDisplayStatusLabel,
  isFindingIncludedInAnalysis,
} from '@signal/shared';
import { AiActionControl } from './AiActionControl';
import { AiJobProgressBanner } from './AiJobProgressBanner';
import { DotMatrixPenguin } from './DotMatrixPenguin';
import { SourceBadge } from './SourceBadge';
import {
  Badge,
  Button,
  Card,
  Dialog,
  InfoTooltip,
  Input,
  Select,
  Tabs,
  Textarea,
} from '@/components/ui';

interface EmpathyMapTabProps {
  findings: Finding[];
  keywords?: KeywordEntry[];
  stickyNotes: StickyNote[];
  separateJournalFromEmpathy?: boolean;
  settings?: WorkspaceSettings;
  aiMode?: AiExecutionOverrideMode;
  activeAiJob?: AiBulkJobStateDto | null;
  cancellingAiJobId?: string | null;
  onCancelAiJob?: (job: AiBulkJobStateDto) => Promise<void> | void;
  onDismissAiJob?: (job: AiBulkJobStateDto) => void;
  onAiModeChange?: (mode: AiExecutionOverrideMode) => void;
  onAutoPopulate?: (
    providerMode?: AiExecutionOverrideMode,
    replaceExistingAiDrafts?: boolean
  ) => Promise<AutoPopulateEmpathyMapResponseDto | void>;
  onClearAiDrafts?: () => Promise<void>;
  onOpenSettings?: () => void;
  onUpdateFinding: (findingId: string, updates: Partial<Finding>) => void;
  onUpdateStickyNotes: (notes: StickyNote[]) => void;
  onSelectFinding: (finding: Finding) => void;
  onGoToFindings?: () => void;
  onGoToAISynthesis: () => void;
}

const QUADRANTS: {
  key: EmpathyQuadrant;
  title: string;
  subtitle: string;
  defaultColor: StickyNote['color'];
}[] = [
  {
    key: 'Says',
    title: 'Says (Dikatakan)',
    subtitle: 'Kutipan langsung & keluhan eksplisit pengguna',
    defaultColor: 'peach',
  },
  {
    key: 'Thinks',
    title: 'Thinks (Dipikirkan)',
    subtitle: 'Dugaan, kekhawatiran, & harapan tersembunyi',
    defaultColor: 'lavender',
  },
  {
    key: 'Feels',
    title: 'Feels (Dirasakan)',
    subtitle: 'Emosi pengguna: kesal, cemas, bingung, atau puas',
    defaultColor: 'butter',
  },
  {
    key: 'Does',
    title: 'Does (Dilakukan)',
    subtitle: 'Tindakan nyata & solusi sementara yang dilakukan pengguna',
    defaultColor: 'mint',
  },
];

const STICKY_COLORS: {
  id: StickyNote['color'];
  label: string;
  dot: string;
  cls: string;
}[] = [
  {
    id: 'peach',
    label: 'Coral',
    dot: 'bg-[#FF5A1F]',
    cls: 'bg-orange-50/70 border-orange-200 text-[#121224]',
  },
  {
    id: 'butter',
    label: 'Amber',
    dot: 'bg-[#E9B949]',
    cls: 'bg-amber-50/70 border-amber-200 text-[#121224]',
  },
  {
    id: 'lavender',
    label: 'Cobalt',
    dot: 'bg-[#1A1AFF]',
    cls: 'bg-indigo-50/60 border-indigo-200 text-[#121224]',
  },
  {
    id: 'mint',
    label: 'Emerald',
    dot: 'bg-emerald-500',
    cls: 'bg-emerald-50/70 border-emerald-200 text-[#121224]',
  },
];

export function EmpathyMapTab({
  findings,
  keywords = [],
  stickyNotes,
  separateJournalFromEmpathy = true,
  settings,
  activeAiJob,
  cancellingAiJobId = null,
  onCancelAiJob,
  onDismissAiJob,
  onAutoPopulate,
  onClearAiDrafts,
  onOpenSettings,
  onUpdateFinding,
  onUpdateStickyNotes,
  onSelectFinding,
  onGoToFindings,
  onGoToAISynthesis,
}: EmpathyMapTabProps) {
  const [modalQuad, setModalQuad] = useState<EmpathyQuadrant | null>(null);
  const [modalTab, setModalTab] = useState<'findings' | 'manual'>('findings');
  const [modalSourcePool, setModalSourcePool] = useState<'analysis' | 'all_active'>('analysis');
  const [postSearch, setPostSearch] = useState('');
  const [postKeywordFilter, setPostKeywordFilter] = useState<string>('All');
  const [postStatusFilter, setPostStatusFilter] = useState<string>('All');
  const [selectedPostIds, setSelectedPostIds] = useState<Set<string>>(
    new Set()
  );
  const [draftText, setDraftText] = useState('');
  const [draftColor, setDraftColor] = useState<StickyNote['color']>('peach');

  const isValidForEmpathy = (f: Finding) => isFindingIncludedInAnalysis(f);

  // Hanya temuan yang dicentang "Sertakan menjadi bahan analisa"
  const activeFindings = findings.filter((f) => isValidForEmpathy(f));
  const userVoiceFindings = separateJournalFromEmpathy
    ? activeFindings.filter((f) => f.source !== 'Jurnal (OpenAlex)')
    : activeFindings;
  const academicFindings = separateJournalFromEmpathy
    ? activeFindings.filter(
        (f) => f.source === 'Jurnal (OpenAlex)' && isValidForEmpathy(f)
      )
    : [];

  const unmappedValidFindings = useMemo(
    () =>
      userVoiceFindings.filter(
        (f) => isValidForEmpathy(f) && !f.quadrant
      ),
    [userVoiceFindings]
  );

  const [autoMapMsg, setAutoMapMsg] = useState<string | null>(null);
  const [autoMapError, setAutoMapError] = useState<string | null>(null);
  const [isAutoPopulating, setIsAutoPopulating] = useState(false);
  const isJobRunning = Boolean(
    activeAiJob &&
      (activeAiJob.status === 'running' || activeAiJob.status === 'queued')
  );
  const isProcessingEmpathy = isAutoPopulating || isJobRunning;

  const selectedExternalBadge = useMemo(
    () => getSelectedAiModelBadge(settings, 'external'),
    [settings]
  );

  const { unmappedEligibleCount, aiMappedEligibleCount, manualMappedEligibleCount } = useMemo(() => {
    const eligibleBase = findings.filter(
      (f) =>
        isFindingIncludedInAnalysis(f) &&
        (!separateJournalFromEmpathy || f.source !== 'Jurnal (OpenAlex)')
    );
    const unmappedPool = eligibleBase.filter((f) => !f.quadrant);
    const unmappedCount = unmappedPool.length;

    const aiMappedPool = eligibleBase.filter(
      (f) => Boolean(f.quadrant) && f.empathySource !== 'manual'
    );
    const aiMappedCount = aiMappedPool.length;
    const manualMappedCount = eligibleBase.filter(
      (f) => Boolean(f.quadrant) && f.empathySource === 'manual'
    ).length;

    return {
      unmappedEligibleCount: unmappedCount,
      aiMappedEligibleCount: aiMappedCount,
      manualMappedEligibleCount: manualMappedCount,
    };
  }, [findings, separateJournalFromEmpathy]);

  const isRemapMode = unmappedEligibleCount === 0 && aiMappedEligibleCount > 0;
  const targetEligibleCount = isRemapMode
    ? aiMappedEligibleCount
    : unmappedEligibleCount;

  const handleAutoMapToQuadrants = async (
    _overrideMode?: AiExecutionOverrideMode,
    forceReplaceDrafts?: boolean
  ) => {
    if (isProcessingEmpathy) return;
    if (selectedExternalBadge.isUnconfigured) {
      setAutoMapError(
        'Auto-Isi Empathy Map membutuhkan LLM Eksternal. Silakan atur API Key atau Endpoint di Pengaturan > Mesin AI.'
      );
      return;
    }
    const shouldReplaceDrafts = Boolean(forceReplaceDrafts || isRemapMode);
    setAutoMapError(null);
    setAutoMapMsg(null);

    if (onAutoPopulate) {
      setIsAutoPopulating(true);
      try {
        const res = await onAutoPopulate('external', shouldReplaceDrafts);
        if (res?.message && !res?.job) {
          setAutoMapMsg(res.message);
          setTimeout(() => setAutoMapMsg(null), 5000);
        }
      } catch (err) {
        setAutoMapError(
          err instanceof Error
            ? extractHttpErrorMessage(err.message)
            : 'Gagal menjalankan Auto-Isi Empathy Map.'
        );
      } finally {
        setIsAutoPopulating(false);
      }
      return;
    }

    const targets = shouldReplaceDrafts
      ? findings.filter(
          (f) =>
            (!f.quadrant || f.empathySource !== 'manual') &&
            f.status !== 'Noise / Archived' &&
            (!separateJournalFromEmpathy || f.source !== 'Jurnal (OpenAlex)')
        )
      : unmappedValidFindings.length > 0
      ? unmappedValidFindings
      : findings.filter(
          (f) =>
            !f.quadrant &&
            f.status !== 'Noise / Archived' &&
            (!separateJournalFromEmpathy || f.source !== 'Jurnal (OpenAlex)')
        );
    if (targets.length === 0) return;

    const STRONG_WORKAROUND_RE =
      /(terpaksa|akhirnya\s+pakai|akhirnya\s+pindah|akalin|akal-akalan|cara\s+lain|pakai\s+aplikasi\s+lain|pindah\s+ke|manual\s+dulu|ganti\s+ke|uninstall|coba\s+(?:login|daftar|install|hapus)|sudah\s+(?:coba|uninstall|hapus|reset)|share\s+tips|minta\s+(?:tips|saran))/i;
    const FEELS_RE =
      /(kesal|kecewa|frustrasi|frustasi|bingung|takut|cemas|panik|kesel|marah|jengkel|muak|capek|lelah|khawatir|keberatan|mengecewakan|parah\s+banget|tolong\s+lah|puas|senang|nyaman|terbantu)/i;
    const FEELS_EMOJI_RE = /[😭😢😡🤬😤😩😫😔😞😰😨💔🙏😒😓]/u;
    const THINKS_RE =
      /(kira-kira|pikir|harusnya|seharusnya|mestinya|ekspektasi|berharap|semoga|kenapa\b|kok\s+bisa|apakah\b|asumsi|menurutku|menurut\s+saya)/i;
    const ACTION_RE =
      /(screenshot|instal|hapus|transfer\s+lewat|buka\s+lewat|hubungi\s+cs|laporkan|ganti\s+(?:hp|akun|password))/i;

    for (const f of targets.slice(0, 100)) {
      let targetQuad: EmpathyQuadrant = 'Says';
      if (
        f.status === 'Workaround' ||
        STRONG_WORKAROUND_RE.test(f.quote) ||
        ACTION_RE.test(f.quote)
      ) {
        targetQuad = 'Does';
      } else if (FEELS_RE.test(f.quote) || FEELS_EMOJI_RE.test(f.quote)) {
        targetQuad = 'Feels';
      } else if (
        THINKS_RE.test(f.quote) ||
        (/\?/.test(f.quote) && /\b(kenapa|kok|gimana|apakah)\b/i.test(f.quote))
      ) {
        targetQuad = 'Thinks';
      }
      onUpdateFinding(f.id, { quadrant: targetQuad, empathySource: 'ai' });
    }
    setAutoMapMsg(
      `${Math.min(targets.length, 100)} temuan otomatis dipetakan ke kuadran Says, Thinks, Feels, atau Does.`
    );
    setTimeout(() => setAutoMapMsg(null), 4000);
  };

  const openModal = (quad: EmpathyQuadrant, defaultColor: StickyNote['color']) => {
    setModalQuad(quad);
    setModalTab('findings');
    setModalSourcePool('analysis');
    setPostSearch('');
    setPostKeywordFilter('All');
    setPostStatusFilter('All');
    setSelectedPostIds(new Set());
    setDraftText('');
    setDraftColor(defaultColor);
  };

  const modalPoolCounts = useMemo(() => {
    const basePool = findings.filter(
      (f) =>
        f.status !== 'Noise / Archived' &&
        (!modalQuad || f.quadrant !== modalQuad) &&
        (!separateJournalFromEmpathy || f.source !== 'Jurnal (OpenAlex)')
    );
    return {
      analysisCount: basePool.filter((f) => isValidForEmpathy(f)).length,
      allActiveCount: basePool.length,
    };
  }, [findings, modalQuad, separateJournalFromEmpathy]);

  const availableFindingsForModal = useMemo(() => {
    if (!modalQuad) return [];
    const q = postSearch.toLowerCase().trim();
    return findings.filter((f) => {
      if (f.status === 'Noise / Archived') return false;
      if (separateJournalFromEmpathy && f.source === 'Jurnal (OpenAlex)') {
        return false;
      }
      if (modalSourcePool === 'analysis' && !isValidForEmpathy(f)) return false;
      if (f.quadrant === modalQuad) return false;
      if (postKeywordFilter !== 'All' && f.keywordId !== postKeywordFilter) {
        return false;
      }
      if (postStatusFilter !== 'All' && f.status !== postStatusFilter) {
        return false;
      }
      if (
        q &&
        !f.quote.toLowerCase().includes(q) &&
        !f.id.toLowerCase().includes(q) &&
        !f.author.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [
    modalQuad,
    findings,
    separateJournalFromEmpathy,
    modalSourcePool,
    postSearch,
    postKeywordFilter,
    postStatusFilter,
  ]);

  const handleAssignFinding = (findingId: string, quad: EmpathyQuadrant) => {
    onUpdateFinding(findingId, { quadrant: quad, isIncludedInAnalysis: true });
  };

  const handleAssignSelected = () => {
    if (!modalQuad || selectedPostIds.size === 0) return;
    selectedPostIds.forEach((id) => {
      onUpdateFinding(id, { quadrant: modalQuad, isIncludedInAnalysis: true });
    });
    setSelectedPostIds(new Set());
    setModalQuad(null);
  };

  const handleAddSticky = (e: React.FormEvent) => {
    e.preventDefault();
    if (!modalQuad || !draftText.trim()) return;
    const newNote: StickyNote = {
      id: `stk-${Date.now()}`,
      quadrant: modalQuad,
      text: draftText.trim(),
      color: draftColor,
      createdAt: new Date().toLocaleDateString('id-ID'),
    };
    onUpdateStickyNotes([...stickyNotes, newNote]);
    setDraftText('');
    setModalQuad(null);
  };

  const handleDeleteSticky = (noteId: string) => {
    onUpdateStickyNotes(stickyNotes.filter((n) => n.id !== noteId));
  };

  const aiDraftCardCount = useMemo(
    () =>
      userVoiceFindings.filter(
        (f) => Boolean(f.quadrant) && f.empathySource === 'ai'
      ).length,
    [userVoiceFindings]
  );

  const [isClearingDrafts, setIsClearingDrafts] = useState(false);

  const handleClearDraftsClick = async () => {
    if (isClearingDrafts || isProcessingEmpathy) return;
    setAutoMapError(null);
    setAutoMapMsg(null);
    if (onClearAiDrafts) {
      setIsClearingDrafts(true);
      try {
        await onClearAiDrafts();
      } catch (err) {
        setAutoMapError(
          err instanceof Error ? err.message : 'Gagal menghapus draf AI.'
        );
      } finally {
        setIsClearingDrafts(false);
      }
      return;
    }
    userVoiceFindings
      .filter((f) => Boolean(f.quadrant) && f.empathySource !== 'manual')
      .forEach((f) => {
        onUpdateFinding(f.id, {
          quadrant: undefined,
          empathySource: undefined,
          empathyInsight: undefined,
          empathyCleanedQuote: undefined,
        });
      });
  };

  return (
    <div className="h-full overflow-y-auto p-6 space-y-5 bg-[#F4EFE2] animate-fade-slide">
      {/* Clean Header */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 pb-3 border-b border-[#DFD7C5]">
        <div>
          <h2 className="text-lg font-bold tracking-[-0.02em] text-[#121224] inline-flex items-center gap-1.5">
            <span>Empathy Map</span>
            <InfoTooltip
              text="Kelompokkan suara pengguna berdasarkan ucapan, pikiran, perasaan, dan tindakan"
              position="bottom"
            />
          </h2>
          <p className="text-xs text-[#5B5A6E] mt-0.5">
            Hanya memetakan temuan yang dicentang “Sertakan menjadi bahan analisa” sebelum masuk ke AI Synthesis.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 lg:justify-end">
          <div data-tour="empathy-primary-action" className="inline-flex">
            <AiActionControl
              settings={settings}
              onExecute={() => handleAutoMapToQuadrants('external')}
              onOpenSettings={onOpenSettings}
              buttonLabel="Auto-Isi Kuadran"
              loadingLabel="Memetakan…"
              isLoading={isProcessingEmpathy}
              disabled={targetEligibleCount === 0 || isClearingDrafts}
              showModelBadge
            title={
              targetEligibleCount === 0
                ? 'Belum ada temuan aktif yang bisa dipetakan oleh AI.'
                : selectedExternalBadge.isUnconfigured
                ? 'LLM Eksternal belum dikonfigurasi — atur di Pengaturan > Mesin AI'
                : isRemapMode
                ? `Petakan ulang ${aiMappedEligibleCount} draf AI (penempatan manual tetap aman).`
                : undefined
            }
            variant="secondary"
            extraActions={
              aiDraftCardCount > 0 ? (
                <>
                  <button
                    type="button"
                    disabled={isProcessingEmpathy || isClearingDrafts}
                    onClick={() => void handleAutoMapToQuadrants('external', true)}
                    title="Ganti seluruh Draf AI lama dengan analisis AI terbaru (catatan manual tetap aman)."
                    className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-[#F4EFE2] hover:bg-[#EFE9DA] border border-[#DFD8C8] text-[11px] font-semibold text-[#121224] transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <RotateCcw className="w-3 h-3 text-[#5B5A6E]" aria-hidden="true" />
                    <span>Ulangi</span>
                  </button>
                  <button
                    type="button"
                    disabled={isProcessingEmpathy || isClearingDrafts}
                    onClick={() => void handleClearDraftsClick()}
                    title="Hapus seluruh kartu Draf AI dari 4 kuadran (penempatan manual tetap dipertahankan)."
                    className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-[#F4EFE2] hover:bg-rose-50 border border-[#DFD8C8] hover:border-rose-200 text-[11px] font-semibold text-[#5B5A6E] hover:text-rose-700 transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <Trash2 className="w-3 h-3" aria-hidden="true" />
                    <span>Hapus Draf</span>
                  </button>
                </>
              ) : undefined
            }
            />
          </div>
          <Button
            variant="primary"
            onClick={onGoToAISynthesis}
            trailingIcon={<ArrowRight className="w-3.5 h-3.5" />}
          >
            <span>Lanjut ke AI Synthesis</span>
          </Button>
        </div>
      </div>

      {targetEligibleCount === 0 && !isProcessingEmpathy && (
        <div className="px-4 py-2.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex flex-wrap items-center justify-between gap-2.5">
          <span>
            {activeFindings.length === 0
              ? 'Belum ada temuan berstatus Bahan Analisa Aktif untuk Auto-Isi Kuadran. Centang “Sertakan ke Analisa” di Hasil Temuan terlebih dahulu.'
              : manualMappedEligibleCount > 0
              ? 'Semua Bahan Analisa non-jurnal sudah dipetakan secara manual ke kuadran Empathy Map.'
              : 'Bahan Analisa saat ini hanya berasal dari Jurnal (OpenAlex) yang dipisahkan ke bagian Validasi Akademik.'}
          </span>
          {onGoToFindings && (
            <button
              type="button"
              onClick={onGoToFindings}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1D28F2] hover:bg-[#1520D6] text-white text-xs font-semibold shrink-0 cursor-pointer transition-colors"
            >
              <span>Buka Hasil Temuan</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}

      <AiJobProgressBanner
        job={activeAiJob}
        isActiveFallback={isAutoPopulating && !activeAiJob}
        fallbackMessage={`Menganalisis ${targetEligibleCount} kutipan ke 4 kuadran menggunakan ${selectedExternalBadge.label}…`}
        compact
        onCancel={onCancelAiJob}
        isCancelling={Boolean(
          activeAiJob && cancellingAiJobId === activeAiJob.jobId
        )}
        onDismiss={
          activeAiJob && onDismissAiJob
            ? () => onDismissAiJob(activeAiJob)
            : undefined
        }
      />

      {autoMapMsg && (
        <div className="px-4 py-2.5 rounded-xl bg-emerald-50 border border-emerald-300 text-xs font-medium text-emerald-900 flex items-center gap-2">
          <Check className="w-4 h-4 text-emerald-700 shrink-0" />
          <span>{autoMapMsg}</span>
        </div>
      )}

      {autoMapError && (
        <div className="px-4 py-2.5 rounded-xl bg-rose-50 border border-rose-200 text-xs font-medium text-rose-800 flex items-center justify-between gap-2">
          <span>{autoMapError}</span>
          <div className="flex items-center gap-2 shrink-0">
            {onOpenSettings && (
              <button
                type="button"
                onClick={onOpenSettings}
                className="underline font-bold text-rose-900 cursor-pointer"
              >
                Atur AI →
              </button>
            )}
            <button
              type="button"
              onClick={() => setAutoMapError(null)}
              className="text-rose-700 hover:text-rose-900 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* 4 Quadrants */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {QUADRANTS.map((q) => {
          const cards = userVoiceFindings.filter((f) => f.quadrant === q.key);
          const stickies = stickyNotes.filter((n) => n.quadrant === q.key);

          return (
            <Card key={q.key} className="p-5 space-y-3.5">
              {/* Quadrant Header */}
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-[#121224] flex items-center gap-2">
                    <span>{q.title}</span>
                    <Badge variant="neutral" className="font-mono tabular-nums">
                      {cards.length + stickies.length}
                    </Badge>
                  </h3>
                  <p className="text-[11px] text-[#5B5A6E] mt-0.5">
                    {q.subtitle}
                  </p>
                </div>

                <Button
                  variant="secondary"
                  size="sm"
                  leadingIcon={<Plus className="w-3 h-3" />}
                  onClick={() => openModal(q.key, q.defaultColor)}
                >
                  Tambah
                </Button>
              </div>

              {/* Sticky Notes + Finding Cards */}
              <div className="space-y-2 max-h-[340px] overflow-y-auto pr-1">
                <AnimatePresence initial={false}>
                  {stickies.map((note) => {
                    const colorCls =
                      STICKY_COLORS.find((c) => c.id === note.color)?.cls ||
                      STICKY_COLORS[0].cls;
                    return (
                      <motion.div
                        key={note.id}
                        layout
                        initial={{ opacity: 0, scale: 0.97 }}
                        animate={{ opacity: 1, scale: 1 }}
                        exit={{ opacity: 0, scale: 0.96 }}
                        transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                        className={`p-3 rounded-xl border text-xs space-y-1 ${colorCls}`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-[#5B5A6E]">
                            <StickyIcon className="w-3 h-3" />
                            Manual Note
                          </span>
                          <button
                            type="button"
                            onClick={() => handleDeleteSticky(note.id)}
                            title="Hapus catatan"
                            className="text-[#5B5A6E] hover:text-rose-600 cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <p className="text-[12.5px] leading-relaxed font-medium">
                          {note.text}
                        </p>
                      </motion.div>
                    );
                  })}

                  {cards.map((f) => (
                    <motion.div
                      key={f.id}
                      layout
                      initial={{ opacity: 0, scale: 0.97 }}
                      animate={{ opacity: 1, scale: 1 }}
                      exit={{ opacity: 0, scale: 0.96 }}
                      transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                      onClick={() => onSelectFinding(f)}
                      className="group p-3 rounded-xl bg-[#F4EFE2] border border-[#DFD7C5] hover:border-[#C7BDA8] cursor-pointer transition-colors duration-150 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                          <span className="text-[10.5px] font-mono font-bold text-[#5B5A6E]">
                            {f.id}
                          </span>
                          <SourceBadge source={f.source} />
                          {f.empathySource === 'ai' && (
                            <span className="inline-flex items-center px-1.5 py-0.5 rounded-md bg-[#EEF0FF] border border-[#CFD6FF] font-mono text-[10px] font-semibold text-[#1D28F2]">
                              Draf AI
                            </span>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onUpdateFinding(f.id, {
                              quadrant: undefined,
                              empathySource: undefined,
                              empathyInsight: undefined,
                              empathyCleanedQuote: undefined,
                            });
                          }}
                          title={`Keluarkan dari ${q.key}`}
                          className="opacity-60 group-hover:opacity-100 text-[#5B5A6E] hover:text-rose-600 transition-opacity cursor-pointer shrink-0"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      {f.empathyInsight ? (
                        <div className="space-y-1">
                          <p className="text-xs font-medium text-[#121224] leading-snug">
                            {f.empathyInsight}
                          </p>
                          <p className="text-[11.5px] text-[#5B5A6E] leading-relaxed">
                            “{f.empathyCleanedQuote || f.quote}”
                          </p>
                        </div>
                      ) : (
                        <p className="text-xs text-[#121224] leading-relaxed">
                          “{f.empathyCleanedQuote || f.quote}”
                        </p>
                      )}

                      <div className="flex items-center justify-between text-[10.5px] text-[#5B5A6E]">
                        <span className="truncate">{f.author}</span>
                        <span className="font-semibold shrink-0">{f.status}</span>
                      </div>

                      <div
                        onClick={(e) => e.stopPropagation()}
                        className="pt-1.5 border-t border-[#DFD7C5]/80 flex items-center justify-between gap-1.5 flex-wrap"
                      >
                        <span className="text-[10px] font-medium text-[#5B5A6E]">
                          Pindah:
                        </span>
                        <div className="inline-flex items-center gap-1 flex-wrap">
                          {QUADRANTS.map((opt) => {
                            const isCurrent = (f.quadrant || q.key) === opt.key;
                            return (
                              <button
                                key={opt.key}
                                type="button"
                                disabled={isCurrent}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  if (!isCurrent) {
                                    onUpdateFinding(f.id, {
                                      quadrant: opt.key,
                                      empathySource: 'manual',
                                    });
                                  }
                                }}
                                className={`px-1.5 py-0.5 rounded-md text-[10px] border transition-colors ${
                                  isCurrent
                                    ? 'bg-[#EEF0FF] border-[#CFD6FF] text-[#1D28F2] font-semibold cursor-default'
                                    : 'bg-[#FCFBF7] border-[#DFD7C5] text-[#5B5A6E] hover:text-[#121224] hover:border-[#C7BDA8] cursor-pointer'
                                }`}
                              >
                                {opt.key}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </motion.div>
                  ))}
                </AnimatePresence>

                {cards.length === 0 && stickies.length === 0 && (
                  <div className="py-7 px-4 flex flex-col items-center text-center gap-2.5">
                    <DotMatrixPenguin mode="outline" size={40} />
                    <p className="text-xs text-[#5B5A6E] max-w-[240px]">
                      Belum ada kutipan di kuadran ini. Klik Tambah atau jalankan Auto-Isi Kuadran.
                    </p>
                    {targetEligibleCount > 0 && (
                      <button
                        type="button"
                        disabled={isProcessingEmpathy || isClearingDrafts}
                        onClick={() => void handleAutoMapToQuadrants('external')}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#EEF0FF] hover:bg-[#E1E5FF] border border-[#CFD6FF] text-[11px] font-semibold text-[#1D28F2] transition-colors cursor-pointer disabled:opacity-50"
                      >
                        <Cpu className="w-3 h-3" />
                        <span>Auto-Isi Kuadran</span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            </Card>
          );
        })}
      </div>

      {/* Separated Academic Literature Validation */}
      {academicFindings.length > 0 && (
        <Card className="p-5 space-y-3 bg-[#F4EFE2]">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <BookOpen className="w-4 h-4 text-[#121224]" />
              <h3 className="text-sm font-bold text-[#121224]">
                Validasi Akademik Terpisah (Jurnal OpenAlex)
              </h3>
            </div>
            <Badge variant="outline" className="font-mono tabular-nums">
              {academicFindings.length} Literatur
            </Badge>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {academicFindings.map((f) => (
              <div
                key={f.id}
                onClick={() => onSelectFinding(f)}
                className="p-3.5 rounded-xl bg-[#FCFBF7] border border-[#DFD7C5] hover:border-[#C7BDA8] cursor-pointer space-y-1.5"
              >
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-mono font-bold text-[#5B5A6E]">
                    {f.id}
                  </span>
                  <span className="text-[#5B5A6E]">{f.author}</span>
                </div>
                <p className="text-xs text-[#121224] leading-relaxed">
                  “{f.quote}”
                </p>
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* Dual-Mode Add Modal (Ambil dari Postingan | Tulis Manual) */}
      <Dialog
        open={Boolean(modalQuad)}
        onClose={() => setModalQuad(null)}
        title={`Tambah ke Kuadran ${modalQuad || ''}`}
        subtitle="Pilih postingan dari Hasil Temuan atau tulis catatan manual."
        maxWidthClass="max-w-2xl"
      >
        <div className="space-y-4">
          <Tabs
            value={modalTab}
            onChange={setModalTab}
            options={[
              {
                id: 'findings',
                label: 'Ambil dari Postingan',
                count: availableFindingsForModal.length,
              },
              { id: 'manual', label: 'Tulis Manual (Sticky Note)' },
            ]}
          />

          {modalTab === 'findings' ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-[#5B5A6E]">
                  Sumber Pilihan:
                </span>
                <div className="inline-flex items-center rounded-lg bg-[#EFE9DA] border border-[#DFD7C5] p-0.5">
                  <button
                    type="button"
                    onClick={() => setModalSourcePool('analysis')}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                      modalSourcePool === 'analysis'
                        ? 'bg-[#1D28F2] text-white shadow-xs'
                        : 'text-[#5B5A6E] hover:text-[#121224]'
                    }`}
                  >
                    Bahan Analisa Aktif ({modalPoolCounts.analysisCount})
                  </button>
                  <button
                    type="button"
                    onClick={() => setModalSourcePool('all_active')}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                      modalSourcePool === 'all_active'
                        ? 'bg-[#121224] text-white shadow-xs'
                        : 'text-[#5B5A6E] hover:text-[#121224]'
                    }`}
                  >
                    Semua Temuan Aktif ({modalPoolCounts.allActiveCount})
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <Input
                  value={postSearch}
                  onChange={(e) => setPostSearch(e.target.value)}
                  placeholder="Cari kutipan / ID..."
                  leadingIcon={<Search className="w-3.5 h-3.5" />}
                />
                <Select
                  value={postKeywordFilter}
                  onChange={(e) => setPostKeywordFilter(e.target.value)}
                >
                  <option value="All">Semua Keyword</option>
                  {keywords.map((kw) => (
                    <option key={kw.id} value={kw.id}>
                      {kw.query}
                    </option>
                  ))}
                </Select>
                <Select
                  value={postStatusFilter}
                  onChange={(e) => setPostStatusFilter(e.target.value)}
                >
                  <option value="All">Semua Status</option>
                  <option value="Pain Point">Pain Point</option>
                  <option value="Workaround">Workaround</option>
                  <option value="Positif / Delighter">Positif</option>
                  <option value="Raw / Perlu Triage">Perlu Label</option>
                </Select>
              </div>

              <div className="max-h-72 overflow-y-auto space-y-2 pr-1">
                {availableFindingsForModal.length === 0 ? (
                  modalSourcePool === 'analysis' &&
                  modalPoolCounts.analysisCount === 0 ? (
                    <div className="p-4 rounded-xl border border-amber-200 bg-amber-50 text-center space-y-2.5">
                      <p className="text-xs font-semibold text-amber-900">
                        Belum ada temuan berstatus Bahan Analisa Aktif
                      </p>
                      <p className="text-[11.5px] text-amber-800 leading-relaxed">
                        {modalPoolCounts.allActiveCount > 0
                          ? `Pilih temuan di Hasil Temuan dengan mencentang “Sertakan ke Analisa”, atau tampilkan ${modalPoolCounts.allActiveCount} temuan dari opsi Semua Temuan Aktif.`
                          : 'Centang “Sertakan ke Analisa” pada temuan di tab Hasil Temuan terlebih dahulu.'}
                      </p>
                      <div className="flex flex-wrap items-center justify-center gap-2 pt-0.5">
                        {modalPoolCounts.allActiveCount > 0 && (
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => setModalSourcePool('all_active')}
                          >
                            Semua Temuan Aktif ({modalPoolCounts.allActiveCount})
                          </Button>
                        )}
                        {onGoToFindings && (
                          <Button
                            variant="primary"
                            size="sm"
                            trailingIcon={<ArrowRight className="w-3.5 h-3.5" />}
                            onClick={() => {
                              setModalQuad(null);
                              onGoToFindings();
                            }}
                          >
                            Buka Hasil Temuan
                          </Button>
                        )}
                      </div>
                    </div>
                  ) : (
                    <p className="py-8 text-center text-xs text-[#5B5A6E] italic">
                      Tidak ada kutipan yang tersedia atau cocok dengan filter.
                    </p>
                  )
                ) : (
                  availableFindingsForModal.map((f) => {
                    const checked = selectedPostIds.has(f.id);
                    return (
                      <div
                        key={f.id}
                        className={`p-3 rounded-xl border transition-colors flex items-start gap-3 ${
                          checked
                            ? 'border-[#1D28F2] bg-[#EEF0FF]/60'
                            : 'border-[#DFD7C5] bg-[#FCFBF7]'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => {
                            setSelectedPostIds((prev) => {
                              const next = new Set(prev);
                              if (next.has(f.id)) next.delete(f.id);
                              else next.add(f.id);
                              return next;
                            });
                          }}
                          className="mt-1 accent-[#1A1AFF] cursor-pointer"
                        />
                        <div className="flex-1 min-w-0 space-y-1">
                          <div className="flex items-center justify-between gap-2 flex-wrap">
                            <div className="flex items-center gap-2">
                              <span className="font-mono text-[11px] font-bold text-[#5B5A6E]">
                                {f.id}
                              </span>
                              <SourceBadge source={f.source} />
                              <Badge variant="outline">
                                {getFindingDisplayStatusLabel(f.status)}
                              </Badge>
                            </div>
                            {modalQuad && (
                              <Button
                                variant="secondary"
                                size="sm"
                                leadingIcon={<Plus className="w-3 h-3" />}
                                onClick={() =>
                                  handleAssignFinding(f.id, modalQuad)
                                }
                              >
                                Masukkan ke {modalQuad}
                              </Button>
                            )}
                          </div>
                          <p className="text-xs text-[#121224] leading-relaxed">
                            “{f.quote}”
                          </p>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {selectedPostIds.size > 0 && (
                <div className="flex items-center justify-between pt-2 border-t border-[#DFD7C5]">
                  <span className="text-xs text-[#5B5A6E]">
                    {selectedPostIds.size} postingan dipilih
                  </span>
                  <Button
                    variant="primary"
                    leadingIcon={<Check className="w-3.5 h-3.5" />}
                    onClick={handleAssignSelected}
                  >
                    Masukkan Terpilih ke {modalQuad}
                  </Button>
                </div>
              )}
            </div>
          ) : (
            <form onSubmit={handleAddSticky} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[#121224] mb-1.5">
                  Catatan / Kutipan Manual
                </label>
                <Textarea
                  rows={3}
                  required
                  autoFocus
                  value={draftText}
                  onChange={(e) => setDraftText(e.target.value)}
                  placeholder={`Tulis catatan untuk kuadran ${modalQuad || ''}...`}
                />
              </div>

              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="text-xs text-[#5B5A6E]">Warna Aksen:</span>
                  {STICKY_COLORS.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setDraftColor(c.id)}
                      title={c.label}
                      className={`w-5 h-5 rounded-full ${c.dot} border-2 transition-transform cursor-pointer ${
                        draftColor === c.id
                          ? 'border-[#121224] scale-110'
                          : 'border-white'
                      }`}
                    />
                  ))}
                </div>
                <div className="flex items-center gap-2">
                  <Button variant="ghost" onClick={() => setModalQuad(null)}>
                    Batal
                  </Button>
                  <Button type="submit" variant="primary">
                    Simpan ke {modalQuad}
                  </Button>
                </div>
              </div>
            </form>
          )}
        </div>
      </Dialog>
    </div>
  );
}
