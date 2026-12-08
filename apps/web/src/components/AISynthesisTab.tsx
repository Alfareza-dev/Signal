'use client';

import React, { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  CheckSquare,
  Cpu,
  Loader2,
  Plus,
  Square,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import {
  ExtractedCandidatePoint,
  Finding,
  LocalCluster,
  ProblemBrief,
  WorkspaceSettings,
} from '@/types/problemhub';
import { buildLocalClusters } from '@/lib/workspaceDefaults';
import { DotMatrixPenguin } from './DotMatrixPenguin';
import { useNotifications } from './NotificationProvider';

interface AISynthesisTabProps {
  projectName: string;
  findings: Finding[];
  clusters: LocalCluster[];
  brief: ProblemBrief | null;
  extractedPoints: ExtractedCandidatePoint[];
  settings: WorkspaceSettings;
  totalTokensUsed: number;
  onUpdateClusters: (clusters: LocalCluster[]) => void;
  onUpdateBriefAndPoints: (
    brief: ProblemBrief | null,
    points: ExtractedCandidatePoint[]
  ) => void;
  onExecuteLocalClustering?: () => Promise<void>;
  onExecuteSynthesis?: (selectedClusterIds: string[]) => Promise<void>;
  onCreateManualClusterApi?: (payload: {
    theme: string;
    description: string;
    findingIds: string[];
  }) => Promise<void>;
  onToggleClusterSelectedApi?: (id: string, selected: boolean) => Promise<void>;
  onDeleteClusterApi?: (id: string) => Promise<void>;
  onOpenSettings: () => void;
  onGoToFindings?: () => void;
  onGoToHumanTalk: () => void;
}

const CLUSTER_COLORS: {
  id: NonNullable<LocalCluster['color']>;
  label: string;
  dot: string;
  card: string;
}[] = [
  {
    id: 'coral',
    label: 'Coral',
    dot: 'bg-[#1A1AFF]',
    card: 'border-[#DFD7C5] bg-[#F4EFE2]',
  },
  {
    id: 'amber',
    label: 'Honey',
    dot: 'bg-[#E9B949]',
    card: 'border-[#E9B949]/60 bg-[#FFFBEB]/65',
  },
  {
    id: 'lavender',
    label: 'Lavender',
    dot: 'bg-[#6C7CF5]',
    card: 'border-[#6C7CF5]/60 bg-[#F4EFE2]',
  },
  {
    id: 'mint',
    label: 'Mint',
    dot: 'bg-emerald-400',
    card: 'border-emerald-300 bg-emerald-50/50',
  },
];

export function AISynthesisTab({
  projectName,
  findings,
  clusters,
  brief,
  extractedPoints,
  settings,
  totalTokensUsed,
  onUpdateClusters,
  onUpdateBriefAndPoints,
  onExecuteLocalClustering,
  onExecuteSynthesis,
  onCreateManualClusterApi,
  onToggleClusterSelectedApi,
  onDeleteClusterApi,
  onOpenSettings,
  onGoToFindings,
  onGoToHumanTalk,
}: AISynthesisTabProps) {
  const { notify } = useNotifications();
  const [synthesisError, setSynthesisError] = useState<string | null>(null);
  const needsLlmCredentials =
    !settings.strictZeroAI &&
    ((settings.llmProvider === 'custom-openai' && !settings.llmBaseUrl?.trim()) ||
      (settings.llmProvider !== 'custom-openai' && !settings.apiKey?.trim()));
  const tokenUsagePct = Math.min(
    100,
    Math.round((totalTokensUsed / Math.max(1, settings.monthlyTokenCap)) * 100)
  );
  const isQuotaWarning = tokenUsagePct >= settings.quotaWarningPct;
  const isQuotaBlocked =
    settings.blockOnQuotaFull && totalTokensUsed >= settings.monthlyTokenCap;
  const [isClustering, setIsClustering] = useState(false);
  const [isSynthesizing, setIsSynthesizing] = useState(false);
  const [progressStep, setProgressStep] = useState<0 | 1 | 2 | 3>(0);

  // Manual cluster creator
  const [isAddingCluster, setIsAddingCluster] = useState(false);
  const [manualTitle, setManualTitle] = useState('');
  const [manualDesc, setManualDesc] = useState('');
  const [manualColor, setManualColor] =
    useState<NonNullable<LocalCluster['color']>>('lavender');
  const [manualFindingIds, setManualFindingIds] = useState<string[]>([]);

  const totalRaw = findings.length;
  const cleanFindings = findings.filter(
    (f) =>
      f.status === 'Pain Point' ||
      f.status === 'Workaround' ||
      f.status === 'Positif / Delighter'
  );
  const cleanCount = cleanFindings.length;
  const excludedCount = totalRaw - cleanCount;
  const tokenSavingPct =
    totalRaw > 0 ? Math.max(0, Math.round((excludedCount / totalRaw) * 100)) : 0;

  const isClusterStale =
    clusters.length > 0 &&
    clusters
      .filter((c) => !c.isManual)
      .flatMap((c) => c.findingIds)
      .sort()
      .join(',') !==
      cleanFindings
        .map((f) => f.id)
        .sort()
        .join(',');

  const selectedClusters = clusters.filter((c) => c.selected);

  const handleRunLocalClustering = async () => {
    setIsClustering(true);
    setProgressStep(1);
    const t2 = setTimeout(() => setProgressStep(2), 500);
    const t3 = setTimeout(() => setProgressStep(3), 1100);

    if (onExecuteLocalClustering) {
      try {
        await onExecuteLocalClustering();
      } finally {
        clearTimeout(t2);
        clearTimeout(t3);
        setIsClustering(false);
        setProgressStep(0);
      }
      return;
    }

    setTimeout(() => {
      const generated = buildLocalClusters(findings);
      const manualOnes = clusters.filter((c) => c.isManual);
      onUpdateClusters([...manualOnes, ...generated]);
      setIsClustering(false);
      setProgressStep(0);
    }, 1200);
  };

  const handleCreateManualCluster = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualTitle.trim()) return;
    const desc =
      manualDesc.trim() || 'Cluster masalah manual yang disusun peneliti.';

    if (onCreateManualClusterApi) {
      await onCreateManualClusterApi({
        theme: manualTitle.trim(),
        description: desc,
        findingIds: manualFindingIds,
      });
      setManualTitle('');
      setManualDesc('');
      setManualFindingIds([]);
      setIsAddingCluster(false);
      return;
    }

    const newCluster: LocalCluster = {
      id: `CLU-M-${Date.now().toString().slice(-4)}`,
      theme: manualTitle.trim(),
      description: desc,
      findingIds: manualFindingIds,
      frequency: manualFindingIds.length,
      selected: true,
      color: manualColor,
      isManual: true,
    };
    onUpdateClusters([newCluster, ...clusters]);
    setManualTitle('');
    setManualDesc('');
    setManualFindingIds([]);
    setIsAddingCluster(false);
  };

  const handleExtractAndSynthesize = async () => {
    if (settings.strictZeroAI || selectedClusters.length === 0) return;
    setSynthesisError(null);
    setIsSynthesizing(true);
    setProgressStep(1);
    const t2 = setTimeout(() => setProgressStep(2), 500);
    const t3 = setTimeout(() => setProgressStep(3), 1100);

    if (onExecuteSynthesis) {
      try {
        await onExecuteSynthesis(selectedClusters.map((c) => c.id));
      } catch (err) {
        setSynthesisError(
          err instanceof Error
            ? err.message
            : 'Gagal menjalankan sintesis AI. Periksa Endpoint & API Key di Pengaturan.'
        );
      } finally {
        clearTimeout(t2);
        clearTimeout(t3);
        setIsSynthesizing(false);
        setProgressStep(0);
      }
      return;
    }

    clearTimeout(t2);
    clearTimeout(t3);
    setIsSynthesizing(false);
    setProgressStep(0);
    const offlineMessage =
      'Sintesis AI membutuhkan koneksi aktif ke server API Signal.';
    setSynthesisError(offlineMessage);
    notify({
      type: 'error',
      title: 'Koneksi AI Engine Bermasalah',
      source: 'AI Synthesis',
      message: offlineMessage,
      actionLabel: 'Cek AI Engine →',
      actionTarget: 'settings_ai',
    });
  };

  return (
    <div className="h-full overflow-y-auto p-6 space-y-6 bg-[#F4EFE2]">
      {/* Live Step-by-Step Progress Bar */}
      <AnimatePresence>
        {(isClustering || isSynthesizing) && (
          <motion.div
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            className="rounded-xl border border-[#DFD7C5] bg-[#FCFBF7] p-4 shadow-sm space-y-2.5"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <DotMatrixPenguin mode="morphing" size={24} />
                <span className="text-xs font-semibold text-[#121224]">
                  {progressStep === 1 &&
                    `Membaca ${cleanCount} temuan valid & kuadran Empathy Map...`}
                  {progressStep === 2 &&
                    'Mendeteksi pola masalah & keterlacakan bukti (FND)...'}
                  {progressStep === 3 &&
                    'Menyusun kandidat prioritas untuk Human Talk...'}
                </span>
              </div>
              <span className="font-mono text-[11px] font-semibold text-[#5B5A6E]">
                {progressStep}/3
              </span>
            </div>
            <div className="w-full h-1.5 rounded-full bg-[#EAE5D6] overflow-hidden">
              <motion.div
                initial={{ width: '0%' }}
                animate={{
                  width:
                    progressStep === 1
                      ? '35%'
                      : progressStep === 2
                      ? '70%'
                      : '100%',
                }}
                transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
                className="h-full bg-[#1A1AFF] rounded-full"
              />
            </div>
          </motion.div>
        )}
      </AnimatePresence>
      {/* Quota Warning Banner */}
      {isQuotaWarning && !settings.strictZeroAI && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 flex items-center justify-between gap-2 text-xs text-amber-800">
          <span>
            Peringatan Kuota: pemakaian token mencapai {tokenUsagePct}% (
            {totalTokensUsed.toLocaleString('id-ID')} /{' '}
            {settings.monthlyTokenCap.toLocaleString('id-ID')}).
          </span>
          <button
            type="button"
            onClick={onOpenSettings}
            className="underline font-semibold cursor-pointer shrink-0"
          >
            Kelola Kuota
          </button>
        </div>
      )}

      {/* Part 1: Local Clustering (0% AI) */}
      <section className="rounded-xl border border-[#DFD7C5] bg-[#FCFBF7] overflow-hidden">
        <div className="px-5 py-4 border-b border-[#DFD7C5] bg-[#EFE9DA]/60 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-[#121224]">
              1. Local Clustering (0% AI ·{' '}
              {settings.localClusteringModel === 'minilm-l12-v2'
                ? 'MiniLM-L12-v2'
                : 'TF-IDF Fast'}
              )
            </h3>
            <p className="text-xs text-[#5B5A6E]">
              Mengelompokkan {cleanCount} temuan valid (Pain Point, Workaround, Positif) secara lokal pada ambang kemiripan{' '}
              <span className="font-mono font-semibold text-[#121224]">
                {settings.clusteringSimilarityThreshold.toFixed(2)}
              </span>{' '}
              &amp; kesamaan tag label.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setIsAddingCluster((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#FCFBF7] hover:bg-[#EFE9DA] border border-[#DFD7C5] text-xs font-bold text-[#121224] cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>+ Tambah Cluster Manual</span>
            </button>
            <button
              type="button"
              onClick={handleRunLocalClustering}
              disabled={isClustering || cleanCount === 0}
              title={
                cleanCount === 0
                  ? 'Belum ada temuan berstatus Pain Point / Workaround. Pilah temuan Raw di tab Hasil Temuan terlebih dahulu.'
                  : `Kelompokkan ${cleanCount} temuan valid dengan MiniLM-L12-v2 lokal`
              }
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-[#FCFBF7] border border-[#DFD7C5] hover:bg-[#F4EFE2] text-xs font-bold text-[#121224] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            >
              {isClustering ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#121224]" />
              ) : (
                <Cpu className="w-3.5 h-3.5 text-emerald-600" />
              )}
              <span>Jalankan Clustering Lokal</span>
            </button>
          </div>
        </div>

        <div className="p-5 space-y-4">
          {cleanCount === 0 && !isClustering && (
            <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <div className="space-y-0.5 leading-relaxed">
                  <p className="font-semibold">
                    Tombol clustering belum aktif karena semua temuan ({totalRaw} item) masih berstatus Raw / Perlu Triage.
                  </p>
                  <p className="text-amber-800">
                    Pilah minimal 1 temuan menjadi <strong>Pain Point</strong>, <strong>Workaround</strong>, atau <strong>Positif / Delighter</strong> di tab <strong>Hasil Temuan</strong> agar hanya sinyal valid yang masuk ke engine MiniLM.
                  </p>
                </div>
              </div>
              {onGoToFindings && (
                <button
                  type="button"
                  onClick={onGoToFindings}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1D28F2] hover:bg-[#1520D6] text-white text-xs font-semibold shrink-0 cursor-pointer transition-colors"
                >
                  <span>Pilah di Hasil Temuan</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          )}
          {isAddingCluster && (
            <form
              onSubmit={handleCreateManualCluster}
              className="p-4 rounded-xl bg-[#F4EFE2] border border-[#DFD7C5] space-y-3"
            >
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-bold text-[#121224]">
                  Tambah Cluster Manual
                </h4>
                <button
                  type="button"
                  onClick={() => setIsAddingCluster(false)}
                  className="text-[#5B5A6E] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <input
                  type="text"
                  required
                  value={manualTitle}
                  onChange={(e) => setManualTitle(e.target.value)}
                  placeholder="Judul cluster..."
                  className="px-3 py-2 rounded-xl border border-[#D5CCB8] bg-[#FCFBF7] text-xs"
                />
                <input
                  type="text"
                  value={manualDesc}
                  onChange={(e) => setManualDesc(e.target.value)}
                  placeholder="Deskripsi singkat..."
                  className="px-3 py-2 rounded-xl border border-[#D5CCB8] bg-[#FCFBF7] text-xs"
                />
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {CLUSTER_COLORS.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setManualColor(c.id)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-[11px] font-semibold border cursor-pointer ${
                      manualColor === c.id
                        ? 'bg-[#FCFBF7] border-[#1D28F2]'
                        : 'bg-[#FCFBF7]/60 border-[#DFD7C5]'
                    }`}
                  >
                    <span className={`w-2.5 h-2.5 rounded-full ${c.dot}`} />
                    {c.label}
                  </button>
                ))}
              </div>
              {cleanFindings.length > 0 && (
                <div className="max-h-28 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-1.5 p-2 rounded-xl bg-[#FCFBF7] border border-[#DFD7C5]">
                  {cleanFindings.map((f) => {
                    const checked = manualFindingIds.includes(f.id);
                    return (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() =>
                          setManualFindingIds((prev) =>
                            checked
                              ? prev.filter((id) => id !== f.id)
                              : [...prev, f.id]
                          )
                        }
                        className={`text-left px-2.5 py-1.5 rounded-lg text-[11px] border truncate cursor-pointer ${
                          checked
                            ? 'bg-[#EEF0FF]/70 border-[#1D28F2] font-semibold'
                            : 'bg-[#FCFBF7] border-[#DFD7C5]'
                        }`}
                      >
                        <span className="font-mono mr-1">{f.id}</span>
                        {f.quote}
                      </button>
                    );
                  })}
                </div>
              )}
              <div className="flex justify-end">
                <button
                  type="submit"
                  className="px-4 py-1.5 rounded-lg bg-[#1A1AFF] text-white text-xs font-bold cursor-pointer"
                >
                  Simpan Cluster
                </button>
              </div>
            </form>
          )}

          {isClusterStale && (
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800">
              Data temuan berubah sejak clustering terakhir. Klik "Jalankan Clustering Lokal" untuk menyegarkan.
            </div>
          )}

          {clusters.length === 0 ? (
            <p className="py-6 text-center text-xs text-[#5B5A6E]">
              Klik “Jalankan Clustering Lokal” untuk mengelompokkan {cleanCount} temuan Pain Point & Workaround.
            </p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {clusters.map((cluster) => {
                const clusterFindings = findings.filter((f) =>
                  cluster.findingIds.includes(f.id)
                );
                const colorSpec = CLUSTER_COLORS.find(
                  (c) => c.id === cluster.color
                );
                return (
                  <div
                    key={cluster.id}
                    onClick={() => {
                      const nextSelected = !cluster.selected;
                      onUpdateClusters(
                        clusters.map((c) =>
                          c.id === cluster.id
                            ? { ...c, selected: nextSelected }
                            : c
                        )
                      );
                      void onToggleClusterSelectedApi?.(
                        cluster.id,
                        nextSelected
                      );
                    }}
                    className={`p-4 rounded-xl border cursor-pointer transition-all ${
                      cluster.selected
                        ? colorSpec?.card ||
                          'border-[#E9B949] bg-[#F4EFE2]'
                        : 'border-[#DFD7C5] bg-[#FCFBF7] hover:border-[#C7BDA8]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2 mb-1.5">
                      <div className="flex items-center gap-2">
                        {cluster.selected ? (
                          <CheckSquare className="w-4 h-4 text-[#121224] shrink-0" />
                        ) : (
                          <Square className="w-4 h-4 text-[#5B5A6E] shrink-0" />
                        )}
                        <h4 className="text-[13px] font-bold text-[#121224]">
                          {cluster.theme}
                        </h4>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-[#FCFBF7] border border-[#DFD7C5] tabular-nums">
                          {cluster.frequency} kutipan
                        </span>
                        {cluster.isManual && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onUpdateClusters(
                                clusters.filter((c) => c.id !== cluster.id)
                              );
                              void onDeleteClusterApi?.(cluster.id);
                            }}
                            className="p-1 text-[#5B5A6E] hover:text-rose-600 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                    <p className="text-xs text-[#5B5A6E] pl-6 mb-2.5">
                      {cluster.description}
                    </p>
                    <div className="pl-6 space-y-1.5">
                      {clusterFindings.slice(0, 2).map((cf) => (
                        <div
                          key={cf.id}
                          className="text-[11.5px] text-[#5B5A6E] bg-[#FCFBF7]/90 border border-[#DFD7C5] rounded-xl px-2.5 py-1.5 line-clamp-2"
                        >
                          <span className="font-mono text-[#5B5A6E] mr-1.5">
                            {cf.id}
                          </span>
                          {cf.quote}
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* Part 2: Direct AI Extraction to MoSCoW Candidates */}
      <section className="rounded-xl border border-[#DFD7C5] bg-[#FCFBF7] overflow-hidden">
        <div className="px-5 py-4 border-b border-[#DFD7C5] bg-[#EFE9DA]/60 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <DotMatrixPenguin
              mode={
                isSynthesizing
                  ? 'morphing'
                  : settings.strictZeroAI
                  ? 'outline'
                  : 'filled'
              }
              size={40}
            />
            <div>
              <h3 className="text-sm font-bold text-[#121224]">
                2. Ekstraksi & Sintesis AI Langsung ke Bahan MoSCoW
              </h3>
              <p className="text-xs text-[#5B5A6E]">
                Hasilkan ringkasan inti, Impact Matrix, dan kandidat poin prioritas untuk direview di Human Talk.
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={
              settings.strictZeroAI ||
              isQuotaBlocked ||
              isSynthesizing ||
              selectedClusters.length === 0
            }
            onClick={handleExtractAndSynthesize}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#1A1AFF] hover:bg-[#0F0FD6]  text-white text-xs font-bold disabled:opacity-50 disabled:cursor-not-allowed transition-all cursor-pointer"
          >
            {isSynthesizing ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <DotMatrixPenguin mode="filled" size={16} />
            )}
            <span>Ekstrak & Sintesis AI ke Bahan MoSCoW</span>
          </button>
        </div>

        <div className="p-5 space-y-5">
          {needsLlmCredentials && (
            <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold">
                    Kredensial LLM Tier 3 belum diisi.
                  </p>
                  <p className="text-[11px] text-amber-800 mt-0.5">
                    Masukkan API Key Claude / OpenRouter atau Endpoint URL Custom Provider di Pengaturan untuk menjalankan sintesis AI.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onOpenSettings}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1D28F2] hover:bg-[#1520D6] text-white text-xs font-semibold shrink-0 cursor-pointer transition-colors"
              >
                <span>Atur Endpoint &amp; API Key</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {synthesisError && (
            <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-900 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <span>{synthesisError}</span>
              </div>
              <button
                type="button"
                onClick={onOpenSettings}
                className="underline font-bold shrink-0 cursor-pointer"
              >
                Cek Pengaturan AI
              </button>
            </div>
          )}

          {settings.strictZeroAI && (
            <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800 flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="font-semibold">
                  Mode Strict 0% AI aktif: ekstraksi AI otomatis dinonaktifkan.
                </p>
                <p className="text-[11px] opacity-85 mt-0.5">
                  Anda tetap dapat menyusun poin prioritas secara manual di tab berikutnya.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onOpenSettings}
                  className="underline font-semibold cursor-pointer"
                >
                  Pengaturan
                </button>
                <button
                  type="button"
                  onClick={onGoToHumanTalk}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#1A1AFF] text-white font-semibold cursor-pointer"
                >
                  <span>Lanjut Tambah Poin Manual di Human Talk</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          {!settings.strictZeroAI && isQuotaBlocked && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-center justify-between gap-2">
              <span>
                Kuota token bulanan telah mencapai 100% ({totalTokensUsed.toLocaleString('id-ID')} / {settings.monthlyTokenCap.toLocaleString('id-ID')}). Ekstraksi AI diblokir otomatis.
              </span>
              <button
                type="button"
                onClick={onOpenSettings}
                className="underline font-bold cursor-pointer shrink-0"
              >
                Atur Kuota
              </button>
            </div>
          )}

          {brief ? (
            <div className="space-y-4">
              {/* Core Summary + Impact Matrix */}
              <div className="p-4 rounded-xl bg-[#F4EFE2] border border-[#DFD7C5] space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[#121224]">
                    Ringkasan Masalah Inti ({brief.impactScore} · {brief.impactLevel})
                  </span>
                  {brief.cached && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10.5px] font-semibold bg-[#FBF8F0] text-emerald-700 border border-emerald-200">
                      <CheckCircle2 className="w-3 h-3" />
                      Cached · {brief.tokensUsed} Token
                    </span>
                  )}
                </div>
                <p className="text-xs leading-relaxed text-[#121224]">
                  {brief.problemStatement}
                </p>
              </div>

              <div className="space-y-1.5">
                <p className="text-[11px] text-[#5B5A6E]">
                  Impact Matrix (skor 1–10 dihitung dari jumlah temuan tervalidasi, proporsi Pain/Workaround, dan sebaran sosial):
                </p>
                <div className="grid grid-cols-3 gap-3">
                  <div className="p-3 rounded-xl border border-[#DFD7C5] bg-[#FCFBF7]">
                    <span className="text-[11px] text-[#5B5A6E] block">Reach</span>
                    <span className="text-base font-bold text-[#121224] tabular-nums">
                      {brief.impactMatrix.reach}/10
                    </span>
                  </div>
                  <div className="p-3 rounded-xl border border-[#DFD7C5] bg-[#FCFBF7]">
                    <span className="text-[11px] text-[#5B5A6E] block">Severity</span>
                    <span className="text-base font-bold text-[#121224] tabular-nums">
                      {brief.impactMatrix.severity}/10
                    </span>
                  </div>
                  <div className="p-3 rounded-xl border border-[#DFD7C5] bg-[#FCFBF7]">
                    <span className="text-[11px] text-[#5B5A6E] block">Virality</span>
                    <span className="text-base font-bold text-[#121224] tabular-nums">
                      {brief.impactMatrix.virality}/10
                    </span>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <p className="text-xs text-[#5B5A6E] text-center py-4">
              Centang minimal 1 cluster di atas lalu klik “Ekstrak & Sintesis AI ke Bahan MoSCoW”.
            </p>
          )}

          {/* Extracted Candidate Points */}
          {extractedPoints.length > 0 && (
            <div className="space-y-3 pt-2 border-t border-[#DFD7C5]">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-bold uppercase tracking-wider text-[#5B5A6E]">
                  Kandidat Poin Hasil Ekstraksi AI ({extractedPoints.length})
                </h4>
              </div>
              <div className="space-y-2.5">
                {extractedPoints.map((pt) => (
                  <div
                    key={pt.id}
                    className="p-3.5 rounded-xl border border-[#DFD7C5] bg-[#FCFBF7] flex flex-wrap items-start justify-between gap-3"
                  >
                    <div className="space-y-1 flex-1 min-w-[240px]">
                      <div className="flex items-center gap-2">
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#F4EFE2] text-[#121224]">
                          Saran: {pt.suggestedMoscow}
                        </span>
                        <span className="font-mono text-[10.5px] text-[#5B5A6E]">
                          {pt.evidenceIds.join(', ')}
                        </span>
                      </div>
                      <p className="text-xs font-bold text-[#121224]">
                        {pt.editedTitle || pt.title}
                      </p>
                      <p className="text-[11.5px] text-[#5B5A6E]">
                        {pt.editedDescription || pt.description}
                      </p>
                    </div>
                  </div>
                ))}
              </div>

              <div className="flex justify-end pt-2">
                <button
                  type="button"
                  onClick={onGoToHumanTalk}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-[#1D28F2] hover:bg-[#1520D6] text-white text-xs font-bold cursor-pointer transition-colors"
                >
                  <span>Review & Diskusikan di Human Talk</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
