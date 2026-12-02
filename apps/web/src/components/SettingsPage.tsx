'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Database,
  Download,
  Eye,
  EyeOff,
  FileText,
  Gauge,
  Globe,
  RotateCcw,
  Save,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Upload,
  Wifi,
} from 'lucide-react';
import { DEFAULT_SETTINGS } from '@/data/mockData';
import { apiFetch, DATA_MODE } from '@/lib/apiClient';
import {
  Project,
  TestLlmResponseDto,
  WorkspaceSettings,
} from '@/types/problemhub';

interface SettingsPageProps {
  settings: WorkspaceSettings;
  projects: Project[];
  totalTokensUsed: number;
  onSaveSettings: (next: WorkspaceSettings) => void;
  onImportBackup?: (payload: {
    projects: Project[];
    settings: WorkspaceSettings;
  }) => void;
  onClearAICache: () => void;
  onResetDemoData: () => void;
}

type SettingsSectionId =
  | 'ai-engine'
  | 'quota-cache'
  | 'scraping-worker'
  | 'methodology-pdf'
  | 'workspace-data';

const SECTIONS: {
  id: SettingsSectionId;
  label: string;
  desc: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  {
    id: 'ai-engine',
    label: 'AI Engine & Routing',
    desc: 'Strict 0% AI, MiniLM, LLM & parameter',
    icon: Cpu,
  },
  {
    id: 'quota-cache',
    label: 'Kuota & Cache',
    desc: 'Hard cap, guardrails & TTL cache',
    icon: Gauge,
  },
  {
    id: 'scraping-worker',
    label: 'Scraping & Worker',
    desc: 'Kanal intake, rate limit & proxy',
    icon: Globe,
  },
  {
    id: 'methodology-pdf',
    label: 'Metodologi & PDF',
    desc: 'Aturan riset & komponen cetak PDF',
    icon: FileText,
  },
  {
    id: 'workspace-data',
    label: 'Data & Pemeliharaan',
    desc: 'Backup JSON & Danger Zone',
    icon: Database,
  },
];

export function SettingsPage({
  settings,
  projects,
  totalTokensUsed,
  onSaveSettings,
  onImportBackup,
  onClearAICache,
  onResetDemoData,
}: SettingsPageProps) {
  const [draft, setDraft] = useState<WorkspaceSettings>(settings);

  useEffect(() => {
    setDraft(settings);
  }, [settings]);
  const [activeSection, setActiveSection] =
    useState<SettingsSectionId>('ai-engine');
  const [showApiKey, setShowApiKey] = useState(false);
  const [showApifyToken, setShowApifyToken] = useState(false);
  const [pingResult, setPingResult] = useState<{
    status: 'idle' | 'testing' | 'ok' | 'error' | 'local-fallback';
    latencyMs?: number;
    message?: string;
  }>({ status: 'idle' });
  const [importFeedback, setImportFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const isDirty = useMemo(
    () => JSON.stringify(draft) !== JSON.stringify(settings),
    [draft, settings]
  );

  const tokenUsagePct = Math.min(
    100,
    Math.round((totalTokensUsed / Math.max(1, draft.monthlyTokenCap)) * 100)
  );
  const isWarningQuota = tokenUsagePct >= draft.quotaWarningPct;
  const isOverQuota = totalTokensUsed >= draft.monthlyTokenCap;

  const totalVersionsCount = useMemo(
    () => projects.reduce((sum, p) => sum + p.versions.length, 0),
    [projects]
  );

  const estimatedStorageKb = useMemo(() => {
    try {
      const payload = JSON.stringify({ projects, settings: draft });
      return Math.max(1, Math.round(payload.length / 1024));
    } catch {
      return 42;
    }
  }, [projects, draft]);

  const estimatedSavedTokens = draft.cacheHits * 1150;

  const handleTestConnection = async () => {
    setPingResult({ status: 'testing' });

    if (
      draft.llmProvider !== 'ollama-qwen' &&
      (!draft.apiKey || !draft.apiKey.trim())
    ) {
      setPingResult({
        status: 'error',
        latencyMs: 0,
        message: 'API Key belum diisi untuk provider cloud yang dipilih.',
      });
      return;
    }

    try {
      const res = await apiFetch<TestLlmResponseDto>('/settings/test-llm', {
        method: 'POST',
        body: JSON.stringify({
          llmProvider: draft.llmProvider,
          apiKey: draft.apiKey,
          ollamaBaseUrl: draft.ollamaBaseUrl,
          temperature: draft.temperature,
          strictStructuredJson: draft.strictStructuredJson,
        }),
      });

      setPingResult({
        status: res.ok ? 'ok' : 'error',
        latencyMs: res.latencyMs,
        message: res.message,
      });
    } catch (err) {
      if (DATA_MODE === 'local') {
        setPingResult({
          status: 'local-fallback',
          message:
            'Mode lokal aktif (server @signal/api belum berjalan). Aktifkan @signal/api & NEXT_PUBLIC_DATA_MODE=api untuk uji koneksi nyata.',
        });
      } else {
        setPingResult({
          status: 'error',
          message:
            err instanceof Error
              ? err.message
              : 'Gagal menghubungi endpoint /api/v1/settings/test-llm.',
        });
      }
    }
  };

  const handleExportBackup = () => {
    const backupPayload = {
      exportedAt: new Date().toISOString(),
      app: 'Signal UXR Workspace v2.1',
      settings: draft,
      projects,
    };
    const blob = new Blob([JSON.stringify(backupPayload, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `signal-uxr-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportFileChange = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    try {
      const rawText = await file.text();
      const parsed = JSON.parse(rawText) as {
        projects?: unknown;
        settings?: unknown;
      };

      const isValidProjects =
        Array.isArray(parsed?.projects) &&
        parsed.projects.length > 0 &&
        parsed.projects.every(
          (p) =>
            p &&
            typeof p === 'object' &&
            typeof (p as Project).id === 'string' &&
            typeof (p as Project).name === 'string' &&
            Array.isArray((p as Project).versions)
        );

      const isValidSettings =
        parsed?.settings !== null &&
        typeof parsed?.settings === 'object' &&
        !Array.isArray(parsed?.settings);

      if (!isValidProjects || !isValidSettings) {
        setImportFeedback({
          type: 'error',
          message:
            'Format file JSON tidak valid: wajib memuat array "projects" (beserta versions) dan objek "settings".',
        });
        return;
      }

      const incomingProjects = parsed.projects as Project[];
      const mergedSettings: WorkspaceSettings = {
        ...DEFAULT_SETTINGS,
        ...(parsed.settings as Partial<WorkspaceSettings>),
      };

      const confirmed = window.confirm(
        `Pulihkan backup "${file.name}" (${incomingProjects.length} project)? Data dan pengaturan workspace aktif saat ini akan ditimpa.`
      );
      if (!confirmed) return;

      setDraft(mergedSettings);
      onImportBackup?.({
        projects: incomingProjects,
        settings: mergedSettings,
      });
      setImportFeedback({
        type: 'success',
        message: `Berhasil memulihkan ${incomingProjects.length} project & konfigurasi dari "${file.name}".`,
      });
    } catch {
      setImportFeedback({
        type: 'error',
        message: 'Gagal membaca file JSON. Pastikan file tidak rusak.',
      });
    }
  };

  const scrollContainerRef = useRef<HTMLDivElement>(null);

  const dirtySections = useMemo<Record<SettingsSectionId, boolean>>(() => {
    return {
      'ai-engine':
        draft.strictZeroAI !== settings.strictZeroAI ||
        draft.localClusteringModel !== settings.localClusteringModel ||
        draft.clusteringSimilarityThreshold !==
          settings.clusteringSimilarityThreshold ||
        draft.clusteringConcurrency !== settings.clusteringConcurrency ||
        draft.llmProvider !== settings.llmProvider ||
        draft.apiKey !== settings.apiKey ||
        draft.ollamaBaseUrl !== settings.ollamaBaseUrl ||
        draft.temperature !== settings.temperature ||
        draft.synthesisLanguage !== settings.synthesisLanguage ||
        draft.strictStructuredJson !== settings.strictStructuredJson,
      'quota-cache':
        draft.monthlyTokenCap !== settings.monthlyTokenCap ||
        draft.quotaWarningPct !== settings.quotaWarningPct ||
        draft.blockOnQuotaFull !== settings.blockOnQuotaFull ||
        draft.maxQuotesPerCall !== settings.maxQuotesPerCall ||
        draft.maxOutputTokens !== settings.maxOutputTokens ||
        draft.enableCache !== settings.enableCache ||
        draft.cacheTtl !== settings.cacheTtl,
      'scraping-worker':
        JSON.stringify(draft.enabledSources) !==
          JSON.stringify(settings.enabledSources) ||
        draft.scraperProvider !== settings.scraperProvider ||
        (draft.apifyApiToken || '') !== (settings.apifyApiToken || '') ||
        JSON.stringify(draft.sessionCookies || {}) !==
          JSON.stringify(settings.sessionCookies || {}) ||
        draft.maxItemsPerScrape !== settings.maxItemsPerScrape ||
        draft.requestDelayMs !== settings.requestDelayMs ||
        draft.maxRetries !== settings.maxRetries ||
        draft.proxyEndpoint !== settings.proxyEndpoint ||
        draft.rotateUserAgent !== settings.rotateUserAgent ||
        draft.schedulerTimezone !== settings.schedulerTimezone ||
        draft.schedulerDefaultTime !== settings.schedulerDefaultTime,
      'methodology-pdf':
        draft.separateJournalFromEmpathy !==
          settings.separateJournalFromEmpathy ||
        draft.autoHighlightKeywords !== settings.autoHighlightKeywords ||
        draft.humanTalkAccuracyTarget !== settings.humanTalkAccuracyTarget ||
        draft.pdfPaperSize !== settings.pdfPaperSize ||
        JSON.stringify(draft.pdfSections) !==
          JSON.stringify(settings.pdfSections),
      'workspace-data': false,
    };
  }, [draft, settings]);

  const dirtyTabCount = useMemo(
    () => Object.values(dirtySections).filter(Boolean).length,
    [dirtySections]
  );

  const handleSelectTab = (id: SettingsSectionId) => {
    setActiveSection(id);
    scrollContainerRef.current?.scrollTo({ top: 0, behavior: 'auto' });
  };

  return (
    <div
      ref={scrollContainerRef}
      className="h-full overflow-y-auto bg-[#F4EFE2]"
    >
      {/* Sticky Top Header + 5 Horizontal Tabs */}
      <div className="sticky top-0 z-20 bg-[#FBF8F0]/95 backdrop-blur border-b-[1.5px] border-[#121224]">
        <div className="max-w-4xl mx-auto px-6 pt-4 pb-3 space-y-0.5">
          <div className="flex items-center justify-between gap-4 flex-wrap">
            <h1 className="disp text-base sm:text-lg font-bold tracking-tight text-[#121224]">
              Pengaturan Workspace
            </h1>
            {isDirty ? (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-amber-50 border border-amber-300 text-amber-800 text-[11px] font-medium">
                <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                Belum disimpan
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#5B5A6E]">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                Tersimpan
              </span>
            )}
          </div>
          <p className="text-xs text-[#5B5A6E]">
            Konfigurasi AI routing, guardrail kuota token, worker scraping, metodologi UXR, dan backup workspace.
          </p>
        </div>

        {/* 5 Horizontal Tabs */}
        <div className="max-w-4xl mx-auto px-6 py-2 flex items-center gap-2 overflow-x-auto border-t-[1.5px] border-[#121224]/15">
          {SECTIONS.map((sec) => {
            const Icon = sec.icon;
            const active = activeSection === sec.id;
            const sectionDirty = dirtySections[sec.id];
            return (
              <button
                key={sec.id}
                type="button"
                onClick={() => handleSelectTab(sec.id)}
                className={`relative px-3.5 py-1.5 rounded-full text-[13px] transition-colors cursor-pointer inline-flex items-center gap-1.5 border-[1.5px] whitespace-nowrap ${
                  active
                    ? 'text-[#FBF8F0] font-semibold border-[#121224]'
                    : 'text-[#121224] font-medium border-transparent hover:border-[#121224]'
                }`}
              >
                {active && (
                  <motion.div
                    layoutId="active-settings-tab"
                    transition={{
                      type: 'spring',
                      stiffness: 380,
                      damping: 32,
                    }}
                    className="absolute inset-0 rounded-full bg-[#121224]"
                  />
                )}
                <Icon className="w-3.5 h-3.5 relative z-10 shrink-0" />
                <span className="relative z-10">{sec.label}</span>
                {sectionDirty && (
                  <span
                    className={`relative z-10 w-1.5 h-1.5 rounded-full shrink-0 ${
                      active ? 'bg-[#1A1AFF]' : 'bg-amber-500'
                    }`}
                    title="Ada perubahan belum disimpan di tab ini"
                  />
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* 1-Column Clean Content Area */}
      <div className="max-w-4xl mx-auto px-6 py-6 pb-24">
        <AnimatePresence mode="wait">
          <motion.div
            key={activeSection}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
          >
          {/* SECTION 1: AI Engine & Model Routing */}
          {activeSection === 'ai-engine' && (
          <section
            id="settings-section-ai-engine"
            className="bg-[#FBF8F0] rounded-[18px] border-[1.5px] border-[#121224] shadow-[5px_5px_0_#121224] p-6 space-y-5"
          >
            <div className="flex items-start justify-between gap-4 border-b border-[#121224] pb-4">
              <div>
                <h2 className="text-sm font-bold text-[#121224] flex items-center gap-2">
                  <Cpu className="w-4 h-4 text-[#5B5A6E]" />
                  <span>AI Engine &amp; Model Routing</span>
                </h2>
                <p className="text-xs text-[#5B5A6E] mt-0.5">
                  Atur pemisahan komputasi lokal (0 token) dan penyedia LLM on-demand.
                </p>
              </div>
              <span className="font-mono text-[10.5px] px-2 py-0.5 rounded-md bg-[#EAE5D6] border border-[#121224] text-[#5B5A6E]">
                HYBRID TIER
              </span>
            </div>

            {/* Strict 0% AI Mode */}
            <div
              className={`p-4 rounded-xl border transition-colors space-y-3 ${
                draft.strictZeroAI
                  ? 'bg-emerald-50/70 border-emerald-200'
                  : 'bg-[#F4EFE2] border-[#121224]'
              }`}
            >
              <div className="flex items-start justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <ShieldCheck
                      className={`w-4 h-4 ${
                        draft.strictZeroAI
                          ? 'text-emerald-600'
                          : 'text-[#5B5A6E]'
                      }`}
                    />
                    <span className="text-xs font-bold text-[#121224]">
                      Strict 0% AI Mode (Air-Gapped / Nol Token)
                    </span>
                  </div>
                  <p className="text-[11.5px] text-[#5B5A6E] leading-relaxed">
                    Mengunci seluruh panggilan LLM eksternal. Cocok untuk data riset sensitif atau audit privasi ketat.
                  </p>
                </div>

                <button
                  type="button"
                  role="switch"
                  aria-checked={draft.strictZeroAI}
                  onClick={() =>
                    setDraft((p) => ({ ...p, strictZeroAI: !p.strictZeroAI }))
                  }
                  className={`relative inline-flex h-6 w-11 shrink-0 rounded-full border-2 border-transparent transition-colors cursor-pointer ${
                    draft.strictZeroAI ? 'bg-emerald-600' : 'bg-zinc-300'
                  }`}
                >
                  <span
                    className={`inline-block h-5 w-5 rounded-full bg-[#FBF8F0] shadow transform transition-transform ${
                      draft.strictZeroAI ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1 text-[11px]">
                <div className="p-2.5 rounded-lg bg-[#FBF8F0] border border-[#121224]">
                  <p className="font-semibold text-emerald-700 mb-1">
                    Tetap 100% Aktif:
                  </p>
                  <p className="text-[#5B5A6E]">
                    Scraping multi-keyword, Scoring Threshold, Empathy Map, Clustering Lokal, Human Talk, &amp; MoSCoW.
                  </p>
                </div>
                <div className="p-2.5 rounded-lg bg-[#FBF8F0] border border-[#121224]">
                  <p className="font-semibold text-rose-700 mb-1">
                    Dikunci Saat Aktif:
                  </p>
                  <p className="text-[#5B5A6E]">
                    Ekstraksi Problem Brief &amp; Kandidat Poin MoSCoW via LLM Cloud/Ollama pada tab AI Synthesis.
                  </p>
                </div>
              </div>
            </div>

            {/* Tier 2 — Local Clustering Engine */}
            <div className="space-y-3 pt-1">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-[#121224]">
                  Tier 2 — Local Clustering Engine (0 Token)
                </span>
                <span className="text-[11px] font-mono text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-200">
                  100% Lokal
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-[#5B5A6E] mb-1">
                    Model Embedding Lokal
                  </label>
                  <select
                    value={draft.localClusteringModel}
                    onChange={(e) =>
                      setDraft((p) => ({
                        ...p,
                        localClusteringModel: e.target
                          .value as WorkspaceSettings['localClusteringModel'],
                      }))
                    }
                    className="w-full px-3 py-2 rounded-lg border border-[#121224] bg-[#FBF8F0] text-xs text-[#121224] focus:outline-none focus:border-[#121224]"
                  >
                    <option value="minilm-l12-v2">
                      paraphrase-multilingual-MiniLM-L12-v2 (ONNX INT8 · ~400MB)
                    </option>
                    <option value="tfidf-fast">
                      TF-IDF Fast Heuristic (Ringan · Instant)
                    </option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-[#5B5A6E] mb-1 flex items-center gap-1.5">
                    <span>Worker Concurrency</span>
                    <span className="font-mono text-[9.5px] px-1.5 py-0.2 rounded bg-[#EAE5D6] border border-[#121224] text-[#5B5A6E]">
                      Backend Worker
                    </span>
                  </label>
                  <select
                    value={draft.clusteringConcurrency}
                    onChange={(e) =>
                      setDraft((p) => ({
                        ...p,
                        clusteringConcurrency: Number(e.target.value) as 1 | 2,
                      }))
                    }
                    className="w-full px-3 py-2 rounded-lg border border-[#121224] bg-[#FBF8F0] text-xs text-[#121224] focus:outline-none focus:border-[#121224]"
                  >
                    <option value={1}>1 Job — Hemat RAM</option>
                    <option value={2}>2 Jobs — Lebih Cepat</option>
                  </select>
                </div>
              </div>

              <div className="p-3.5 rounded-lg bg-[#F4EFE2] border border-[#121224] space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-[#121224]">
                    Similarity Threshold
                  </span>
                  <span className="font-mono font-bold text-[#121224] tabular-nums">
                    {draft.clusteringSimilarityThreshold.toFixed(2)}
                  </span>
                </div>
                <input
                  type="range"
                  min={0.5}
                  max={0.95}
                  step={0.05}
                  value={draft.clusteringSimilarityThreshold}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      clusteringSimilarityThreshold: parseFloat(e.target.value),
                    }))
                  }
                  className="w-full accent-[#1A1AFF] cursor-pointer"
                />
                <p className="text-[11px] text-[#5B5A6E]">
                  Nilai lebih rendah (0.50) menghasilkan cluster topik lebih luas; nilai lebih tinggi (0.95) membentuk cluster lebih ketat dan spesifik.
                </p>
              </div>
            </div>

            {/* Tier 3 — Synthesis LLM Provider */}
            <div className="space-y-3.5 pt-2 border-t border-[#121224]">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-[#121224] flex items-center gap-1.5">
                  <Cpu className="w-3.5 h-3.5 text-[#5B5A6E]" />
                  <span>Tier 3 — Synthesis LLM Provider (On-Demand)</span>
                </span>
                <span className="font-mono text-[10px] px-2 py-0.5 rounded-md bg-[#EAE5D6] border border-[#121224] text-[#5B5A6E]">
                  API Config
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-[#5B5A6E] mb-1">
                    Provider &amp; Model
                  </label>
                  <select
                    value={draft.llmProvider}
                    onChange={(e) => {
                      setPingResult({ status: 'idle' });
                      setDraft((p) => ({
                        ...p,
                        llmProvider: e.target
                          .value as WorkspaceSettings['llmProvider'],
                      }));
                    }}
                    className="w-full px-3 py-2 rounded-lg border border-[#121224] bg-[#FBF8F0] text-xs text-[#121224] focus:outline-none focus:border-[#121224]"
                  >
                    <option value="gemini-flash-lite">
                      Cloud API — Gemini 2.5 Flash-Lite
                    </option>
                    <option value="gemini-flash">
                      Cloud API — Gemini 2.5 Flash
                    </option>
                    <option value="gpt-4o-mini">
                      Cloud API — GPT-4o-mini
                    </option>
                    <option value="ollama-qwen">
                      Self-Hosted — Ollama Qwen 2.5 7B
                    </option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-[#5B5A6E] mb-1">
                    {draft.llmProvider === 'ollama-qwen'
                      ? 'Ollama Base URL'
                      : 'API Key'}
                  </label>
                  <div className="flex gap-2">
                    <div className="relative flex-1">
                      <input
                        type={
                          draft.llmProvider === 'ollama-qwen' || showApiKey
                            ? 'text'
                            : 'password'
                        }
                        value={
                          draft.llmProvider === 'ollama-qwen'
                            ? draft.ollamaBaseUrl
                            : draft.apiKey
                        }
                        onChange={(e) =>
                          setDraft((p) =>
                            draft.llmProvider === 'ollama-qwen'
                              ? { ...p, ollamaBaseUrl: e.target.value }
                              : { ...p, apiKey: e.target.value }
                          )
                        }
                        placeholder={
                          draft.llmProvider === 'ollama-qwen'
                            ? 'http://localhost:11434'
                            : 'Masukkan API key...'
                        }
                        className="w-full px-3 py-2 pr-8 rounded-lg border border-[#121224] bg-[#FBF8F0] text-xs font-mono text-[#121224] focus:outline-none focus:border-[#121224]"
                      />
                      {draft.llmProvider !== 'ollama-qwen' && (
                        <button
                          type="button"
                          onClick={() => setShowApiKey((v) => !v)}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#5B5A6E] hover:text-[#121224] cursor-pointer"
                          aria-label="Toggle API key visibility"
                        >
                          {showApiKey ? (
                            <EyeOff className="w-3.5 h-3.5" />
                          ) : (
                            <Eye className="w-3.5 h-3.5" />
                          )}
                        </button>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={handleTestConnection}
                      disabled={pingResult.status === 'testing'}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#FBF8F0] hover:bg-[#F4EFE2] border border-[#121224] text-xs font-semibold text-[#121224] shrink-0 cursor-pointer disabled:opacity-60"
                    >
                      <Wifi className="w-3.5 h-3.5" />
                      <span>
                        {pingResult.status === 'testing'
                          ? 'Menguji...'
                          : 'Test Koneksi'}
                      </span>
                    </button>
                  </div>
                </div>
              </div>

              {pingResult.status === 'ok' && (
                <div className="flex items-center justify-between px-3 py-2 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800">
                  <span className="inline-flex items-center gap-1.5 font-medium">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                    Terhubung · {pingResult.message}
                  </span>
                  {pingResult.latencyMs !== undefined && (
                    <span className="font-mono font-bold">
                      {pingResult.latencyMs} ms
                    </span>
                  )}
                </div>
              )}

              {pingResult.status === 'error' && (
                <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-800">
                  <span className="inline-flex items-center gap-1.5 font-medium">
                    <AlertTriangle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                    <span>Gagal · {pingResult.message}</span>
                  </span>
                  {Boolean(pingResult.latencyMs) && (
                    <span className="font-mono font-bold shrink-0">
                      {pingResult.latencyMs} ms
                    </span>
                  )}
                </div>
              )}

              {pingResult.status === 'local-fallback' && (
                <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-800">
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                  <span>{pingResult.message}</span>
                </div>
              )}

              {/* Parameter Model Lanjutan */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div className="p-3 rounded-lg bg-[#F4EFE2] border border-[#121224] space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-[#121224]">
                      Temperature
                    </span>
                    <span className="font-mono font-bold tabular-nums">
                      {draft.temperature.toFixed(1)}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.1}
                    value={draft.temperature}
                    onChange={(e) =>
                      setDraft((p) => ({
                        ...p,
                        temperature: parseFloat(e.target.value),
                      }))
                    }
                    className="w-full accent-[#1A1AFF] cursor-pointer"
                  />
                  <p className="text-[10.5px] text-[#5B5A6E]">
                    Default 0.2 direkomendasikan untuk konsistensi ekstraksi riset.
                  </p>
                </div>

                <div className="space-y-2.5">
                  <div>
                    <label className="block text-[11px] font-semibold text-[#5B5A6E] mb-1">
                      Bahasa Output Sintesis
                    </label>
                    <select
                      value={draft.synthesisLanguage}
                      onChange={(e) =>
                        setDraft((p) => ({
                          ...p,
                          synthesisLanguage: e.target.value as 'id' | 'en',
                        }))
                      }
                      className="w-full px-3 py-2 rounded-lg border border-[#121224] bg-[#FBF8F0] text-xs text-[#121224] focus:outline-none focus:border-[#121224]"
                    >
                      <option value="id">Bahasa Indonesia</option>
                      <option value="en">English</option>
                    </select>
                  </div>

                  <label className="flex items-center justify-between gap-2 p-2.5 rounded-lg border border-[#121224] bg-[#F4EFE2] cursor-pointer">
                    <span className="text-xs font-medium text-[#121224]">
                      Strict Structured JSON Output (wajib bukti FND-xxx)
                    </span>
                    <input
                      type="checkbox"
                      checked={draft.strictStructuredJson}
                      onChange={(e) =>
                        setDraft((p) => ({
                          ...p,
                          strictStructuredJson: e.target.checked,
                        }))
                      }
                      className="accent-[#1A1AFF] w-4 h-4"
                    />
                  </label>
                </div>
              </div>
            </div>
          </section>
          )}

          {/* SECTION 2: Kuota Token, Cost Guardrails & Cache */}
          {activeSection === 'quota-cache' && (
          <section
            id="settings-section-quota-cache"
            className="bg-[#FBF8F0] rounded-[18px] border-[1.5px] border-[#121224] shadow-[5px_5px_0_#121224] p-6 space-y-5"
          >
            <div className="border-b border-[#121224] pb-4">
              <h2 className="text-sm font-bold text-[#121224] flex items-center gap-2">
                <Gauge className="w-4 h-4 text-[#5B5A6E]" />
                <span>Kuota Token, Cost Guardrails &amp; Cache</span>
              </h2>
              <p className="text-xs text-[#5B5A6E] mt-0.5">
                Kontrol batas pemakaian token bulanan, guardrail ekstraksi AI, dan deduplikasi cache.
              </p>
            </div>

            {/* Progress Bar Pemakaian Token Aktual */}
            <div className="p-4 rounded-xl bg-[#F4EFE2] border border-[#121224] space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-[#121224]">
                  Pemakaian Token Aktual (Seluruh Project &amp; Versi)
                </span>
                <span className="font-mono font-bold tabular-nums text-[#121224]">
                  {totalTokensUsed.toLocaleString('id-ID')} /{' '}
                  {draft.monthlyTokenCap.toLocaleString('id-ID')} token (
                  {tokenUsagePct}%)
                </span>
              </div>
              <div className="w-full h-2.5 rounded-full bg-zinc-200 overflow-hidden">
                <div
                  className={`h-full transition-all ${
                    isOverQuota
                      ? 'bg-rose-600'
                      : isWarningQuota
                      ? 'bg-amber-500'
                      : 'bg-[#1A1AFF]'
                  }`}
                  style={{ width: `${tokenUsagePct}%` }}
                />
              </div>
              {isOverQuota ? (
                <p className="text-[11px] font-medium text-rose-700">
                  Kuota bulanan telah mencapai 100%.{' '}
                  {draft.blockOnQuotaFull
                    ? 'Ekstraksi AI otomatis diblokir.'
                    : 'Pemblokiran otomatis nonaktif.'}
                </p>
              ) : isWarningQuota ? (
                <p className="text-[11px] font-medium text-amber-700">
                  Pemakaian melewati ambang peringatan {draft.quotaWarningPct}%.
                </p>
              ) : (
                <p className="text-[11px] text-[#5B5A6E]">
                  Pemakaian token berada dalam batas aman.
                </p>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-[#5B5A6E] mb-1">
                  Hard Cap Token Bulanan
                </label>
                <input
                  type="number"
                  min={1000}
                  step={1000}
                  value={draft.monthlyTokenCap}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      monthlyTokenCap: Math.max(
                        1000,
                        Number(e.target.value) || 1000
                      ),
                    }))
                  }
                  className="w-full px-3 py-2 rounded-lg border border-[#121224] bg-[#FBF8F0] text-xs font-mono text-[#121224] focus:outline-none focus:border-[#121224]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-[#5B5A6E] mb-1">
                  Peringatan Kuota (%)
                </label>
                <input
                  type="number"
                  min={10}
                  max={100}
                  value={draft.quotaWarningPct}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      quotaWarningPct: Math.min(
                        100,
                        Math.max(10, Number(e.target.value) || 80)
                      ),
                    }))
                  }
                  className="w-full px-3 py-2 rounded-lg border border-[#121224] bg-[#FBF8F0] text-xs font-mono text-[#121224] focus:outline-none focus:border-[#121224]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-[#5B5A6E] mb-1">
                  Batas Maksimal Kutipan per Pemanggilan AI
                </label>
                <input
                  type="number"
                  min={5}
                  max={100}
                  value={draft.maxQuotesPerCall}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      maxQuotesPerCall: Math.max(5, Number(e.target.value) || 20),
                    }))
                  }
                  className="w-full px-3 py-2 rounded-lg border border-[#121224] bg-[#FBF8F0] text-xs font-mono text-[#121224] focus:outline-none focus:border-[#121224]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-[#5B5A6E] mb-1">
                  Max Output Tokens
                </label>
                <input
                  type="number"
                  min={256}
                  max={8192}
                  step={256}
                  value={draft.maxOutputTokens}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      maxOutputTokens: Math.max(
                        256,
                        Number(e.target.value) || 2048
                      ),
                    }))
                  }
                  className="w-full px-3 py-2 rounded-lg border border-[#121224] bg-[#FBF8F0] text-xs font-mono text-[#121224] focus:outline-none focus:border-[#121224]"
                />
              </div>
            </div>

            <label className="flex items-center justify-between gap-3 p-3.5 rounded-lg border border-[#121224] bg-[#F4EFE2] cursor-pointer">
              <div>
                <p className="text-xs font-semibold text-[#121224]">
                  Blokir Otomatis saat Kuota Mencapai 100%
                </p>
                <p className="text-[11px] text-[#5B5A6E]">
                  Menonaktifkan tombol ekstraksi AI di tab AI Synthesis ketika pemakaian menyentuh Hard Cap.
                </p>
              </div>
              <input
                type="checkbox"
                checked={draft.blockOnQuotaFull}
                onChange={(e) =>
                  setDraft((p) => ({
                    ...p,
                    blockOnQuotaFull: e.target.checked,
                  }))
                }
                className="accent-[#1A1AFF] w-4 h-4 shrink-0"
              />
            </label>

            {/* Deduplikasi & Cache Permanen */}
            <div className="pt-2 border-t border-[#121224] space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-bold text-[#121224]">
                    Deduplikasi &amp; Cache Permanen (ai_insights)
                  </p>
                  <p className="text-[11px] text-[#5B5A6E]">
                    Menyimpan hasil sintesis agar klaster identik tidak memakan token ulang.
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={draft.enableCache}
                  onClick={() =>
                    setDraft((p) => ({ ...p, enableCache: !p.enableCache }))
                  }
                  className={`relative inline-flex h-6 w-11 shrink-0 rounded-full border-2 border-transparent transition-colors cursor-pointer ${
                    draft.enableCache ? 'bg-[#1A1AFF]' : 'bg-zinc-300'
                  }`}
                >
                  <span
                    className={`inline-block h-5 w-5 rounded-full bg-[#FBF8F0] shadow transform transition-transform ${
                      draft.enableCache ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-center">
                <div>
                  <label className="block text-[11px] font-semibold text-[#5B5A6E] mb-1">
                    Retensi Cache / TTL
                  </label>
                  <select
                    value={draft.cacheTtl}
                    onChange={(e) =>
                      setDraft((p) => ({
                        ...p,
                        cacheTtl: e.target
                          .value as WorkspaceSettings['cacheTtl'],
                      }))
                    }
                    className="w-full px-3 py-2 rounded-lg border border-[#121224] bg-[#FBF8F0] text-xs text-[#121224] focus:outline-none focus:border-[#121224]"
                  >
                    <option value="permanent">Permanen</option>
                    <option value="30d">30 Hari</option>
                    <option value="7d">7 Hari</option>
                  </select>
                </div>

                <div className="p-3 rounded-lg bg-[#F4EFE2] border border-[#121224]">
                  <p className="text-[10.5px] text-[#5B5A6E]">Cache Hit</p>
                  <p className="text-sm font-bold font-mono text-[#121224] tabular-nums">
                    {draft.cacheHits}x · ~
                    {estimatedSavedTokens.toLocaleString('id-ID')} token hemat
                  </p>
                </div>

                <div className="flex sm:justify-end">
                  <button
                    type="button"
                    onClick={() => {
                      setDraft((p) => ({ ...p, cacheHits: 0 }));
                      onClearAICache();
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#FBF8F0] hover:bg-[#F4EFE2] border border-[#121224] text-xs font-semibold text-[#121224] cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5 text-rose-600" />
                    <span>Bersihkan AI Cache</span>
                  </button>
                </div>
              </div>
            </div>
          </section>
          )}

          {/* SECTION 3: Scraping, Sumber Intake & Anti-Blokir */}
          {activeSection === 'scraping-worker' && (
          <section
            id="settings-section-scraping-worker"
            className="bg-[#FBF8F0] rounded-[18px] border-[1.5px] border-[#121224] shadow-[5px_5px_0_#121224] p-6 space-y-5"
          >
            <div className="border-b border-[#121224] pb-4 flex items-start justify-between gap-3">
              <div>
                <h2 className="text-sm font-bold text-[#121224] flex items-center gap-2">
                  <Globe className="w-4 h-4 text-[#5B5A6E]" />
                  <span>Scraping, Sumber Intake &amp; Anti-Blokir</span>
                </h2>
                <p className="text-xs text-[#5B5A6E] mt-0.5">
                  Aktivasi kanal default, rate limiting worker, proxy endpoint, dan preferensi scheduler.
                </p>
              </div>
              <span className="font-mono text-[10px] px-2 py-0.5 rounded-md bg-[#EAE5D6] border border-[#121224] text-[#5B5A6E] shrink-0">
                Backend Worker
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {(
                [
                  {
                    key: 'twitter',
                    label: 'X / Twitter',
                    route:
                      draft.scraperProvider === 'apify'
                        ? 'Apify Cloud Actor'
                        : 'Direct / Session Cookie',
                  },
                  {
                    key: 'instagram',
                    label: 'Instagram',
                    route:
                      draft.scraperProvider === 'apify'
                        ? 'Apify Cloud Actor'
                        : 'Direct / Session Cookie',
                  },
                  {
                    key: 'tiktok',
                    label: 'TikTok',
                    route:
                      draft.scraperProvider === 'apify'
                        ? 'Apify Cloud Actor'
                        : 'Direct / Session Cookie',
                  },
                  {
                    key: 'threads',
                    label: 'Threads',
                    route:
                      draft.scraperProvider === 'apify'
                        ? 'Apify Cloud Actor'
                        : 'Direct / Session Cookie',
                  },
                  {
                    key: 'playStore',
                    label: 'Google Play Store',
                    route: 'google-play-scraper (Gratis)',
                  },
                  {
                    key: 'openAlex',
                    label: 'Jurnal OpenAlex',
                    route: 'REST API Resmi',
                  },
                ] as const
              ).map((src) => {
                const enabled = draft.enabledSources[src.key] !== false;
                return (
                  <div
                    key={src.key}
                    className="flex items-center justify-between gap-3 p-3.5 rounded-xl border border-[#121224] bg-[#F4EFE2]"
                  >
                    <div>
                      <p className="text-xs font-bold text-[#121224]">
                        {src.label}
                      </p>
                      <span className="inline-block mt-1 font-mono text-[10px] px-1.5 py-0.5 rounded-md bg-[#FBF8F0] border border-[#121224] text-[#5B5A6E]">
                        {src.route}
                      </span>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={enabled}
                      onClick={() =>
                        setDraft((p) => ({
                          ...p,
                          enabledSources: {
                            ...p.enabledSources,
                            [src.key]: !enabled,
                          },
                        }))
                      }
                      className={`relative inline-flex h-6 w-11 shrink-0 rounded-full border-2 border-transparent transition-colors cursor-pointer ${
                        enabled ? 'bg-[#1A1AFF]' : 'bg-zinc-300'
                      }`}
                    >
                      <span
                        className={`inline-block h-5 w-5 rounded-full bg-[#FBF8F0] shadow transform transition-transform ${
                          enabled ? 'translate-x-5' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>
                );
              })}
            </div>

            {/* Konektor Intake Media Sosial */}
            <div className="p-4 rounded-xl border border-[#121224] bg-[#F4EFE2] space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-xs font-bold text-[#121224]">
                    Konektor Intake Media Sosial (X, Instagram, TikTok, Threads)
                  </h3>
                  <p className="text-[11px] text-[#5B5A6E] mt-0.5">
                    Pilih metode pengambilan data media sosial saat worker berjalan di server.
                  </p>
                </div>
                <span className="font-mono text-[10px] px-2 py-0.5 rounded-md bg-[#FBF8F0] border border-[#121224] text-[#121224]">
                  {draft.scraperProvider === 'apify'
                    ? 'Mode: Apify API'
                    : 'Mode: Built-in / Cookie'}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() =>
                    setDraft((p) => ({ ...p, scraperProvider: 'builtin' }))
                  }
                  className={`p-3 rounded-xl text-left transition-colors cursor-pointer ${
                    (draft.scraperProvider || 'builtin') === 'builtin'
                      ? 'bg-[#FBF8F0] border-[1.5px] border-[#121224] shadow-[2px_2px_0_#121224]'
                      : 'bg-[#FBF8F0]/60 border border-[#B9B6CC] hover:border-[#121224]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[#121224]">
                      Direct / Session Cookie (Gratis)
                    </span>
                    <span
                      className={`w-3.5 h-3.5 rounded-full border ${
                        (draft.scraperProvider || 'builtin') === 'builtin'
                          ? 'border-4 border-[#1A1AFF]'
                          : 'border-[#5B5A6E]'
                      }`}
                    />
                  </div>
                  <p className="text-[11px] text-[#5B5A6E] mt-1">
                    Request HTTP langsung dengan rotasi User-Agent &amp; cookie sesi opsional untuk menembus login wall.
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    setDraft((p) => ({ ...p, scraperProvider: 'apify' }))
                  }
                  className={`p-3 rounded-xl text-left transition-colors cursor-pointer ${
                    draft.scraperProvider === 'apify'
                      ? 'bg-[#FBF8F0] border-[1.5px] border-[#121224] shadow-[2px_2px_0_#121224]'
                      : 'bg-[#FBF8F0]/60 border border-[#B9B6CC] hover:border-[#121224]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[#121224]">
                      Apify Cloud Scraper
                    </span>
                    <span
                      className={`w-3.5 h-3.5 rounded-full border ${
                        draft.scraperProvider === 'apify'
                          ? 'border-4 border-[#1A1AFF]'
                          : 'border-[#5B5A6E]'
                      }`}
                    />
                  </div>
                  <p className="text-[11px] text-[#5B5A6E] mt-1">
                    Menjalankan Actor resmi Apify untuk X, Instagram, TikTok, dan Threads tanpa kelola cookie manual.
                  </p>
                </button>
              </div>

              {draft.scraperProvider === 'apify' ? (
                <div>
                  <label className="block text-[11px] font-semibold text-[#121224] mb-1">
                    Apify API Token
                  </label>
                  <div className="relative">
                    <input
                      type={showApifyToken ? 'text' : 'password'}
                      value={draft.apifyApiToken || ''}
                      onChange={(e) =>
                        setDraft((p) => ({
                          ...p,
                          apifyApiToken: e.target.value,
                        }))
                      }
                      placeholder="apify_api_..."
                      className="w-full px-3 py-2 pr-9 rounded-lg border border-[#121224] bg-[#FBF8F0] text-xs font-mono text-[#121224] focus:outline-none focus:border-[#1A1AFF]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowApifyToken((v) => !v)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#5B5A6E] hover:text-[#121224] cursor-pointer"
                      aria-label="Toggle Apify token visibility"
                    >
                      {showApifyToken ? (
                        <EyeOff className="w-3.5 h-3.5" />
                      ) : (
                        <Eye className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {(
                    [
                      {
                        key: 'twitter',
                        label: 'Session Cookie — X / Twitter (auth_token)',
                        placeholder: 'auth_token=...; ct0=...',
                      },
                      {
                        key: 'instagram',
                        label: 'Session Cookie — Instagram (sessionid)',
                        placeholder: 'sessionid=...',
                      },
                      {
                        key: 'tiktok',
                        label: 'Session Cookie — TikTok (sessionid)',
                        placeholder: 'sessionid=...',
                      },
                      {
                        key: 'threads',
                        label: 'Session Cookie — Threads (sessionid)',
                        placeholder: 'sessionid=...',
                      },
                    ] as const
                  ).map((ck) => (
                    <div key={ck.key}>
                      <label className="block text-[11px] font-semibold text-[#5B5A6E] mb-1">
                        {ck.label}
                      </label>
                      <input
                        type="password"
                        value={draft.sessionCookies?.[ck.key] || ''}
                        onChange={(e) =>
                          setDraft((p) => ({
                            ...p,
                            sessionCookies: {
                              ...(p.sessionCookies || {}),
                              [ck.key]: e.target.value,
                            },
                          }))
                        }
                        placeholder={ck.placeholder}
                        className="w-full px-3 py-1.5 rounded-lg border border-[#121224] bg-[#FBF8F0] text-xs font-mono text-[#121224] focus:outline-none focus:border-[#1A1AFF]"
                      />
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-[#5B5A6E] mb-1">
                  Batas Data per Scrape
                </label>
                <input
                  type="number"
                  min={10}
                  max={500}
                  value={draft.maxItemsPerScrape}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      maxItemsPerScrape: Math.max(
                        10,
                        Number(e.target.value) || 50
                      ),
                    }))
                  }
                  className="w-full px-3 py-2 rounded-lg border border-[#121224] bg-[#FBF8F0] text-xs font-mono text-[#121224] focus:outline-none focus:border-[#121224]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-[#5B5A6E] mb-1">
                  Jeda Request / Delay (ms)
                </label>
                <input
                  type="number"
                  min={200}
                  step={100}
                  value={draft.requestDelayMs}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      requestDelayMs: Math.max(
                        200,
                        Number(e.target.value) || 1500
                      ),
                    }))
                  }
                  className="w-full px-3 py-2 rounded-lg border border-[#121224] bg-[#FBF8F0] text-xs font-mono text-[#121224] focus:outline-none focus:border-[#121224]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-[#5B5A6E] mb-1">
                  Maksimal Retry (Backoff)
                </label>
                <input
                  type="number"
                  min={0}
                  max={10}
                  value={draft.maxRetries}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      maxRetries: Math.min(
                        10,
                        Math.max(0, Number(e.target.value) || 0)
                      ),
                    }))
                  }
                  className="w-full px-3 py-2 rounded-lg border border-[#121224] bg-[#FBF8F0] text-xs font-mono text-[#121224] focus:outline-none focus:border-[#121224]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
              <div>
                <label className="block text-[11px] font-semibold text-[#5B5A6E] mb-1">
                  Proxy Endpoint URL (Opsional)
                </label>
                <input
                  type="text"
                  value={draft.proxyEndpoint}
                  onChange={(e) =>
                    setDraft((p) => ({ ...p, proxyEndpoint: e.target.value }))
                  }
                  placeholder="http://user:pass@proxy.internal:8080"
                  className="w-full px-3 py-2 rounded-lg border border-[#121224] bg-[#FBF8F0] text-xs font-mono text-[#121224] focus:outline-none focus:border-[#121224]"
                />
              </div>

              <label className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-[#121224] bg-[#F4EFE2] cursor-pointer">
                <span className="text-xs font-medium text-[#121224]">
                  Rotasi User-Agent Otomatis
                </span>
                <input
                  type="checkbox"
                  checked={draft.rotateUserAgent}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      rotateUserAgent: e.target.checked,
                    }))
                  }
                  className="accent-[#1A1AFF] w-4 h-4"
                />
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-[#121224]">
              <div>
                <label className="block text-[11px] font-semibold text-[#5B5A6E] mb-1">
                  Zona Waktu Scheduler Default
                </label>
                <select
                  value={draft.schedulerTimezone}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      schedulerTimezone: e.target.value,
                    }))
                  }
                  className="w-full px-3 py-2 rounded-lg border border-[#121224] bg-[#FBF8F0] text-xs text-[#121224] focus:outline-none focus:border-[#121224]"
                >
                  <option value="Asia/Jakarta">Asia/Jakarta — WIB</option>
                  <option value="Asia/Makassar">Asia/Makassar — WITA</option>
                  <option value="Asia/Jayapura">Asia/Jayapura — WIT</option>
                  <option value="UTC">UTC</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[#5B5A6E] mb-1">
                  Jam Eksekusi Default
                </label>
                <input
                  type="time"
                  value={draft.schedulerDefaultTime}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      schedulerDefaultTime: e.target.value,
                    }))
                  }
                  className="w-full px-3 py-2 rounded-lg border border-[#121224] bg-[#FBF8F0] text-xs font-mono text-[#121224] focus:outline-none focus:border-[#121224]"
                />
              </div>
            </div>
          </section>
          )}

          {/* SECTION 4: Metodologi UXR & Preferensi Export PDF */}
          {activeSection === 'methodology-pdf' && (
          <section
            id="settings-section-methodology-pdf"
            className="bg-[#FBF8F0] rounded-[18px] border-[1.5px] border-[#121224] shadow-[5px_5px_0_#121224] p-6 space-y-5"
          >
            <div className="border-b border-[#121224] pb-4">
              <h2 className="text-sm font-bold text-[#121224] flex items-center gap-2">
                <FileText className="w-4 h-4 text-[#5B5A6E]" />
                <span>Metodologi UXR &amp; Preferensi Export PDF</span>
              </h2>
              <p className="text-xs text-[#5B5A6E] mt-0.5">
                Aturan integritas data riset serta bagian laporan yang disertakan pada Clean Print PDF.
              </p>
            </div>

            <div className="space-y-3">
              <label className="flex items-center justify-between gap-3 p-3.5 rounded-lg border border-[#121224] bg-[#F4EFE2] cursor-pointer">
                <div>
                  <p className="text-xs font-semibold text-[#121224]">
                    Pisahkan Jurnal (OpenAlex) dari 4 Kuadran Empathy Map
                  </p>
                  <p className="text-[11px] text-[#5B5A6E]">
                    Menjaga 4 kuadran Empathy Map tetap murni dari suara pengguna langsung.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={draft.separateJournalFromEmpathy}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      separateJournalFromEmpathy: e.target.checked,
                    }))
                  }
                  className="accent-[#1A1AFF] w-4 h-4 shrink-0"
                />
              </label>

              <label className="flex items-center justify-between gap-3 p-3.5 rounded-lg border border-[#121224] bg-[#F4EFE2] cursor-pointer">
                <div>
                  <p className="text-xs font-semibold text-[#121224]">
                    Auto-Highlight Kata Kunci Parameter di Kartu Temuan
                  </p>
                  <p className="text-[11px] text-[#5B5A6E]">
                    Menandai kata kunci aktif pada kutipan di tab Hasil Temuan &amp; Mode Triage Cepat.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={draft.autoHighlightKeywords}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      autoHighlightKeywords: e.target.checked,
                    }))
                  }
                  className="accent-[#1A1AFF] w-4 h-4 shrink-0"
                />
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div>
                  <label className="block text-[11px] font-semibold text-[#5B5A6E] mb-1">
                    Target Minimum Akurasi AI di Human Talk (%)
                  </label>
                  <input
                    type="number"
                    min={50}
                    max={100}
                    value={draft.humanTalkAccuracyTarget}
                    onChange={(e) =>
                      setDraft((p) => ({
                        ...p,
                        humanTalkAccuracyTarget: Math.min(
                          100,
                          Math.max(50, Number(e.target.value) || 80)
                        ),
                      }))
                    }
                    className="w-full px-3 py-2 rounded-lg border border-[#121224] bg-[#FBF8F0] text-xs font-mono text-[#121224] focus:outline-none focus:border-[#121224]"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-[#5B5A6E] mb-1">
                    Ukuran Kertas Clean Print PDF
                  </label>
                  <select
                    value={draft.pdfPaperSize}
                    onChange={(e) =>
                      setDraft((p) => ({
                        ...p,
                        pdfPaperSize: e.target.value as 'A4' | 'Letter',
                      }))
                    }
                    className="w-full px-3 py-2 rounded-lg border border-[#121224] bg-[#FBF8F0] text-xs text-[#121224] focus:outline-none focus:border-[#121224]"
                  >
                    <option value="A4">A4 (210 × 297 mm)</option>
                    <option value="Letter">Letter (8.5 × 11 in)</option>
                  </select>
                </div>
              </div>
            </div>

            <div className="pt-2 border-t border-[#121224] space-y-2.5">
              <p className="text-xs font-bold text-[#121224]">
                Komponen yang Disertakan pada Clean Print PDF (Tab Resume)
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {(
                  [
                    { key: 'keywords', label: 'Sertakan Daftar Keyword' },
                    {
                      key: 'empathySummary',
                      label: 'Sertakan Ringkasan Empathy Map',
                    },
                    {
                      key: 'humanTalkAccuracy',
                      label: 'Sertakan Skor Akurasi Human Talk',
                    },
                    { key: 'researchNotes', label: 'Sertakan Catatan Riset' },
                    {
                      key: 'evidenceQuotes',
                      label: 'Sertakan Lampiran Bukti Kutipan (FND-xxx)',
                    },
                  ] as const
                ).map((item) => (
                  <label
                    key={item.key}
                    className="flex items-center gap-2.5 p-2.5 rounded-lg border border-[#121224] bg-[#FBF8F0] cursor-pointer text-xs text-[#121224]"
                  >
                    <input
                      type="checkbox"
                      checked={draft.pdfSections[item.key]}
                      onChange={(e) =>
                        setDraft((p) => ({
                          ...p,
                          pdfSections: {
                            ...p.pdfSections,
                            [item.key]: e.target.checked,
                          },
                        }))
                      }
                      className="accent-[#1A1AFF] w-4 h-4 shrink-0"
                    />
                    <span>{item.label}</span>
                  </label>
                ))}
              </div>
            </div>
          </section>
          )}

          {/* SECTION 5: Data Workspace & Pemeliharaan (Danger Zone) */}
          {activeSection === 'workspace-data' && (
          <section
            id="settings-section-workspace-data"
            className="bg-[#FBF8F0] rounded-[18px] border-[1.5px] border-[#121224] shadow-[5px_5px_0_#121224] p-6 space-y-5"
          >
            <div className="border-b border-[#121224] pb-4">
              <h2 className="text-sm font-bold text-[#121224] flex items-center gap-2">
                <Database className="w-4 h-4 text-[#5B5A6E]" />
                <span>Data Workspace &amp; Pemeliharaan</span>
              </h2>
              <p className="text-xs text-[#5B5A6E] mt-0.5">
                Portabilitas data lokal dan tindakan pemulihan workspace.
              </p>
            </div>

            <div className="p-4 rounded-xl bg-[#F4EFE2] border border-[#121224] space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="space-y-1">
                  <p className="text-xs font-bold text-[#121224]">
                    Backup &amp; Portabilitas Lokal
                  </p>
                  <p className="text-[11px] text-[#5B5A6E] font-mono">
                    {projects.length} Project · {totalVersionsCount} Versi · ~
                    {estimatedStorageKb} KB localStorage
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="application/json,.json"
                    hidden
                    onChange={handleImportFileChange}
                  />
                  <button
                    type="button"
                    onClick={handleExportBackup}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#1A1AFF] hover:bg-[#0F0FD6] text-white text-xs font-semibold cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Export Backup Workspace (.json)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#FBF8F0] hover:bg-[#EAE5D6] border border-[#121224] text-[#121224] text-xs font-semibold cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>Import Restore JSON</span>
                  </button>
                </div>
              </div>

              {importFeedback && (
                <div
                  className={`flex items-center gap-2 px-3 py-2 rounded-lg border text-xs ${
                    importFeedback.type === 'success'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                      : 'bg-rose-50 border-rose-200 text-rose-800'
                  }`}
                >
                  {importFeedback.type === 'success' ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  ) : (
                    <AlertTriangle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                  )}
                  <span>{importFeedback.message}</span>
                </div>
              )}
            </div>

            {/* Danger Zone */}
            <div className="p-4 rounded-xl border border-rose-200 bg-rose-50/50 space-y-3">
              <div className="flex items-center gap-2 text-rose-700">
                <ShieldAlert className="w-4 h-4 shrink-0" />
                <span className="text-xs font-bold">Danger Zone</span>
              </div>
              <p className="text-[11px] text-rose-800/80">
                Tindakan di bawah ini bersifat destruktif dan langsung menimpa konfigurasi atau data lokal saat ini.
              </p>
              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    if (
                      window.confirm(
                        'Reset seluruh pengaturan workspace ke nilai default?'
                      )
                    ) {
                      setDraft(DEFAULT_SETTINGS);
                      onSaveSettings(DEFAULT_SETTINGS);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#FBF8F0] hover:bg-rose-50 border border-rose-300 text-xs font-semibold text-rose-700 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reset Pengaturan ke Default</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (
                      window.confirm(
                        'Reset seluruh data project, versi, dan pengaturan ke kondisi demo awal? Semua perubahan lokal akan hilang.'
                      )
                    ) {
                      onResetDemoData();
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold cursor-pointer"
                >
                  <AlertTriangle className="w-3.5 h-3.5" />
                  <span>Reset Seluruh Data Demo</span>
                </button>
              </div>
            </div>
          </section>
          )}
          </motion.div>
        </AnimatePresence>
      </div>

      {/* Floating Bottom Save Bar (Only when unsaved changes exist) */}
      <AnimatePresence>
        {isDirty && (
          <div className="sticky bottom-5 z-40 px-6 pb-5 pointer-events-none">
            <motion.div
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 12 }}
              transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
              className="pointer-events-auto max-w-2xl mx-auto bg-[#121224] text-[#FBF8F0] rounded-2xl px-4 py-3 shadow-[5px_5px_0_#1A1AFF] border-[1.5px] border-[#121224] flex flex-wrap items-center justify-between gap-3"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-2 h-2 rounded-full bg-amber-400 shrink-0" />
                <span className="text-xs font-medium truncate">
                  Ada perubahan yang belum disimpan
                  {dirtyTabCount > 0 && (
                    <span className="text-[#B9B6CC] ml-1.5 font-mono text-[11px]">
                      ({dirtyTabCount} tab)
                    </span>
                  )}
                </span>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setDraft(settings);
                    setPingResult({ status: 'idle' });
                  }}
                  className="px-3 py-1.5 rounded-xl bg-transparent hover:bg-white/10 border border-white/20 text-xs font-semibold text-[#FBF8F0] transition-colors cursor-pointer"
                >
                  Batalkan
                </button>
                <button
                  type="button"
                  onClick={() => onSaveSettings(draft)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[#1A1AFF] hover:bg-[#0F0FD6] text-[#FBF8F0] text-xs font-semibold transition-colors cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>Simpan Pengaturan</span>
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
