'use client';

import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  CheckSquare,
  Cpu,
  Loader2,
  Plus,
  Search,
  Square,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  AiExecutionOverrideMode,
  ClusteringScope,
  ExtractedCandidatePoint,
  Finding,
  FindingStatus,
  LocalCluster,
  ProblemBrief,
  RunLocalClusteringRequestDto,
  WorkspaceSettings,
} from '@/types/problemhub';
import {
  getFindingDisplayStatusLabel,
  getMoscowDisplayLabel,
  isFindingIncludedInAnalysis,
  isFindingMappedToEmpathy,
} from '@signal/shared';
import {
  buildLocalClusters,
  getActiveAiEngineDisplay,
} from '@/lib/workspaceDefaults';
import { Button, Dialog, Input } from '@/components/ui';
import { AiBulkJobStateDto } from '@signal/shared';
import { AiActionControl } from './AiActionControl';
import { AiJobProgressBanner } from './AiJobProgressBanner';
import { DotMatrixPenguin } from './DotMatrixPenguin';
import { useNotifications } from './NotificationProvider';

interface AISynthesisTabProps {
  projectName: string;
  findings: Finding[];
  clusters: LocalCluster[];
  brief: ProblemBrief | null;
  extractedPoints: ExtractedCandidatePoint[];
  settings: WorkspaceSettings;
  onUpdateClusters: (clusters: LocalCluster[]) => void;
  onUpdateBriefAndPoints: (
    brief: ProblemBrief | null,
    points: ExtractedCandidatePoint[]
  ) => void;
  onExecuteLocalClustering?: (
    options?: RunLocalClusteringRequestDto
  ) => Promise<void>;
  aiMode?: AiExecutionOverrideMode;
  activeAiJob?: AiBulkJobStateDto | null;
  cancellingAiJobId?: string | null;
  onCancelAiJob?: (job: AiBulkJobStateDto) => Promise<void> | void;
  onDismissAiJob?: (job: AiBulkJobStateDto) => void;
  onAiModeChange?: (mode: AiExecutionOverrideMode) => void;
  onExecuteSynthesis?: (
    selectedClusterIds: string[],
    providerMode?: AiExecutionOverrideMode
  ) => Promise<void>;
  onImportSynthesisJson?: (file: File) => Promise<void>;
  onCreateManualClusterApi?: (payload: {
    theme: string;
    description: string;
    findingIds: string[];
  }) => Promise<void>;
  onToggleClusterSelectedApi?: (id: string, selected: boolean) => Promise<void>;
  onUpdateClusterFindingIdsApi?: (
    id: string,
    findingIds: string[]
  ) => Promise<void>;
  onDeleteClusterApi?: (id: string) => Promise<void>;
  onTriageCluster?: (clusterId: string, status: FindingStatus) => Promise<void>;
  onSendClusterToHumanTalk?: (cluster: LocalCluster) => Promise<void> | void;
  onOpenSettings: () => void;
  onGoToFindings?: () => void;
  onGoToEmpathyMap?: () => void;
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
  onUpdateClusters,
  onUpdateBriefAndPoints,
  onExecuteLocalClustering,
  activeAiJob,
  cancellingAiJobId = null,
  onCancelAiJob,
  onDismissAiJob,
  onExecuteSynthesis,
  onImportSynthesisJson,
  onCreateManualClusterApi,
  onToggleClusterSelectedApi,
  onUpdateClusterFindingIdsApi,
  onDeleteClusterApi,
  onTriageCluster,
  onSendClusterToHumanTalk,
  onOpenSettings,
  onGoToFindings,
  onGoToEmpathyMap,
  onGoToHumanTalk,
}: AISynthesisTabProps) {
  const { notify } = useNotifications();
  const [synthesisError, setSynthesisError] = useState<string | null>(null);
  const aiEngine = getActiveAiEngineDisplay(settings);
  const hasExternalCredentials = Boolean(
    settings.hasApiKey ||
      settings.aiConfig?.hasApiKey ||
      settings.apiKey?.trim() ||
      (settings.cloudAiVendor === 'custom' && settings.llmBaseUrl?.trim())
  );
  const needsLlmCredentials = !hasExternalCredentials;
  const [isClustering, setIsClustering] = useState(false);
  const [isSynthesizing, setIsSynthesizing] = useState(false);
  const [isImportingJson, setIsImportingJson] = useState(false);
  const importJsonInputRef = useRef<HTMLInputElement>(null);
  const [progressStep, setProgressStep] = useState<0 | 1 | 2 | 3>(0);
  const isSynthesisJobRunning = Boolean(
    activeAiJob &&
      (activeAiJob.status === 'running' || activeAiJob.status === 'queued')
  );
  const isProcessingSynthesis = isSynthesizing || isSynthesisJobRunning;

  // Manual cluster creator & quote picker
  const [isAddingCluster, setIsAddingCluster] = useState(false);
  const [isCreatingCluster, setIsCreatingCluster] = useState(false);
  const [manualTitle, setManualTitle] = useState('');
  const [manualDesc, setManualDesc] = useState('');
  const [manualColor, setManualColor] =
    useState<NonNullable<LocalCluster['color']>>('lavender');
  const [manualFindingIds, setManualFindingIds] = useState<string[]>([]);
  const [manualQuoteSearch, setManualQuoteSearch] = useState('');
  const [manualSourcePool, setManualSourcePool] = useState<
    'analysis' | 'all_active'
  >('analysis');

  // Add quotes to existing cluster modal
  const [addQuotesClusterId, setAddQuotesClusterId] = useState<string | null>(
    null
  );
  const [clusterQuoteSearch, setClusterQuoteSearch] = useState('');
  const [clusterQuotePool, setClusterQuotePool] = useState<
    'analysis' | 'all_active'
  >('analysis');
  const [clusterSelectedAddIds, setClusterSelectedAddIds] = useState<string[]>(
    []
  );
  const [isUpdatingClusterQuotes, setIsUpdatingClusterQuotes] = useState(false);

  const activeAnalysisFindings = findings.filter((f) =>
    isFindingIncludedInAnalysis(f)
  );
  const empathyMappedFindings = findings.filter((f) =>
    isFindingMappedToEmpathy(f)
  );
  const empathyIdSet = new Set(empathyMappedFindings.map((f) => f.id));
  const quadrantCounts = {
    Says: empathyMappedFindings.filter((f) => f.quadrant === 'Says').length,
    Thinks: empathyMappedFindings.filter((f) => f.quadrant === 'Thinks').length,
    Feels: empathyMappedFindings.filter((f) => f.quadrant === 'Feels').length,
    Does: empathyMappedFindings.filter((f) => f.quadrant === 'Does').length,
  };
  const allActiveFindings = findings.filter(
    (f) => f.status !== 'Noise / Archived'
  );
  const totalRaw = allActiveFindings.length;
  const [clusteringThreshold, setClusteringThreshold] = useState<number>(() =>
    Math.min(
      0.75,
      Math.max(0.4, settings.clusteringSimilarityThreshold ?? 0.52)
    )
  );
  const [clusteringScope] = useState<ClusteringScope>('valid_only');
  const [triagingClusterId, setTriagingClusterId] = useState<string | null>(
    null
  );
  const [sendingClusterId, setSendingClusterId] = useState<string | null>(null);
  const [pendingDeleteCluster, setPendingDeleteCluster] =
    useState<LocalCluster | null>(null);
  const [deletingClusterId, setDeletingClusterId] = useState<string | null>(
    null
  );

  const handleDeleteCluster = async (cluster: LocalCluster) => {
    const prevClusters = clusters;
    setDeletingClusterId(cluster.id);
    onUpdateClusters(clusters.filter((c) => c.id !== cluster.id));
    if (addQuotesClusterId === cluster.id) setAddQuotesClusterId(null);
    try {
      await onDeleteClusterApi?.(cluster.id);
    } catch {
      onUpdateClusters(prevClusters);
    } finally {
      setDeletingClusterId(null);
    }
  };
  const activePointTitles = new Set(
    extractedPoints
      .filter((pt) => pt.validationStatus !== 'rejected')
      .map((pt) => (pt.editedTitle || pt.title).trim().toLowerCase())
  );

  useEffect(() => {
    setClusteringThreshold(
      Math.min(
        0.75,
        Math.max(0.4, settings.clusteringSimilarityThreshold ?? 0.52)
      )
    );
  }, [settings.clusteringSimilarityThreshold]);

  const scopeEligibleFindings = empathyMappedFindings;
  const eligibleCount = scopeEligibleFindings.length;

  // Hide legacy/stale clusters that hold 0 Empathy Map mapped findings
  const visibleClusters = clusters.filter((c) => {
    const activeInCluster = c.findingIds.filter((id) => empathyIdSet.has(id));
    if (activeInCluster.length > 0) return true;
    return Boolean(c.isManual && c.findingIds.length === 0);
  });

  // Stale = auto clusters still reference quotes that left the Empathy Map.
  const autoClusterIds = visibleClusters
    .filter((c) => !c.isManual)
    .flatMap((c) => c.findingIds);
  const isClusterStale = autoClusterIds.some((id) => !empathyIdSet.has(id));
  // Quotes on the Empathy Map that sit in no cluster (new findings, a deleted
  // cluster or a removed quote). Informational, not an error.
  const clusteredIdSet = new Set(visibleClusters.flatMap((c) => c.findingIds));
  const unclusteredCount =
    visibleClusters.length > 0
      ? scopeEligibleFindings.filter((f) => !clusteredIdSet.has(f.id)).length
      : 0;

  const selectedClusters = visibleClusters.filter((c) => c.selected);

  const manualPoolBase =
    manualSourcePool === 'analysis'
      ? empathyMappedFindings
      : activeAnalysisFindings;
  const manualSearchTerm = manualQuoteSearch.trim().toLowerCase();
  const filteredManualPool = manualPoolBase.filter(
    (f) =>
      !manualSearchTerm ||
      f.id.toLowerCase().includes(manualSearchTerm) ||
      f.quote.toLowerCase().includes(manualSearchTerm) ||
      f.author.toLowerCase().includes(manualSearchTerm)
  );

  const targetAddQuotesCluster =
    visibleClusters.find((c) => c.id === addQuotesClusterId) || null;
  const clusterModalPoolBase =
    clusterQuotePool === 'analysis'
      ? empathyMappedFindings
      : activeAnalysisFindings;
  const clusterSearchTerm = clusterQuoteSearch.trim().toLowerCase();
  const filteredClusterModalPool = targetAddQuotesCluster
    ? clusterModalPoolBase.filter(
        (f) =>
          !targetAddQuotesCluster.findingIds.includes(f.id) &&
          (!clusterSearchTerm ||
            f.id.toLowerCase().includes(clusterSearchTerm) ||
            f.quote.toLowerCase().includes(clusterSearchTerm) ||
            f.author.toLowerCase().includes(clusterSearchTerm))
      )
    : [];

  const handleUpdateClusterQuotes = async (
    cluster: LocalCluster,
    nextFindingIds: string[]
  ) => {
    const uniqueIds = Array.from(new Set(nextFindingIds));
    const prevClusters = clusters;
    onUpdateClusters(
      clusters.map((c) =>
        c.id === cluster.id
          ? { ...c, findingIds: uniqueIds, frequency: uniqueIds.length }
          : c
      )
    );
    if (onUpdateClusterFindingIdsApi) {
      setIsUpdatingClusterQuotes(true);
      try {
        await onUpdateClusterFindingIdsApi(cluster.id, uniqueIds);
      } catch {
        onUpdateClusters(prevClusters);
      } finally {
        setIsUpdatingClusterQuotes(false);
      }
    }
  };

  const handleRunLocalClustering = async () => {
    setIsClustering(true);
    setProgressStep(1);
    const t2 = setTimeout(() => setProgressStep(2), 500);
    const t3 = setTimeout(() => setProgressStep(3), 1100);

    if (onExecuteLocalClustering) {
      try {
        await onExecuteLocalClustering({
          similarityThreshold: clusteringThreshold,
          scope: clusteringScope,
        });
      } finally {
        clearTimeout(t2);
        clearTimeout(t3);
        setIsClustering(false);
        setProgressStep(0);
      }
      return;
    }

    setTimeout(() => {
      const generated = buildLocalClusters(empathyMappedFindings, {
        scope: clusteringScope,
      });
      const manualOnes = clusters.filter((c) => c.isManual);
      onUpdateClusters([...manualOnes, ...generated]);
      setIsClustering(false);
      setProgressStep(0);
    }, 800);
  };

  const handleCreateManualCluster = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualTitle.trim() || isCreatingCluster) return;
    const desc =
      manualDesc.trim() || 'Cluster masalah manual yang disusun peneliti.';

    if (onCreateManualClusterApi) {
      setIsCreatingCluster(true);
      setSynthesisError(null);
      try {
        await onCreateManualClusterApi({
          theme: manualTitle.trim(),
          description: desc,
          findingIds: manualFindingIds,
        });
        setManualTitle('');
        setManualDesc('');
        setManualFindingIds([]);
        setManualQuoteSearch('');
        setManualSourcePool('analysis');
        setIsAddingCluster(false);
      } catch (err) {
        setSynthesisError(
          err instanceof Error
            ? err.message
            : 'Gagal menyimpan cluster manual.'
        );
      } finally {
        setIsCreatingCluster(false);
      }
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
    setManualQuoteSearch('');
    setManualSourcePool('analysis');
    setIsAddingCluster(false);
  };

  const handleExtractAndSynthesize = async () => {
    if (empathyMappedFindings.length === 0) {
      setSynthesisError(
        'Empathy Map belum terisi. Petakan minimal 1 kutipan ke kuadran Says, Thinks, Feels, atau Does di tab Empathy Map sebelum menjalankan Generate Sintesis AI.'
      );
      return;
    }
    if (needsLlmCredentials) {
      setSynthesisError(
        'Generate Sintesis AI membutuhkan LLM Eksternal. Silakan atur API Key atau Endpoint di Pengaturan > Mesin AI.'
      );
      return;
    }
    setSynthesisError(null);
    setIsSynthesizing(true);
    setProgressStep(1);
    const t2 = setTimeout(() => setProgressStep(2), 500);
    const t3 = setTimeout(() => setProgressStep(3), 1100);

    if (onExecuteSynthesis) {
      try {
        await onExecuteSynthesis(
          selectedClusters.map((c) => c.id),
          'external'
        );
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
      title: 'Koneksi AI Bermasalah',
      source: 'AI Synthesis',
      message: offlineMessage,
      actionLabel: 'Cek Pengaturan AI',
      actionTarget: 'settings_ai',
    });
  };

  return (
    <div className="h-full overflow-y-auto p-6 space-y-6 bg-[#F4EFE2]">
      {/* Live Step-by-Step Progress Bar */}
      <AnimatePresence>
        {(activeAiJob &&
          (activeAiJob.status === 'running' ||
            activeAiJob.status === 'queued' ||
            activeAiJob.status === 'failed' ||
            activeAiJob.status === 'cancelled')) ||
        isSynthesizing ? (
          <motion.div
            key="ai-synthesis-job-progress"
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
          >
            <AiJobProgressBanner
              job={activeAiJob}
              isActiveFallback={isSynthesizing && !activeAiJob}
              fallbackMessage="Menyiapkan sintesis AI & mendeteksi keterlacakan bukti (FND)..."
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
          </motion.div>
        ) : (
          isClustering && (
            <motion.div
              key="local-clustering-progress"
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
                      `Membaca ${eligibleCount} temuan terpetakan di Empathy Map...`}
                    {progressStep === 2 &&
                      'Mendeteksi pola masalah & keterlacakan bukti (FND)...'}
                    {progressStep === 3 &&
                      'Menyusun kandidat klaster topik riset...'}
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
          )
        )}
      </AnimatePresence>
      {/* Part 1: Pengelompokan Topik Lokal */}
      <section className="rounded-xl border border-[#DFD7C5] bg-[#FCFBF7] overflow-hidden">
        <div className="px-5 py-4 border-b border-[#DFD7C5] bg-[#EFE9DA]/60 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-[#121224]">
              1. Pengelompokan Topik Lokal
            </h3>
            <p className="text-xs text-[#5B5A6E]">
              Kelompokkan {eligibleCount} temuan dari Empathy Map dengan ambang{' '}
              <span className="font-mono font-semibold text-[#121224]">
                {clusteringThreshold.toFixed(2)}
              </span>{' '}
              serta pemisahan jalur Pain Point, Workaround, dan Positif.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onImportSynthesisJson && (
              <>
                <input
                  ref={importJsonInputRef}
                  type="file"
                  accept=".json,application/json"
                  className="hidden"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (!file) return;
                    setIsImportingJson(true);
                    try {
                      await onImportSynthesisJson(file);
                    } catch {
                      // Error notification handled by parent
                    } finally {
                      setIsImportingJson(false);
                    }
                  }}
                />
                <button
                  type="button"
                  disabled={isImportingJson}
                  onClick={() => importJsonInputRef.current?.click()}
                  title="Import hasil kurasi temuan, Empathy Map, klaster, Human Talk, MoSCoW, & Resume dari file JSON"
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#FCFBF7] hover:bg-[#EFE9DA] border border-[#DFD7C5] text-xs font-bold text-[#121224] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                >
                  {isImportingJson ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-[#1D28F2]" />
                  ) : (
                    <Upload className="w-3.5 h-3.5 text-[#1D28F2]" />
                  )}
                  <span>
                    {isImportingJson
                      ? 'Mengimpor JSON...'
                      : 'Import Hasil Analisa (JSON)'}
                  </span>
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => setIsAddingCluster((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#FCFBF7] hover:bg-[#EFE9DA] border border-[#DFD7C5] text-xs font-bold text-[#121224] cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Tambah Cluster Manual</span>
            </button>
            <button
              type="button"
              onClick={handleRunLocalClustering}
              disabled={isClustering || eligibleCount === 0}
              title={
                eligibleCount === 0
                  ? 'Empathy Map belum terisi. Petakan kutipan di tab Empathy Map terlebih dahulu.'
                  : `Kelompokkan ${eligibleCount} temuan Empathy Map dengan ${
                      settings.localClusteringModel === 'minilm-l12-v2'
                        ? 'MiniLM-L12-v2'
                        : 'TF-IDF Fast'
                    } lokal`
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

        {/* Clustering Calibration Bar: Scope Summary + Sensitivity Slider */}
        <div className="px-5 py-3 border-b border-[#DFD7C5] bg-[#F4EFE2]/70 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-[11px] font-semibold text-[#5B5A6E]">
              Sumber Utama:
            </span>
            <span className="inline-flex items-center px-2.5 py-1 rounded-lg bg-[#EEF0FF] border border-[#CFD6FF] text-[11px] font-semibold text-[#1D28F2]">
              Empathy Map ({eligibleCount} temuan)
            </span>
            {eligibleCount > 0 && (
              <div className="inline-flex items-center gap-1.5 flex-wrap text-[10.5px] font-mono text-[#5B5A6E]">
                <span className="px-1.5 py-0.5 rounded bg-[#FCFBF7] border border-[#DFD7C5]">
                  Says: {quadrantCounts.Says}
                </span>
                <span className="px-1.5 py-0.5 rounded bg-[#FCFBF7] border border-[#DFD7C5]">
                  Thinks: {quadrantCounts.Thinks}
                </span>
                <span className="px-1.5 py-0.5 rounded bg-[#FCFBF7] border border-[#DFD7C5]">
                  Feels: {quadrantCounts.Feels}
                </span>
                <span className="px-1.5 py-0.5 rounded bg-[#FCFBF7] border border-[#DFD7C5]">
                  Does: {quadrantCounts.Does}
                </span>
              </div>
            )}
          </div>

          <div className="flex items-center gap-3 min-w-[260px] flex-1 max-w-sm">
            <label className="text-[11px] font-semibold text-[#5B5A6E] shrink-0">
              Sensitivitas Kemiripan:
            </label>
            <input
              type="range"
              min={0.4}
              max={0.75}
              step={0.01}
              value={clusteringThreshold}
              onChange={(e) => setClusteringThreshold(parseFloat(e.target.value))}
              aria-label="Sensitivitas Kemiripan Clustering"
              className="flex-1 accent-[#1D28F2] cursor-pointer"
            />
            <span className="font-mono text-[11px] font-bold text-[#1D28F2] bg-[#FCFBF7] border border-[#DFD7C5] px-2 py-0.5 rounded tabular-nums">
              {clusteringThreshold.toFixed(2)}
            </span>
          </div>
        </div>

        <div className="p-5 space-y-4">
          {eligibleCount === 0 && !isClustering && (
            <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <div className="space-y-0.5 leading-relaxed">
                  <p className="font-semibold">
                    Empathy Map belum terisi ({activeAnalysisFindings.length} dari {totalRaw} temuan sudah menjadi Bahan Analisa).
                  </p>
                  <p className="text-amber-800">
                    Pengelompokan topik dan Generate Sintesis AI mengambil data dari <strong>Empathy Map</strong> (kuadran Says, Thinks, Feels, Does). Petakan kutipan di tab Empathy Map terlebih dahulu.
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {onGoToEmpathyMap && (
                  <button
                    type="button"
                    onClick={onGoToEmpathyMap}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1D28F2] hover:bg-[#1520D6] text-white text-xs font-semibold cursor-pointer transition-colors"
                  >
                    <span>Buka Empathy Map</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                )}
                {activeAnalysisFindings.length === 0 && onGoToFindings && (
                  <button
                    type="button"
                    onClick={onGoToFindings}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#FCFBF7] hover:bg-[#F4EFE2] border border-amber-300 text-amber-900 text-xs font-semibold cursor-pointer transition-colors"
                  >
                    <span>Pilah di Hasil Temuan</span>
                  </button>
                )}
              </div>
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
              <div className="space-y-2 pt-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-[#121224]">
                    Pilih Kutipan Temuan ({manualFindingIds.length} dipilih)
                  </span>
                  <div className="inline-flex items-center rounded-lg bg-[#EFE9DA] border border-[#DFD7C5] p-0.5">
                    <button
                      type="button"
                      onClick={() => setManualSourcePool('analysis')}
                      className={`px-2 py-0.5 rounded-md text-[10.5px] font-semibold cursor-pointer transition-colors ${
                        manualSourcePool === 'analysis'
                          ? 'bg-[#1D28F2] text-white'
                          : 'text-[#5B5A6E] hover:text-[#121224]'
                      }`}
                    >
                      Empathy Map ({empathyMappedFindings.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setManualSourcePool('all_active')}
                      className={`px-2 py-0.5 rounded-md text-[10.5px] font-semibold cursor-pointer transition-colors ${
                        manualSourcePool === 'all_active'
                          ? 'bg-[#121224] text-white'
                          : 'text-[#5B5A6E] hover:text-[#121224]'
                      }`}
                    >
                      Bahan Analisa Aktif ({activeAnalysisFindings.length})
                    </button>
                  </div>
                </div>

                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-[#5B5A6E] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={manualQuoteSearch}
                    onChange={(e) => setManualQuoteSearch(e.target.value)}
                    placeholder="Cari kutipan, ID FND, atau penulis..."
                    className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-[#D5CCB8] bg-[#FCFBF7] text-xs text-[#121224] focus:outline-none focus:border-[#1D28F2]"
                  />
                </div>

                {filteredManualPool.length === 0 ? (
                  <div className="p-3 rounded-xl bg-[#FCFBF7] border border-[#DFD7C5] text-center space-y-2">
                    <p className="text-[11.5px] text-[#5B5A6E]">
                      {manualSourcePool === 'analysis' &&
                      empathyMappedFindings.length === 0
                        ? 'Belum ada temuan terpetakan di Empathy Map.'
                        : 'Tidak ada kutipan yang cocok dengan pencarian.'}
                    </p>
                    {manualSourcePool === 'analysis' &&
                      activeAnalysisFindings.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setManualSourcePool('all_active')}
                          className="inline-flex items-center px-2.5 py-1 rounded-lg bg-[#EEF0FF] border border-[#CFD6FF] text-[11px] font-semibold text-[#1D28F2] cursor-pointer"
                        >
                          Tampilkan Bahan Analisa Aktif ({activeAnalysisFindings.length})
                        </button>
                      )}
                  </div>
                ) : (
                  <div className="max-h-44 overflow-y-auto space-y-1.5 p-2 rounded-xl bg-[#FCFBF7] border border-[#DFD7C5]">
                    {filteredManualPool.map((f) => {
                      const checked = manualFindingIds.includes(f.id);
                      return (
                        <label
                          key={f.id}
                          className={`flex items-start gap-2.5 px-2.5 py-2 rounded-lg text-[11.5px] border cursor-pointer transition-colors ${
                            checked
                              ? 'bg-[#EEF0FF]/70 border-[#1D28F2]'
                              : 'bg-[#FCFBF7] border-[#DFD7C5] hover:bg-[#F4EFE2]'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setManualFindingIds((prev) =>
                                checked
                                  ? prev.filter((id) => id !== f.id)
                                  : [...prev, f.id]
                              )
                            }
                            className="mt-0.5 accent-[#1D28F2] cursor-pointer shrink-0"
                          />
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="font-mono text-[10.5px] font-bold text-[#121224]">
                                {f.id}
                              </span>
                              <span className="text-[10px] px-1.5 py-0.2 rounded bg-[#EFE9DA] text-[#5B5A6E] font-medium">
                                {f.source}
                              </span>
                              <span className="text-[10px] px-1.5 py-0.2 rounded bg-[#F4EFE2] border border-[#DFD7C5] text-[#5B5A6E]">
                                {getFindingDisplayStatusLabel(f.status)}
                              </span>
                            </div>
                            <p className="text-[#121224] line-clamp-2 leading-snug">
                              “{f.quote}”
                            </p>
                          </div>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsAddingCluster(false)}
                  className="px-3 py-1.5 rounded-lg border border-[#D5CCB8] bg-[#FCFBF7] text-xs font-semibold text-[#4A4754] cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isCreatingCluster}
                  className="px-4 py-1.5 rounded-lg bg-[#1D28F2] hover:bg-[#1520D6] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  {isCreatingCluster ? 'Menyimpan...' : 'Simpan Cluster'}
                </button>
              </div>
            </form>
          )}

          {isClusterStale ? (
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800">
              Sebagian kutipan di cluster otomatis sudah tidak ada di Empathy Map. Klik “Jalankan Clustering Lokal” untuk menyegarkan (cluster manual tetap aman).
            </div>
          ) : (
            unclusteredCount > 0 && (
              <div className="p-3 rounded-xl bg-[#F4EFE2] border border-[#DFD7C5] text-xs text-[#4A4754]">
                {unclusteredCount} kutipan Empathy Map belum masuk cluster mana pun. Tambahkan lewat “+ Tambah Kutipan” atau klik “Jalankan Clustering Lokal” untuk mengelompokkan ulang cluster otomatis.
              </div>
            )
          )}

          {visibleClusters.length === 0 ? (
            <p className="py-6 text-center text-xs text-[#5B5A6E]">
              {eligibleCount === 0
                ? 'Belum ada temuan di Empathy Map (Says, Thinks, Feels, Does) untuk membentuk cluster.'
                : `Klik “Jalankan Clustering Lokal” untuk mengelompokkan ${eligibleCount} temuan dari Empathy Map.`}
            </p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {visibleClusters.map((cluster) => {
                const clusterFindings = empathyMappedFindings.filter((f) =>
                  cluster.findingIds.includes(f.id)
                );
                const rawInCluster = clusterFindings.filter(
                  (f) => f.status === 'Raw / Perlu Triage'
                ).length;
                const isPositiveCluster = /^(Apresiasi|Positif):/i.test(cluster.theme);
                const isWorkaroundCluster = /^(Workaround|Solusi Sementara)/i.test(
                  cluster.theme
                );
                const isTriagingThis = triagingClusterId === cluster.id;
                const colorSpec = CLUSTER_COLORS.find(
                  (c) => c.id === cluster.color
                );
                return (
                  <div
                    key={cluster.id}
                    onClick={() => {
                      const nextSelected = !cluster.selected;
                      const prevClusters = clusters;
                      onUpdateClusters(
                        clusters.map((c) =>
                          c.id === cluster.id
                            ? { ...c, selected: nextSelected }
                            : c
                        )
                      );
                      void onToggleClusterSelectedApi
                        ?.(cluster.id, nextSelected)
                        .catch(() => {
                          onUpdateClusters(prevClusters);
                        });
                    }}
                    className={`p-4 rounded-xl border cursor-pointer transition-all flex flex-col justify-between gap-2.5 ${
                      cluster.selected
                        ? colorSpec?.card ||
                          'border-[#E9B949] bg-[#F4EFE2]'
                        : 'border-[#DFD7C5] bg-[#FCFBF7] hover:border-[#C7BDA8]'
                    }`}
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2 mb-1.5">
                        <div className="flex items-start gap-2 min-w-0">
                          {cluster.selected ? (
                            <CheckSquare className="w-4 h-4 text-[#121224] shrink-0 mt-0.5" />
                          ) : (
                            <Square className="w-4 h-4 text-[#5B5A6E] shrink-0 mt-0.5" />
                          )}
                          <div className="min-w-0 space-y-1">
                            <h4 className="text-[13px] font-bold text-[#121224]">
                              {cluster.theme}
                            </h4>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span
                                className={`px-2 py-0.2 rounded-full border text-[10px] font-semibold ${
                                  isPositiveCluster
                                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                    : isWorkaroundCluster
                                    ? 'bg-amber-50 text-amber-800 border-amber-200'
                                    : 'bg-rose-50 text-rose-800 border-rose-200'
                                }`}
                              >
                                {isPositiveCluster
                                  ? 'Positif'
                                  : isWorkaroundCluster
                                  ? 'Workaround'
                                  : 'Pain Point'}
                              </span>
                              {rawInCluster > 0 && (
                                <span className="px-2 py-0.2 rounded-full border border-[#DFD7C5] bg-[#FCFBF7] text-[10px] font-mono text-[#5B5A6E]">
                                  {rawInCluster} perlu label
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                        <div
                          className="flex items-center gap-1.5 shrink-0"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setAddQuotesClusterId(cluster.id);
                              setClusterQuoteSearch('');
                              setClusterQuotePool('analysis');
                              setClusterSelectedAddIds([]);
                            }}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#EEF0FF] hover:bg-[#E1E5FF] border border-[#CFD6FF] text-[10.5px] font-semibold text-[#1D28F2] cursor-pointer transition-colors"
                          >
                            <Plus className="w-3 h-3" />
                            <span>Tambah Kutipan</span>
                          </button>
                          <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-[#FCFBF7] border border-[#DFD7C5] tabular-nums">
                            {clusterFindings.length} kutipan
                          </span>
                          <button
                            type="button"
                            disabled={deletingClusterId === cluster.id}
                            onClick={() => setPendingDeleteCluster(cluster)}
                            aria-label={`Hapus cluster ${cluster.theme}`}
                            title="Hapus cluster (kutipan tetap aman)"
                            className="p-1 rounded-md text-[#5B5A6E] hover:text-rose-600 hover:bg-rose-50 cursor-pointer transition-colors disabled:opacity-50"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                      <p className="text-xs text-[#5B5A6E] pl-6 mb-2.5">
                        {cluster.description}
                      </p>
                      <div
                        className="pl-6 space-y-1.5 max-h-40 overflow-y-auto pr-0.5"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {clusterFindings.length === 0 ? (
                          <p className="text-[11px] text-[#5B5A6E] italic">
                            Belum ada kutipan di cluster ini. Klik + Tambah Kutipan untuk menambahkan.
                          </p>
                        ) : (
                          clusterFindings.map((cf) => (
                            <div
                              key={cf.id}
                              className="text-[11.5px] text-[#5B5A6E] bg-[#FCFBF7]/90 border border-[#DFD7C5] rounded-xl px-2.5 py-1.5 flex items-start justify-between gap-2 group/item"
                            >
                              <div className="min-w-0 flex-1 line-clamp-2">
                                <span className="font-mono font-semibold text-[#121224] mr-1.5">
                                  {cf.id}
                                </span>
                                {cf.quadrant && (
                                  <span className="inline-block font-mono text-[9.5px] font-semibold px-1.5 py-0.2 rounded bg-[#EFE9DA] text-[#5B5A6E] mr-1.5">
                                    {cf.quadrant}
                                  </span>
                                )}
                                {cf.quote}
                              </div>
                              <button
                                type="button"
                                disabled={isUpdatingClusterQuotes}
                                onClick={() =>
                                  void handleUpdateClusterQuotes(
                                    cluster,
                                    cluster.findingIds.filter((id) => id !== cf.id)
                                  )
                                }
                                title="Hapus kutipan dari cluster"
                                aria-label={`Hapus ${cf.id} dari cluster`}
                                className="p-0.5 rounded text-[#5B5A6E] hover:text-rose-600 hover:bg-rose-50 shrink-0 cursor-pointer transition-colors disabled:opacity-50"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ))
                        )}
                      </div>
                    </div>

                    {/* Cluster-First Quick Triage & Strict 0% AI Actions */}
                    {((onTriageCluster && clusterFindings.length > 0) ||
                      (settings.strictZeroAI && onSendClusterToHumanTalk)) && (
                      <div
                        className="pl-6 pt-2.5 border-t border-[#DFD7C5]/80 flex flex-wrap items-center gap-1.5"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {settings.strictZeroAI &&
                          onSendClusterToHumanTalk &&
                          (activePointTitles.has(
                            cluster.theme.trim().toLowerCase()
                          ) ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#EEF0FF] border border-[#CFD6FF] text-[10.5px] font-semibold text-[#1D28F2]">
                              <CheckCircle2 className="w-3 h-3" />
                              <span>Sudah di Tinjau &amp; Diskusi</span>
                            </span>
                          ) : (
                            <button
                              type="button"
                              disabled={sendingClusterId === cluster.id}
                              onClick={async () => {
                                setSendingClusterId(cluster.id);
                                try {
                                  await onSendClusterToHumanTalk(cluster);
                                } finally {
                                  setSendingClusterId(null);
                                }
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#1D28F2] hover:bg-[#1520D6] text-white text-[10.5px] font-semibold cursor-pointer disabled:opacity-50 transition-colors"
                            >
                              {sendingClusterId === cluster.id ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : (
                                <ArrowRight className="w-3 h-3" />
                              )}
                              <span>Kirim ke Tinjau &amp; Diskusi</span>
                            </button>
                          ))}
                        {onTriageCluster && clusterFindings.length > 0 && (
                          <>
                            {(() => {
                              // Lead with the label that matches this cluster's lane.
                              const laneStatus: FindingStatus = isPositiveCluster
                                ? 'Positif / Delighter'
                                : isWorkaroundCluster
                                ? 'Workaround'
                                : 'Pain Point';
                              const options: {
                                status: FindingStatus;
                                label: string;
                                cls: string;
                              }[] = [
                                {
                                  status: 'Pain Point',
                                  label: 'Pain Point',
                                  cls: 'bg-rose-50 hover:bg-rose-100 border-rose-200 text-rose-800',
                                },
                                {
                                  status: 'Workaround',
                                  label: 'Workaround',
                                  cls: 'bg-amber-50 hover:bg-amber-100 border-amber-200 text-amber-800',
                                },
                                {
                                  status: 'Positif / Delighter',
                                  label: 'Positif',
                                  cls: 'bg-emerald-50 hover:bg-emerald-100 border-emerald-200 text-emerald-800',
                                },
                              ];
                              const ordered = [
                                ...options.filter((o) => o.status === laneStatus),
                                ...options.filter((o) => o.status !== laneStatus),
                              ];
                              return ordered.map((o, idx) => (
                                <button
                                  key={o.status}
                                  type="button"
                                  disabled={isTriagingThis}
                                  title={`Beri label ${o.label} ke semua ${clusterFindings.length} kutipan di cluster ini`}
                                  onClick={async () => {
                                    setTriagingClusterId(cluster.id);
                                    try {
                                      await onTriageCluster(cluster.id, o.status);
                                    } finally {
                                      setTriagingClusterId(null);
                                    }
                                  }}
                                  className={`px-2.5 py-1 rounded-lg border text-[10.5px] font-semibold cursor-pointer disabled:opacity-50 ${o.cls}`}
                                >
                                  {idx === 0
                                    ? `Konfirmasi Semua sebagai ${o.label}`
                                    : `Ubah ke ${o.label}`}
                                </button>
                              ));
                            })()}
                            <button
                              type="button"
                              disabled={isTriagingThis}
                              onClick={async () => {
                                setTriagingClusterId(cluster.id);
                                try {
                                  await onTriageCluster(
                                    cluster.id,
                                    'Noise / Archived'
                                  );
                                } finally {
                                  setTriagingClusterId(null);
                                }
                              }}
                              title="Ubah status semua kutipan di cluster ini menjadi Noise / Archived. Bisa dipulihkan dari tab Hasil Temuan."
                              className="px-2.5 py-1 rounded-lg bg-[#FCFBF7] hover:bg-[#EFE9DA] border border-[#DFD7C5] text-[10.5px] font-semibold text-[#5B5A6E] hover:text-[#121224] cursor-pointer disabled:opacity-50"
                            >
                              Arsipkan Kutipan ke Noise
                            </button>
                          </>
                        )}
                      </div>
                    )}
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
                isProcessingSynthesis
                  ? 'morphing'
                  : settings.strictZeroAI
                  ? 'outline'
                  : 'filled'
              }
              size={40}
            />
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-bold text-[#121224]">
                  2. Ringkasan Masalah &amp; Pembuatan Prioritas Otomatis
                </h3>
                <span
                  className={`px-2 py-0.5 rounded-md border font-mono text-[10.5px] font-semibold ${
                    hasExternalCredentials
                      ? 'bg-[#EEF0FF] border-[#CFD6FF] text-[#1D28F2]'
                      : 'bg-amber-50 border-amber-200 text-amber-800'
                  }`}
                >
                  {hasExternalCredentials
                    ? aiEngine.mode === 'cloud_token'
                      ? aiEngine.shortBadge
                      : settings.aiConfig?.model ||
                        settings.llmModelName ||
                        'LLM Eksternal'
                    : 'Atur LLM di Pengaturan'}
                </span>
              </div>
              <p className="text-xs text-[#5B5A6E] mt-0.5">
                Sintesis ringkasan masalah, matriks dampak, dan kandidat poin prioritas otomatis berbasis data Empathy Map.
              </p>
            </div>
          </div>

          <div data-tour="synthesis-primary-action" className="inline-flex">
            <AiActionControl
              settings={settings}
              onExecute={() => handleExtractAndSynthesize()}
              onOpenSettings={onOpenSettings}
              buttonLabel="Generate Sintesis AI"
              loadingLabel="Menyintesis…"
              isLoading={isProcessingSynthesis}
              disabled={empathyMappedFindings.length === 0}
              variant="primary"
            />
          </div>
        </div>

        <div className="p-5 space-y-5">
          {needsLlmCredentials && (
            <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold">
                    Kredensial model AI belum diisi.
                  </p>
                  <p className="text-[11px] text-amber-800 mt-0.5">
                    Isi API Key atau Base URL Endpoint di Pengaturan untuk menjalankan sintesis AI.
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

          {brief && eligibleCount > 0 ? (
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
                  Impact Matrix (skor 1–10 dihitung dari jumlah temuan valid, proporsi Pain Point/Workaround, dan sebaran sosial):
                </p>
                <div className="grid grid-cols-3 gap-3">
                  <div className="p-3 rounded-xl border border-[#DFD7C5] bg-[#FCFBF7]">
                    <span className="text-[11px] text-[#5B5A6E] block">Reach</span>
                    <span className="text-base font-bold text-[#121224] tabular-nums">
                      {brief.impactMatrix?.reach ?? 0}/10
                    </span>
                  </div>
                  <div className="p-3 rounded-xl border border-[#DFD7C5] bg-[#FCFBF7]">
                    <span className="text-[11px] text-[#5B5A6E] block">Severity</span>
                    <span className="text-base font-bold text-[#121224] tabular-nums">
                      {brief.impactMatrix?.severity ?? 0}/10
                    </span>
                  </div>
                  <div className="p-3 rounded-xl border border-[#DFD7C5] bg-[#FCFBF7]">
                    <span className="text-[11px] text-[#5B5A6E] block">Virality</span>
                    <span className="text-base font-bold text-[#121224] tabular-nums">
                      {brief.impactMatrix?.virality ?? 0}/10
                    </span>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <div className="text-xs text-[#5B5A6E] text-center py-4 space-y-2">
              <p>
                {eligibleCount === 0
                  ? 'Empathy Map belum terisi. Isi minimal 1 kutipan ke kuadran Says, Thinks, Feels, atau Does sebelum menjalankan Generate Sintesis AI.'
                  : 'Centang minimal 1 cluster di atas lalu klik “Generate Sintesis AI”.'}
              </p>
              {eligibleCount === 0 && onGoToEmpathyMap && (
                <button
                  type="button"
                  onClick={onGoToEmpathyMap}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#FCFBF7] hover:bg-[#F4EFE2] border border-[#DFD7C5] text-xs font-semibold text-[#121224] cursor-pointer transition-colors"
                >
                  <span>Isi Empathy Map Terlebih Dahulu</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          )}

          {/* Extracted Candidate Points */}
          {extractedPoints.length > 0 && eligibleCount > 0 && (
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
                          Saran: {getMoscowDisplayLabel(pt.suggestedMoscow)}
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
                  <span>Lanjut ke Human Talk</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
        </div>
      </section>

      <Dialog
        open={Boolean(targetAddQuotesCluster)}
        onClose={() => setAddQuotesClusterId(null)}
        title={`Tambah Kutipan ke "${targetAddQuotesCluster?.theme || ''}"`}
        subtitle="Pilih temuan tambahan untuk dimasukkan ke dalam cluster ini."
        maxWidthClass="max-w-2xl"
      >
        {targetAddQuotesCluster && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-semibold text-[#5B5A6E]">
                Sumber Pilihan:
              </span>
              <div className="inline-flex items-center rounded-lg bg-[#EFE9DA] border border-[#DFD7C5] p-0.5">
                <button
                  type="button"
                  onClick={() => setClusterQuotePool('analysis')}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer transition-colors ${
                    clusterQuotePool === 'analysis'
                      ? 'bg-[#1D28F2] text-white'
                      : 'text-[#5B5A6E] hover:text-[#121224]'
                  }`}
                >
                  Empathy Map ({empathyMappedFindings.length})
                </button>
                <button
                  type="button"
                  onClick={() => setClusterQuotePool('all_active')}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer transition-colors ${
                    clusterQuotePool === 'all_active'
                      ? 'bg-[#121224] text-white'
                      : 'text-[#5B5A6E] hover:text-[#121224]'
                  }`}
                >
                  Bahan Analisa Aktif ({activeAnalysisFindings.length})
                </button>
              </div>
            </div>

            <Input
              value={clusterQuoteSearch}
              onChange={(e) => setClusterQuoteSearch(e.target.value)}
              placeholder="Cari kutipan, ID FND, atau penulis..."
              leadingIcon={<Search className="w-3.5 h-3.5" />}
            />

            <div className="max-h-72 overflow-y-auto space-y-2 pr-1">
              {filteredClusterModalPool.length === 0 ? (
                <div className="p-4 rounded-xl border border-[#DFD7C5] bg-[#F4EFE2]/70 text-center space-y-2">
                  <p className="text-xs text-[#5B5A6E]">
                    {clusterQuotePool === 'analysis' &&
                    empathyMappedFindings.length === 0
                      ? 'Belum ada temuan terpetakan di Empathy Map.'
                      : 'Semua temuan yang cocok sudah berada di cluster ini atau tidak ditemukan.'}
                  </p>
                  {clusterQuotePool === 'analysis' &&
                    activeAnalysisFindings.length > 0 && (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => setClusterQuotePool('all_active')}
                      >
                        Tampilkan Bahan Analisa Aktif ({activeAnalysisFindings.length})
                      </Button>
                    )}
                </div>
              ) : (
                filteredClusterModalPool.map((f) => {
                  const checked = clusterSelectedAddIds.includes(f.id);
                  return (
                    <label
                      key={f.id}
                      className={`flex items-start gap-2.5 p-3 rounded-xl border cursor-pointer transition-colors ${
                        checked
                          ? 'bg-[#EEF0FF]/70 border-[#1D28F2]'
                          : 'bg-[#FCFBF7] border-[#DFD7C5] hover:bg-[#F4EFE2]'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setClusterSelectedAddIds((prev) =>
                            checked
                              ? prev.filter((id) => id !== f.id)
                              : [...prev, f.id]
                          )
                        }
                        className="mt-1 accent-[#1D28F2] cursor-pointer shrink-0"
                      />
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-mono text-[11px] font-bold text-[#121224]">
                            {f.id}
                          </span>
                          <span className="text-[10.5px] px-1.5 py-0.5 rounded bg-[#EFE9DA] text-[#5B5A6E] font-medium">
                            {f.source}
                          </span>
                          <span className="text-[10.5px] px-1.5 py-0.5 rounded bg-[#F4EFE2] border border-[#DFD7C5] text-[#5B5A6E]">
                            {getFindingDisplayStatusLabel(f.status)}
                          </span>
                        </div>
                        <p className="text-xs text-[#121224] leading-relaxed">
                          “{f.quote}”
                        </p>
                      </div>
                    </label>
                  );
                })
              )}
            </div>

            <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#DFD7C5]">
              <span className="text-xs text-[#5B5A6E]">
                {clusterSelectedAddIds.length} kutipan dipilih
              </span>
              <div className="flex items-center gap-2">
                <Button
                  variant="ghost"
                  onClick={() => setAddQuotesClusterId(null)}
                >
                  Batal
                </Button>
                <Button
                  variant="primary"
                  disabled={
                    clusterSelectedAddIds.length === 0 ||
                    isUpdatingClusterQuotes
                  }
                  onClick={async () => {
                    await handleUpdateClusterQuotes(targetAddQuotesCluster, [
                      ...targetAddQuotesCluster.findingIds,
                      ...clusterSelectedAddIds,
                    ]);
                    setAddQuotesClusterId(null);
                  }}
                >
                  {isUpdatingClusterQuotes
                    ? 'Menyimpan...'
                    : `Tambahkan (${clusterSelectedAddIds.length})`}
                </Button>
              </div>
            </div>
          </div>
        )}
      </Dialog>
      <Dialog
        open={pendingDeleteCluster !== null}
        onClose={() => setPendingDeleteCluster(null)}
        title="Hapus cluster ini?"
        subtitle={
          pendingDeleteCluster
            ? `“${pendingDeleteCluster.theme}”`
            : undefined
        }
        maxWidthClass="max-w-md"
        bodyClassName="px-6 py-4 space-y-2"
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => setPendingDeleteCluster(null)}
            >
              Batal
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                const target = pendingDeleteCluster;
                setPendingDeleteCluster(null);
                if (target) void handleDeleteCluster(target);
              }}
            >
              Hapus Cluster
            </Button>
          </>
        }
      >
        <p className="text-xs leading-relaxed text-[#4A4754]">
          Hanya pengelompokannya yang dihapus. Kutipan di dalamnya tetap ada di
          Empathy Map dan statusnya tidak berubah.
        </p>
        {pendingDeleteCluster && !pendingDeleteCluster.isManual && (
          <p className="text-xs leading-relaxed text-[#5B5A6E]">
            Cluster otomatis bisa terbentuk lagi saat Anda menjalankan
            “Jalankan Clustering Lokal”.
          </p>
        )}
        <p className="text-xs leading-relaxed text-[#5B5A6E]">
          Ingin menyingkirkan kutipannya juga? Gunakan “Arsipkan Kutipan ke
          Noise”.
        </p>
      </Dialog>
    </div>
  );
}
