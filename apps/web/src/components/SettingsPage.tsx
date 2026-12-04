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
  Info,
  KeyRound,
  Link2,
  Loader2,
  RotateCcw,
  Save,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Trash2,
  Unplug,
  Upload,
  Wifi,
} from 'lucide-react';
import { DEFAULT_SETTINGS } from '@/data/mockData';
import { apiFetch, DATA_MODE } from '@/lib/apiClient';
import {
  Project,
  SocialPlatformKey,
  SocialTestSessionResponseDto,
  TestLlmResponseDto,
  WorkspaceSettings,
} from '@/types/problemhub';
import { ConnectSocialAccountModal } from './ConnectSocialAccountModal';

interface SettingsPageProps {
  settings: WorkspaceSettings;
  projects: Project[];
  totalTokensUsed: number;
  onSaveSettings: (next: WorkspaceSettings) => void;
  onSyncSavedSettings?: (saved: WorkspaceSettings) => void;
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
    desc: 'Model lokal MiniLM, Endpoint AI & Token LLM',
    icon: Cpu,
  },
  {
    id: 'quota-cache',
    label: 'Kuota Token & Cache',
    desc: 'Hard cap bulanan, batas kutipan & TTL cache',
    icon: Gauge,
  },
  {
    id: 'scraping-worker',
    label: 'Scraping & Worker',
    desc: 'Kanal data riil, Apify/Cookie & jadwal sinkron',
    icon: Globe,
  },
  {
    id: 'methodology-pdf',
    label: 'Metodologi & PDF',
    desc: ' Standar riset UXR & format cetak laporan',
    icon: FileText,
  },
  {
    id: 'workspace-data',
    label: 'Backup & Pemeliharaan',
    desc: 'Ekspor/impor JSON & reset konfigurasi',
    icon: Database,
  },
];

const DEFAULT_MODEL_HINTS: Record<WorkspaceSettings['llmProvider'], string> = {
  'gemini-flash-lite': 'gemini-2.5-flash-lite',
  'gemini-flash': 'gemini-2.5-flash',
  'gpt-4o-mini': 'gpt-4o-mini',
  'custom-openai': 'openai/gpt-4o-mini atau deepseek-chat',
  'ollama-qwen': 'qwen2.5:7b',
};

const DEFAULT_ENDPOINT_HINTS: Record<WorkspaceSettings['llmProvider'], string> = {
  'gemini-flash-lite': 'https://generativelanguage.googleapis.com/v1beta',
  'gemini-flash': 'https://generativelanguage.googleapis.com/v1beta',
  'gpt-4o-mini': 'https://api.openai.com/v1',
  'custom-openai': 'https://openrouter.ai/api/v1 (atau endpoint OpenAI-compatible)',
  'ollama-qwen': 'http://localhost:11434',
};

export function SettingsPage({
  settings,
  projects,
  totalTokensUsed,
  onSaveSettings,
  onSyncSavedSettings,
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
  const [connectModalPlatform, setConnectModalPlatform] =
    useState<SocialPlatformKey | null>(null);
  const [socialActionLoading, setSocialActionLoading] = useState<
    Record<string, 'testing' | 'disconnecting' | null>
  >({});
  const [socialCardStatus, setSocialCardStatus] = useState<
    Record<string, { ok: boolean; message: string } | null>
  >({});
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
  const scrollContainerRef = useRef<HTMLDivElement>(null);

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
      draft.llmProvider === 'custom-openai' &&
      (!draft.llmBaseUrl || !draft.llmBaseUrl.trim())
    ) {
      setPingResult({
        status: 'error',
        latencyMs: 0,
        message:
          'Endpoint Base URL wajib diisi untuk mode Custom AI Endpoint (misal https://openrouter.ai/api/v1).',
      });
      return;
    }

    if (
      draft.llmProvider !== 'ollama-qwen' &&
      draft.llmProvider !== 'custom-openai' &&
      (!draft.apiKey || !draft.apiKey.trim())
    ) {
      setPingResult({
        status: 'error',
        latencyMs: 0,
        message: 'API Key / Token belum diisi untuk provider cloud yang dipilih.',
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
          llmBaseUrl: draft.llmBaseUrl || '',
          llmModelName: draft.llmModelName || '',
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
        (draft.llmBaseUrl || '') !== (settings.llmBaseUrl || '') ||
        (draft.llmModelName || '') !== (settings.llmModelName || '') ||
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
    scrollContainerRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const activeEndpointValue =
    draft.llmProvider === 'ollama-qwen'
      ? draft.ollamaBaseUrl
      : draft.llmBaseUrl || '';

  const handleEndpointChange = (value: string) => {
    setPingResult({ status: 'idle' });
    if (draft.llmProvider === 'ollama-qwen') {
      setDraft((p) => ({ ...p, ollamaBaseUrl: value }));
    } else {
      setDraft((p) => ({ ...p, llmBaseUrl: value }));
    }
  };

  return (
    <div
      ref={scrollContainerRef}
      className="h-full overflow-y-auto bg-[#F4EFE2]"
    >
      {/* Top Clean Header */}
      <div className="sticky top-0 z-20 bg-[#FBF8F0]/95 backdrop-blur border-b-[1.5px] border-[#121224]">
        <div className="max-w-6xl mx-auto px-6 py-4 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2.5">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#EAE5D6] border border-[#121224]/25 font-mono text-[10.5px] font-semibold uppercase tracking-wider text-[#121224]">
                <Sliders className="w-3 h-3 text-[#1A1AFF]" />
                Konfigurasi Sistem
              </span>
              {isDirty ? (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-amber-50 border border-amber-300 text-amber-800 text-[11px] font-semibold">
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                  {dirtyTabCount} bagian belum disimpan
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-semibold">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                  Sinkron dengan Server
                </span>
              )}
            </div>
            <h1 className="disp text-xl font-bold tracking-tight text-[#121224]">
              Pengaturan Workspace
            </h1>
            <p className="text-xs text-[#5B5A6E]">
              Atur model lokal &amp; endpoint AI, batas pemakaian token, kanal scraping data riil, serta preferensi laporan UXR.
            </p>
          </div>

          <div className="flex items-center gap-2.5">
            {isDirty && (
              <button
                type="button"
                onClick={() => {
                  setDraft(settings);
                  setPingResult({ status: 'idle' });
                }}
                className="px-3.5 py-2 rounded-xl bg-[#FBF8F0] hover:bg-[#EAE5D6] border-[1.5px] border-[#121224] text-xs font-semibold text-[#121224] transition-colors cursor-pointer"
              >
                Batalkan
              </button>
            )}
            <button
              type="button"
              disabled={!isDirty}
              onClick={() => onSaveSettings(draft)}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#1A1AFF] hover:bg-[#1414CC] disabled:bg-[#EAE5D6] disabled:text-[#5B5A6E] disabled:border-[#121224]/20 disabled:shadow-none text-white text-xs font-semibold border-[1.5px] border-[#121224] shadow-[2px_2px_0_#121224] transition-all cursor-pointer disabled:cursor-not-allowed"
            >
              <Save className="w-3.5 h-3.5" />
              <span>Simpan Perubahan</span>
            </button>
          </div>
        </div>
      </div>

      {/* Comfortable 2-Column Workspace Settings Layout */}
      <div className="max-w-6xl mx-auto px-6 py-6 pb-28 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Navigation Sidebar */}
        <aside className="lg:col-span-4 xl:col-span-3 lg:sticky lg:top-28 space-y-3">
          <nav className="bg-[#FBF8F0] rounded-2xl border-[1.5px] border-[#121224] shadow-[4px_4px_0_#121224] p-2.5 space-y-1">
            {SECTIONS.map((sec) => {
              const Icon = sec.icon;
              const active = activeSection === sec.id;
              const sectionDirty = dirtySections[sec.id];
              return (
                <button
                  key={sec.id}
                  type="button"
                  onClick={() => handleSelectTab(sec.id)}
                  className={`w-full text-left px-3.5 py-3 rounded-xl transition-all cursor-pointer flex items-start gap-3 ${
                    active
                      ? 'bg-[#121224] text-[#FBF8F0] shadow-[2px_2px_0_#1A1AFF]'
                      : 'text-[#121224] hover:bg-[#F4EFE2]'
                  }`}
                >
                  <div
                    className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${
                      active
                        ? 'bg-[#1A1AFF] text-white'
                        : 'bg-[#EAE5D6] text-[#121224] border border-[#121224]/15'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold truncate">
                        {sec.label}
                      </span>
                      {sectionDirty && (
                        <span
                          className={`w-2 h-2 rounded-full shrink-0 ${
                            active ? 'bg-amber-400' : 'bg-amber-500'
                          }`}
                          title="Belum disimpan"
                        />
                      )}
                    </div>
                    <p
                      className={`text-[11px] leading-snug mt-0.5 ${
                        active ? 'text-[#B9B6CC]' : 'text-[#5B5A6E]'
                      }`}
                    >
                      {sec.desc}
                    </p>
                  </div>
                </button>
              );
            })}
          </nav>

          {/* Compact Status Summary Card */}
          <div className="bg-[#FBF8F0] rounded-2xl border-[1.5px] border-[#121224]/25 p-4 space-y-2.5">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-semibold text-[#5B5A6E]">Mode AI</span>
              <span className="font-mono font-bold text-[#121224]">
                {draft.strictZeroAI ? 'Strict 0% AI' : 'Hybrid Lokal + LLM'}
              </span>
            </div>
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-semibold text-[#5B5A6E]">Embedding Lokal</span>
              <span className="font-mono font-bold text-emerald-700">
                {draft.localClusteringModel === 'minilm-l12-v2'
                  ? 'MiniLM-L12-v2'
                  : 'TF-IDF Fast'}
              </span>
            </div>
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-semibold text-[#5B5A6E]">Token Terpakai</span>
              <span className="font-mono font-bold text-[#121224] tabular-nums">
                {tokenUsagePct}% ({totalTokensUsed.toLocaleString('id-ID')})
              </span>
            </div>
          </div>
        </aside>

        {/* Right Content Area */}
        <div className="lg:col-span-8 xl:col-span-9 min-w-0">
          <AnimatePresence mode="wait">
            <motion.div
              key={activeSection}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
              className="space-y-5"
            >
              {/* ========================================================= */}
              {/* SECTION 1: AI ENGINE & MODEL ROUTING                      */}
              {/* ========================================================= */}
              {activeSection === 'ai-engine' && (
                <>
                  {/* Card 1A: Strict 0% AI Mode */}
                  <section className="bg-[#FBF8F0] rounded-2xl border-[1.5px] border-[#121224] shadow-[4px_4px_0_#121224] p-6 space-y-4">
                    <div className="flex items-start justify-between gap-4">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <ShieldCheck
                            className={`w-4 h-4 ${
                              draft.strictZeroAI
                                ? 'text-emerald-600'
                                : 'text-[#1A1AFF]'
                            }`}
                          />
                          <h2 className="text-sm font-bold text-[#121224]">
                            Tier 1 — Strict 0% AI Mode (Air-Gapped / Nol Token)
                          </h2>
                        </div>
                        <p className="text-xs text-[#5B5A6E] leading-relaxed">
                          Matikan seluruh pengiriman data ke LLM eksternal apabila riset bersifat rahasia atau belum memiliki API Key LLM.
                        </p>
                      </div>

                      <button
                        type="button"
                        role="switch"
                        aria-checked={draft.strictZeroAI}
                        onClick={() =>
                          setDraft((p) => ({
                            ...p,
                            strictZeroAI: !p.strictZeroAI,
                          }))
                        }
                        className={`relative inline-flex h-6 w-11 shrink-0 rounded-full border-2 border-transparent transition-colors cursor-pointer ${
                          draft.strictZeroAI ? 'bg-emerald-600' : 'bg-zinc-300'
                        }`}
                      >
                        <span
                          className={`inline-block h-5 w-5 rounded-full bg-[#FBF8F0] shadow transform transition-transform ${
                            draft.strictZeroAI
                              ? 'translate-x-5'
                              : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                      <div className="p-3.5 rounded-xl bg-[#F4EFE2] border border-[#121224]/15">
                        <p className="font-bold text-emerald-800 mb-1">
                          Tetap Berjalan 100% Lokal:
                        </p>
                        <p className="text-[11.5px] text-[#5B5A6E] leading-relaxed">
                          Scraping multi-kanal, Scoring Threshold, Empathy Map, Clustering Lokal MiniLM-L12-v2, Human Talk, &amp; MoSCoW.
                        </p>
                      </div>
                      <div className="p-3.5 rounded-xl bg-[#F4EFE2] border border-[#121224]/15">
                        <p className="font-bold text-rose-800 mb-1">
                          Dinonaktifkan Saat Aktif:
                        </p>
                        <p className="text-[11.5px] text-[#5B5A6E] leading-relaxed">
                          Ekstraksi otomatis Problem Brief &amp; saran kandidat MoSCoW melalui endpoint LLM eksternal.
                        </p>
                      </div>
                    </div>
                  </section>

                  {/* Card 1B: Tier 2 — Local Clustering Engine (HuggingFace MiniLM) */}
                  <section className="bg-[#FBF8F0] rounded-2xl border-[1.5px] border-[#121224] shadow-[4px_4px_0_#121224] p-6 space-y-4">
                    <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#121224]/15 pb-3.5">
                      <div>
                        <h2 className="text-sm font-bold text-[#121224]">
                          Tier 2 — Local Semantic Clustering (0 Token)
                        </h2>
                        <p className="text-xs text-[#5B5A6E] mt-0.5">
                          Mengelompokkan ribuan keluhan multibahasa secara lokal di proses <code className="font-mono">@signal/worker</code> tanpa biaya API.
                        </p>
                      </div>
                      <span className="text-[11px] font-mono font-semibold text-emerald-800 bg-emerald-50 px-2.5 py-1 rounded-lg border border-emerald-200">
                        ONNX Runtime Lokal · Aktif
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-semibold text-[#121224] mb-1.5">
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
                          className="w-full px-3.5 py-2.5 rounded-xl border-[1.5px] border-[#121224] bg-[#FBF8F0] text-xs font-medium text-[#121224] focus:outline-none focus:border-[#1A1AFF]"
                        >
                          <option value="minilm-l12-v2">
                            sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2 (ONNX q8)
                          </option>
                          <option value="tfidf-fast">
                            TF-IDF Fast Lexical (Cadangan Ringan · Tanpa Unduh Model)
                          </option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-[#121224] mb-1.5">
                          Worker Concurrency
                        </label>
                        <select
                          value={draft.clusteringConcurrency}
                          onChange={(e) =>
                            setDraft((p) => ({
                              ...p,
                              clusteringConcurrency: Number(e.target.value) as
                                | 1
                                | 2,
                            }))
                          }
                          className="w-full px-3.5 py-2.5 rounded-xl border-[1.5px] border-[#121224] bg-[#FBF8F0] text-xs font-medium text-[#121224] focus:outline-none focus:border-[#1A1AFF]"
                        >
                          <option value={1}>1 Job Paralel — Hemat RAM Server</option>
                          <option value={2}>2 Jobs Paralel — Throughput Tinggi</option>
                        </select>
                      </div>
                    </div>

                    {draft.localClusteringModel === 'minilm-l12-v2' && (
                      <div className="p-3.5 rounded-xl bg-[#EAE5D6]/60 border border-[#121224]/15 flex items-start gap-2.5 text-xs text-[#121224]">
                        <Info className="w-4 h-4 text-[#1A1AFF] shrink-0 mt-0.5" />
                        <div className="space-y-0.5 leading-relaxed">
                          <p className="font-semibold">
                            HuggingFace <code className="font-mono text-[11px]">paraphrase-multilingual-MiniLM-L12-v2</code> terintegrasi via ONNX Runtime
                          </p>
                          <p className="text-[11.5px] text-[#5B5A6E]">
                            Menghasilkan vektor semantik 384-dimensi (50+ bahasa termasuk slang Bahasa Indonesia &amp; Inggris). Bobot model kuantisasi INT8 (~118 MB) otomatis di-cache lokal pada eksekusi clustering pertama.
                          </p>
                        </div>
                      </div>
                    )}

                    <div className="p-4 rounded-xl bg-[#F4EFE2] border border-[#121224]/15 space-y-2">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-[#121224]">
                          Ambang Kemiripan Semantik (Cosine Similarity)
                        </span>
                        <span className="font-mono font-bold text-[#1A1AFF] bg-[#FBF8F0] px-2 py-0.5 rounded border border-[#121224]/20 tabular-nums">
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
                            clusteringSimilarityThreshold: parseFloat(
                              e.target.value
                            ),
                          }))
                        }
                        className="w-full accent-[#1A1AFF] cursor-pointer"
                      />
                      <div className="flex justify-between text-[11px] text-[#5B5A6E]">
                        <span>0.50 (Topik lebih luas)</span>
                        <span>Rekomendasi MiniLM: 0.70 – 0.80</span>
                        <span>0.95 (Sangat spesifik)</span>
                      </div>
                    </div>
                  </section>

                  {/* Card 1C: Tier 3 — Synthesis LLM Provider (Endpoint + Token + Model) */}
                  <section className="bg-[#FBF8F0] rounded-2xl border-[1.5px] border-[#121224] shadow-[4px_4px_0_#121224] p-6 space-y-5">
                    <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#121224]/15 pb-3.5">
                      <div>
                        <h2 className="text-sm font-bold text-[#121224]">
                          Tier 3 — Synthesis LLM Provider (On-Demand)
                        </h2>
                        <p className="text-xs text-[#5B5A6E] mt-0.5">
                          Mendukung Cloud resmi (Gemini / OpenAI), <strong>Custom Endpoint OpenAI-Compatible</strong> (OpenRouter, Groq, DeepSeek, vLLM, LiteLLM), maupun Ollama.
                        </p>
                      </div>
                      <span className="font-mono text-[10.5px] font-semibold px-2.5 py-1 rounded-lg bg-[#EAE5D6] border border-[#121224]/20 text-[#121224]">
                        Endpoint + Bearer Token
                      </span>
                    </div>

                    {/* Row 1: Provider & Model ID */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-semibold text-[#121224] mb-1.5">
                          Provider Arsitektur API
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
                          className="w-full px-3.5 py-2.5 rounded-xl border-[1.5px] border-[#121224] bg-[#FBF8F0] text-xs font-medium text-[#121224] focus:outline-none focus:border-[#1A1AFF]"
                        >
                          <option value="gemini-flash-lite">
                            Google Gemini — 2.5 Flash-Lite
                          </option>
                          <option value="gemini-flash">
                            Google Gemini — 2.5 Flash
                          </option>
                          <option value="gpt-4o-mini">
                            OpenAI — GPT-4o-mini
                          </option>
                          <option value="custom-openai">
                            Custom AI Endpoint (OpenAI-Compatible Gateway)
                          </option>
                          <option value="ollama-qwen">
                            Self-Hosted — Ollama Server
                          </option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-[#121224] mb-1.5">
                          Model ID{' '}
                          <span className="font-normal text-[#5B5A6E]">
                            {draft.llmProvider === 'custom-openai'
                              ? '(Wajib sesuai gateway)'
                              : '(Opsional override)'}
                          </span>
                        </label>
                        <input
                          type="text"
                          value={draft.llmModelName || ''}
                          onChange={(e) => {
                            setPingResult({ status: 'idle' });
                            setDraft((p) => ({
                              ...p,
                              llmModelName: e.target.value,
                            }));
                          }}
                          placeholder={`Default: ${DEFAULT_MODEL_HINTS[draft.llmProvider]}`}
                          className="w-full px-3.5 py-2.5 rounded-xl border-[1.5px] border-[#121224] bg-[#FBF8F0] text-xs font-mono text-[#121224] focus:outline-none focus:border-[#1A1AFF]"
                        />
                      </div>
                    </div>

                    {/* Row 2: AI Endpoint URL & API Key / Bearer Token (Both Always Accessible!) */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="flex items-center gap-1.5 text-xs font-semibold text-[#121224] mb-1.5">
                          <Link2 className="w-3.5 h-3.5 text-[#5B5A6E]" />
                          <span>
                            AI Endpoint Base URL{' '}
                            {draft.llmProvider === 'custom-openai' ||
                            draft.llmProvider === 'ollama-qwen' ? (
                              <span className="text-rose-600">*</span>
                            ) : (
                              <span className="font-normal text-[#5B5A6E]">
                                (Opsional proxy)
                              </span>
                            )}
                          </span>
                        </label>
                        <input
                          type="text"
                          value={activeEndpointValue}
                          onChange={(e) => handleEndpointChange(e.target.value)}
                          placeholder={DEFAULT_ENDPOINT_HINTS[draft.llmProvider]}
                          className="w-full px-3.5 py-2.5 rounded-xl border-[1.5px] border-[#121224] bg-[#FBF8F0] text-xs font-mono text-[#121224] focus:outline-none focus:border-[#1A1AFF]"
                        />
                        <p className="text-[11px] text-[#5B5A6E] mt-1">
                          {draft.llmProvider === 'custom-openai'
                            ? 'Otomatis memanggil <BaseURL>/chat/completions.'
                            : draft.llmProvider === 'ollama-qwen'
                            ? 'Alamat server Ollama lokal atau internal.'
                            : 'Kosongkan untuk memakai endpoint resmi bawaan provider.'}
                        </p>
                      </div>

                      <div>
                        <label className="flex items-center gap-1.5 text-xs font-semibold text-[#121224] mb-1.5">
                          <KeyRound className="w-3.5 h-3.5 text-[#5B5A6E]" />
                          <span>
                            API Key / Bearer Token{' '}
                            {draft.llmProvider === 'ollama-qwen' && (
                              <span className="font-normal text-[#5B5A6E]">
                                (Opsional jika di balik auth proxy)
                              </span>
                            )}
                          </span>
                        </label>
                        <div className="flex gap-2">
                          <div className="relative flex-1">
                            <input
                              type={showApiKey ? 'text' : 'password'}
                              value={draft.apiKey}
                              onChange={(e) => {
                                setPingResult({ status: 'idle' });
                                setDraft((p) => ({
                                  ...p,
                                  apiKey: e.target.value,
                                }));
                              }}
                              placeholder={
                                draft.llmProvider === 'ollama-qwen'
                                  ? 'Opsional Bearer token...'
                                  : 'sk-... atau AIza...'
                              }
                              className="w-full px-3.5 py-2.5 pr-9 rounded-xl border-[1.5px] border-[#121224] bg-[#FBF8F0] text-xs font-mono text-[#121224] focus:outline-none focus:border-[#1A1AFF]"
                            />
                            <button
                              type="button"
                              onClick={() => setShowApiKey((v) => !v)}
                              className="absolute right-3 top-1/2 -translate-y-1/2 text-[#5B5A6E] hover:text-[#121224] cursor-pointer"
                              aria-label="Tampilkan atau sembunyikan API key"
                            >
                              {showApiKey ? (
                                <EyeOff className="w-3.5 h-3.5" />
                              ) : (
                                <Eye className="w-3.5 h-3.5" />
                              )}
                            </button>
                          </div>
                          <button
                            type="button"
                            onClick={handleTestConnection}
                            disabled={pingResult.status === 'testing'}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-[#121224] hover:bg-[#1A1AFF] text-[#FBF8F0] text-xs font-semibold shrink-0 cursor-pointer transition-colors disabled:opacity-60"
                          >
                            <Wifi className="w-3.5 h-3.5" />
                            <span>
                              {pingResult.status === 'testing'
                                ? 'Menguji...'
                                : 'Test Koneksi'}
                            </span>
                          </button>
                        </div>
                        <p className="text-[11px] text-[#5B5A6E] mt-1">
                          Token disimpan terenkripsi/termasking (<code className="font-mono">••••••••</code>) di server.
                        </p>
                      </div>
                    </div>

                    {/* Ping Result Feedback */}
                    {pingResult.status === 'ok' && (
                      <div className="flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800">
                        <span className="inline-flex items-center gap-2 font-medium">
                          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                          <span>Terhubung · {pingResult.message}</span>
                        </span>
                        {pingResult.latencyMs !== undefined && (
                          <span className="font-mono font-bold">
                            {pingResult.latencyMs} ms
                          </span>
                        )}
                      </div>
                    )}

                    {pingResult.status === 'error' && (
                      <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800">
                        <span className="inline-flex items-center gap-2 font-medium">
                          <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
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
                      <div className="flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800">
                        <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                        <span>{pingResult.message}</span>
                      </div>
                    )}

                    {/* Row 3: Temperature, Language & Strict Evidence JSON */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-[#121224]/15">
                      <div className="p-4 rounded-xl bg-[#F4EFE2] border border-[#121224]/15 space-y-2">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-semibold text-[#121224]">
                            Temperature Ekstraksi
                          </span>
                          <span className="font-mono font-bold text-[#1A1AFF] bg-[#FBF8F0] px-2 py-0.5 rounded border border-[#121224]/20 tabular-nums">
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
                        <p className="text-[11px] text-[#5B5A6E]">
                          Nilai <code className="font-mono">0.2</code> direkomendasikan agar ringkasan riset konsisten dan faktual.
                        </p>
                      </div>

                      <div className="space-y-3">
                        <div>
                          <label className="block text-xs font-semibold text-[#121224] mb-1.5">
                            Bahasa Output Sintesis
                          </label>
                          <select
                            value={draft.synthesisLanguage}
                            onChange={(e) =>
                              setDraft((p) => ({
                                ...p,
                                synthesisLanguage: e.target.value as
                                  | 'id'
                                  | 'en',
                              }))
                            }
                            className="w-full px-3.5 py-2.5 rounded-xl border-[1.5px] border-[#121224] bg-[#FBF8F0] text-xs font-medium text-[#121224] focus:outline-none focus:border-[#1A1AFF]"
                          >
                            <option value="id">Bahasa Indonesia</option>
                            <option value="en">English</option>
                          </select>
                        </div>

                        <label className="flex items-start justify-between gap-3 p-3.5 rounded-xl border border-[#121224]/20 bg-[#F4EFE2] cursor-pointer">
                          <div className="space-y-0.5">
                            <span className="block text-xs font-semibold text-[#121224]">
                              Strict Structured JSON Output (wajib bukti FND-xxx)
                            </span>
                            <span className="block text-[11px] text-[#5B5A6E] leading-snug">
                              Memaksa output skema JSON terstruktur &amp; mewajibkan setiap klaim masalah menyertakan ID kutipan asli (<code className="font-mono">FND-xxx</code>) untuk mencegah halusinasi AI.
                            </span>
                          </div>
                          <input
                            type="checkbox"
                            checked={draft.strictStructuredJson}
                            onChange={(e) =>
                              setDraft((p) => ({
                                ...p,
                                strictStructuredJson: e.target.checked,
                              }))
                            }
                            className="accent-[#1A1AFF] w-4 h-4 mt-0.5 shrink-0"
                          />
                        </label>
                      </div>
                    </div>
                  </section>
                </>
              )}

              {/* ========================================================= */}
              {/* SECTION 2: KUOTA TOKEN, GUARDRAILS & CACHE                */}
              {/* ========================================================= */}
              {activeSection === 'quota-cache' && (
                <>
                  <section className="bg-[#FBF8F0] rounded-2xl border-[1.5px] border-[#121224] shadow-[4px_4px_0_#121224] p-6 space-y-5">
                    <div className="border-b border-[#121224]/15 pb-3.5">
                      <h2 className="text-sm font-bold text-[#121224] flex items-center gap-2">
                        <Gauge className="w-4 h-4 text-[#1A1AFF]" />
                        <span>Kuota Token Bulanan &amp; Cost Guardrails</span>
                      </h2>
                      <p className="text-xs text-[#5B5A6E] mt-0.5">
                        Jaga biaya API tetap terkendali melalui batas token bulanan dan pembatasan payload per panggilan AI.
                      </p>
                    </div>

                    <div className="p-4 rounded-xl bg-[#F4EFE2] border border-[#121224]/15 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-[#121224]">
                          Pemakaian Token Aktual (Seluruh Project)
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
                      <p className="text-[11.5px] text-[#5B5A6E]">
                        {isOverQuota
                          ? `Kuota bulanan mencapai 100%. ${
                              draft.blockOnQuotaFull
                                ? 'Ekstraksi AI otomatis dikunci.'
                                : 'Pemblokiran otomatis nonaktif.'
                            }`
                          : isWarningQuota
                          ? `Pemakaian telah melewati ambang peringatan ${draft.quotaWarningPct}%.`
                          : 'Pemakaian token berada dalam batas aman.'}
                      </p>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-semibold text-[#121224] mb-1.5">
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
                          className="w-full px-3.5 py-2.5 rounded-xl border-[1.5px] border-[#121224] bg-[#FBF8F0] text-xs font-mono text-[#121224] focus:outline-none focus:border-[#1A1AFF]"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-[#121224] mb-1.5">
                          Ambang Peringatan Kuota (%)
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
                          className="w-full px-3.5 py-2.5 rounded-xl border-[1.5px] border-[#121224] bg-[#FBF8F0] text-xs font-mono text-[#121224] focus:outline-none focus:border-[#1A1AFF]"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-[#121224] mb-1.5">
                          Maksimal Kutipan per Pemanggilan AI
                        </label>
                        <input
                          type="number"
                          min={5}
                          max={100}
                          value={draft.maxQuotesPerCall}
                          onChange={(e) =>
                            setDraft((p) => ({
                              ...p,
                              maxQuotesPerCall: Math.max(
                                5,
                                Number(e.target.value) || 20
                              ),
                            }))
                          }
                          className="w-full px-3.5 py-2.5 rounded-xl border-[1.5px] border-[#121224] bg-[#FBF8F0] text-xs font-mono text-[#121224] focus:outline-none focus:border-[#1A1AFF]"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-[#121224] mb-1.5">
                          Max Output Tokens per Respons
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
                          className="w-full px-3.5 py-2.5 rounded-xl border-[1.5px] border-[#121224] bg-[#FBF8F0] text-xs font-mono text-[#121224] focus:outline-none focus:border-[#1A1AFF]"
                        />
                      </div>
                    </div>

                    <label className="flex items-center justify-between gap-3 p-4 rounded-xl border border-[#121224]/20 bg-[#F4EFE2] cursor-pointer">
                      <div>
                        <p className="text-xs font-semibold text-[#121224]">
                          Blokir Otomatis saat Kuota Mencapai 100%
                        </p>
                        <p className="text-[11.5px] text-[#5B5A6E] mt-0.5">
                          Menonaktifkan tombol ekstraksi AI ketika pemakaian menyentuh Hard Cap bulanan.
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
                  </section>

                  <section className="bg-[#FBF8F0] rounded-2xl border-[1.5px] border-[#121224] shadow-[4px_4px_0_#121224] p-6 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <h3 className="text-sm font-bold text-[#121224]">
                          Deduplikasi &amp; Cache Hasil Sintesis
                        </h3>
                        <p className="text-xs text-[#5B5A6E] mt-0.5">
                          Menyimpan hasil sintesis agar klaster kutipan yang identik tidak memakan token ulang.
                        </p>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={draft.enableCache}
                        onClick={() =>
                          setDraft((p) => ({
                            ...p,
                            enableCache: !p.enableCache,
                          }))
                        }
                        className={`relative inline-flex h-6 w-11 shrink-0 rounded-full border-2 border-transparent transition-colors cursor-pointer ${
                          draft.enableCache ? 'bg-[#1A1AFF]' : 'bg-zinc-300'
                        }`}
                      >
                        <span
                          className={`inline-block h-5 w-5 rounded-full bg-[#FBF8F0] shadow transform transition-transform ${
                            draft.enableCache
                              ? 'translate-x-5'
                              : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-end">
                      <div>
                        <label className="block text-xs font-semibold text-[#121224] mb-1.5">
                          Retensi Cache (TTL)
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
                          className="w-full px-3.5 py-2.5 rounded-xl border-[1.5px] border-[#121224] bg-[#FBF8F0] text-xs font-medium text-[#121224] focus:outline-none focus:border-[#1A1AFF]"
                        >
                          <option value="permanent">Permanen</option>
                          <option value="30d">30 Hari</option>
                          <option value="7d">7 Hari</option>
                        </select>
                      </div>

                      <div className="p-3 rounded-xl bg-[#F4EFE2] border border-[#121224]/15">
                        <p className="text-[11px] text-[#5B5A6E]">
                          Penghematan Cache
                        </p>
                        <p className="text-xs font-bold font-mono text-[#121224] tabular-nums mt-0.5">
                          {draft.cacheHits}x hit · ~
                          {estimatedSavedTokens.toLocaleString('id-ID')} token
                        </p>
                      </div>

                      <div className="flex sm:justify-end">
                        <button
                          type="button"
                          onClick={() => {
                            setDraft((p) => ({ ...p, cacheHits: 0 }));
                            onClearAICache();
                          }}
                          className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#FBF8F0] hover:bg-rose-50 border-[1.5px] border-[#121224] text-xs font-semibold text-rose-700 cursor-pointer transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Bersihkan Cache</span>
                        </button>
                      </div>
                    </div>
                  </section>
                </>
              )}

              {/* ========================================================= */}
              {/* SECTION 3: SCRAPING, SUMBER INTAKE & WORKER               */}
              {/* ========================================================= */}
              {activeSection === 'scraping-worker' && (
                <>
                  <section className="bg-[#FBF8F0] rounded-2xl border-[1.5px] border-[#121224] shadow-[4px_4px_0_#121224] p-6 space-y-4">
                    <div className="border-b border-[#121224]/15 pb-3.5 flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <h2 className="text-sm font-bold text-[#121224] flex items-center gap-2">
                          <Globe className="w-4 h-4 text-[#1A1AFF]" />
                          <span>Status Kanal Scraping Data Riil (Tanpa Dummy)</span>
                        </h2>
                        <p className="text-xs text-[#5B5A6E] mt-0.5">
                          Google Play Store &amp; Jurnal OpenAlex aktif langsung secara gratis. Kanal sosial (X, IG, TikTok, Threads) menarik data riil jika Apify Token atau Session Cookie diisi.
                        </p>
                      </div>
                      <span className="font-mono text-[10.5px] font-semibold px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 shrink-0">
                        0% Dummy Policy
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {(
                        [
                          {
                            key: 'playStore',
                            label: 'Google Play Store',
                            route: 'Aktif Gratis · google-play-scraper',
                            ready: true,
                          },
                          {
                            key: 'openAlex',
                            label: 'Jurnal Ilmiah OpenAlex',
                            route: 'Aktif Gratis · REST API Resmi',
                            ready: true,
                          },
                          {
                            key: 'twitter',
                            label: 'X / Twitter',
                            route:
                              draft.scraperProvider === 'apify'
                                ? draft.apifyApiToken
                                  ? 'Siap · Apify Cloud Actor'
                                  : 'Butuh Apify Token'
                                : draft.sessionCookies?.twitter
                                ? 'Siap · Session Cookie'
                                : 'Butuh Cookie / Apify',
                            ready:
                              draft.scraperProvider === 'apify'
                                ? Boolean(draft.apifyApiToken)
                                : Boolean(draft.sessionCookies?.twitter),
                          },
                          {
                            key: 'instagram',
                            label: 'Instagram',
                            route:
                              draft.scraperProvider === 'apify'
                                ? draft.apifyApiToken
                                  ? 'Siap · Apify Cloud Actor'
                                  : 'Butuh Apify Token'
                                : draft.sessionCookies?.instagram
                                ? 'Siap · Session Cookie'
                                : 'Butuh Cookie / Apify',
                            ready:
                              draft.scraperProvider === 'apify'
                                ? Boolean(draft.apifyApiToken)
                                : Boolean(draft.sessionCookies?.instagram),
                          },
                          {
                            key: 'tiktok',
                            label: 'TikTok',
                            route:
                              draft.scraperProvider === 'apify'
                                ? draft.apifyApiToken
                                  ? 'Siap · Apify Cloud Actor'
                                  : 'Butuh Apify Token'
                                : draft.sessionCookies?.tiktok
                                ? 'Siap · Session Cookie'
                                : 'Butuh Cookie / Apify',
                            ready:
                              draft.scraperProvider === 'apify'
                                ? Boolean(draft.apifyApiToken)
                                : Boolean(draft.sessionCookies?.tiktok),
                          },
                          {
                            key: 'threads',
                            label: 'Threads',
                            route:
                              draft.scraperProvider === 'apify'
                                ? draft.apifyApiToken
                                  ? 'Siap · Apify Cloud Actor'
                                  : 'Butuh Apify Token'
                                : draft.sessionCookies?.threads
                                ? 'Siap · Session Cookie'
                                : 'Butuh Cookie / Apify',
                            ready:
                              draft.scraperProvider === 'apify'
                                ? Boolean(draft.apifyApiToken)
                                : Boolean(draft.sessionCookies?.threads),
                          },
                        ] as const
                      ).map((src) => {
                        const enabled = draft.enabledSources[src.key] !== false;
                        return (
                          <div
                            key={src.key}
                            className="flex items-center justify-between gap-3 p-3.5 rounded-xl border border-[#121224]/20 bg-[#F4EFE2]"
                          >
                            <div>
                              <p className="text-xs font-bold text-[#121224]">
                                {src.label}
                              </p>
                              <span
                                className={`inline-block mt-1 font-mono text-[10px] px-2 py-0.5 rounded-md border ${
                                  src.ready
                                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                                    : 'bg-[#FBF8F0] border-[#121224]/20 text-[#5B5A6E]'
                                }`}
                              >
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
                  </section>

                  <section className="bg-[#FBF8F0] rounded-2xl border-[1.5px] border-[#121224] shadow-[4px_4px_0_#121224] p-6 space-y-4">
                    <div>
                      <h3 className="text-sm font-bold text-[#121224]">
                        Kredensial Konektor Media Sosial (Opsional)
                      </h3>
                      <p className="text-xs text-[#5B5A6E] mt-0.5">
                        Apabila dikosongkan, kanal media sosial akan dilewati dengan bersih (0 hasil palsu) dan worker fokus menarik ulasan Play Store &amp; OpenAlex.
                      </p>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <button
                        type="button"
                        onClick={() =>
                          setDraft((p) => ({
                            ...p,
                            scraperProvider: 'builtin',
                          }))
                        }
                        className={`p-3.5 rounded-xl text-left transition-all cursor-pointer ${
                          (draft.scraperProvider || 'builtin') === 'builtin'
                            ? 'bg-[#F4EFE2] border-[1.5px] border-[#121224] shadow-[2px_2px_0_#121224]'
                            : 'bg-[#FBF8F0] border border-[#121224]/20 hover:border-[#121224]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold text-[#121224]">
                            Direct HTTP + Session Cookie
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
                          Tanpa biaya langganan pihak ketiga; membutuhkan cookie sesi akun untuk menembus login wall.
                        </p>
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          setDraft((p) => ({ ...p, scraperProvider: 'apify' }))
                        }
                        className={`p-3.5 rounded-xl text-left transition-all cursor-pointer ${
                          draft.scraperProvider === 'apify'
                            ? 'bg-[#F4EFE2] border-[1.5px] border-[#121224] shadow-[2px_2px_0_#121224]'
                            : 'bg-[#FBF8F0] border border-[#121224]/20 hover:border-[#121224]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold text-[#121224]">
                            Apify Cloud Actor API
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
                          Stabil untuk skala produksi X, IG, TikTok, dan Threads menggunakan satu API Token Apify.
                        </p>
                      </button>
                    </div>

                    {draft.scraperProvider === 'apify' ? (
                      <div>
                        <label className="block text-xs font-semibold text-[#121224] mb-1.5">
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
                            className="w-full px-3.5 py-2.5 pr-9 rounded-xl border-[1.5px] border-[#121224] bg-[#FBF8F0] text-xs font-mono text-[#121224] focus:outline-none focus:border-[#1A1AFF]"
                          />
                          <button
                            type="button"
                            onClick={() => setShowApifyToken((v) => !v)}
                            className="absolute right-3 top-1/2 -translate-y-1/2 text-[#5B5A6E] hover:text-[#121224] cursor-pointer"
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
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        {(
                          [
                            {
                              key: 'twitter' as SocialPlatformKey,
                              label: 'X / Twitter',
                              subtitle: ' Sesi pencarian & mention publik x.com',
                            },
                            {
                              key: 'instagram' as SocialPlatformKey,
                              label: 'Instagram',
                              subtitle: 'Sesi komentar & eksplorasi topik IG',
                            },
                            {
                              key: 'tiktok' as SocialPlatformKey,
                              label: 'TikTok',
                              subtitle: 'Sesi pencarian ulasan & komentar video',
                            },
                            {
                              key: 'threads' as SocialPlatformKey,
                              label: 'Threads',
                              subtitle: 'Sesi utas diskusi publik threads.net',
                            },
                          ] as const
                        ).map((card) => {
                          const hasSession = Boolean(
                            draft.sessionCookies?.[card.key]?.trim()
                          );
                          const loadingState = socialActionLoading[card.key];
                          const feedbackState = socialCardStatus[card.key];

                          return (
                            <div
                              key={card.key}
                              className="p-4 rounded-xl bg-[#FAF6F0] border-[1.5px] border-[#18181B] shadow-[4px_4px_0px_0px_#18181B] flex flex-col justify-between gap-3.5"
                            >
                              <div className="flex items-start justify-between gap-2.5">
                                <div>
                                  <p className="text-xs font-bold text-[#18181B]">
                                    {card.label}
                                  </p>
                                  <p className="text-[11px] text-[#5B5A6E] mt-0.5">
                                    {card.subtitle}
                                  </p>
                                </div>

                                {hasSession ? (
                                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-50 border border-emerald-300 text-emerald-800 text-[10.5px] font-bold shrink-0">
                                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-600" />
                                    Sesi Terhubung
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#EAE5D6] border border-[#18181B]/25 text-[#5B5A6E] text-[10.5px] font-semibold shrink-0">
                                    <span className="w-1.5 h-1.5 rounded-full bg-zinc-400" />
                                    Belum Terhubung
                                  </span>
                                )}
                              </div>

                              {feedbackState && (
                                <div
                                  className={`px-3 py-2 rounded-lg border text-[11px] leading-snug flex items-start gap-2 ${
                                    feedbackState.ok
                                      ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                                      : 'bg-rose-50 border-rose-200 text-rose-900'
                                  }`}
                                >
                                  {feedbackState.ok ? (
                                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                                  ) : (
                                    <AlertTriangle className="w-3.5 h-3.5 text-rose-600 shrink-0 mt-0.5" />
                                  )}
                                  <span>{feedbackState.message}</span>
                                </div>
                              )}

                              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[#18181B]/10">
                                {hasSession ? (
                                  <>
                                    <button
                                      type="button"
                                      disabled={Boolean(loadingState)}
                                      onClick={async () => {
                                        setSocialActionLoading((prev) => ({
                                          ...prev,
                                          [card.key]: 'testing',
                                        }));
                                        setSocialCardStatus((prev) => ({
                                          ...prev,
                                          [card.key]: null,
                                        }));
                                        try {
                                          if (DATA_MODE === 'local') {
                                            setSocialCardStatus((prev) => ({
                                              ...prev,
                                              [card.key]: {
                                                ok: true,
                                                message:
                                                  'Cookie tersimpan di browser lokal.',
                                              },
                                            }));
                                          } else {
                                            const res =
                                              await apiFetch<SocialTestSessionResponseDto>(
                                                `/settings/social-test/${card.key}`,
                                                { method: 'POST' }
                                              );
                                            setSocialCardStatus((prev) => ({
                                              ...prev,
                                              [card.key]: {
                                                ok: res.ok,
                                                message: res.message,
                                              },
                                            }));
                                          }
                                        } catch (err) {
                                          setSocialCardStatus((prev) => ({
                                            ...prev,
                                            [card.key]: {
                                              ok: false,
                                              message:
                                                err instanceof Error
                                                  ? err.message
                                                  : 'Gagal menguji sesi.',
                                            },
                                          }));
                                        } finally {
                                          setSocialActionLoading((prev) => ({
                                            ...prev,
                                            [card.key]: null,
                                          }));
                                        }
                                      }}
                                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white hover:bg-[#F4EFE2] border-[1.5px] border-[#18181B] text-[11.5px] font-bold text-[#18181B] cursor-pointer disabled:opacity-60"
                                    >
                                      {loadingState === 'testing' ? (
                                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                      ) : (
                                        <Wifi className="w-3.5 h-3.5" />
                                      )}
                                      <span>Uji Sesi</span>
                                    </button>

                                    <button
                                      type="button"
                                      disabled={Boolean(loadingState)}
                                      onClick={async () => {
                                        setSocialActionLoading((prev) => ({
                                          ...prev,
                                          [card.key]: 'disconnecting',
                                        }));
                                        setSocialCardStatus((prev) => ({
                                          ...prev,
                                          [card.key]: null,
                                        }));
                                        try {
                                          if (DATA_MODE === 'api') {
                                            const res = await apiFetch<{
                                              settings?: WorkspaceSettings;
                                            }>(
                                              `/settings/social-disconnect/${card.key}`,
                                              { method: 'POST' }
                                            );
                                            if (res.settings) {
                                              setDraft(res.settings);
                                              onSyncSavedSettings?.(
                                                res.settings
                                              );
                                            } else {
                                              setDraft((p) => ({
                                                ...p,
                                                sessionCookies: {
                                                  ...(p.sessionCookies || {}),
                                                  [card.key]: '',
                                                },
                                              }));
                                            }
                                          } else {
                                            setDraft((p) => ({
                                              ...p,
                                              sessionCookies: {
                                                ...(p.sessionCookies || {}),
                                                [card.key]: '',
                                              },
                                            }));
                                          }
                                        } finally {
                                          setSocialActionLoading((prev) => ({
                                            ...prev,
                                            [card.key]: null,
                                          }));
                                        }
                                      }}
                                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-300 text-[11.5px] font-bold text-rose-700 cursor-pointer disabled:opacity-60"
                                    >
                                      {loadingState === 'disconnecting' ? (
                                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                      ) : (
                                        <Unplug className="w-3.5 h-3.5" />
                                      )}
                                      <span>Putuskan</span>
                                    </button>
                                  </>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setSocialCardStatus((prev) => ({
                                        ...prev,
                                        [card.key]: null,
                                      }));
                                      setConnectModalPlatform(card.key);
                                    }}
                                    className="w-full inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#18181B] hover:bg-[#1A1AFF] text-[#FAF6F0] text-xs font-bold transition-colors cursor-pointer"
                                  >
                                    <Link2 className="w-3.5 h-3.5" />
                                    <span>Hubungkan Akun</span>
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-3 border-t border-[#121224]/15">
                      <div>
                        <label className="block text-xs font-semibold text-[#121224] mb-1.5">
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
                          className="w-full px-3.5 py-2.5 rounded-xl border-[1.5px] border-[#121224] bg-[#FBF8F0] text-xs font-mono text-[#121224] focus:outline-none focus:border-[#1A1AFF]"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-[#121224] mb-1.5">
                          Jeda Antar Request (ms)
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
                          className="w-full px-3.5 py-2.5 rounded-xl border-[1.5px] border-[#121224] bg-[#FBF8F0] text-xs font-mono text-[#121224] focus:outline-none focus:border-[#1A1AFF]"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-[#121224] mb-1.5">
                          Maksimal Retry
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
                          className="w-full px-3.5 py-2.5 rounded-xl border-[1.5px] border-[#121224] bg-[#FBF8F0] text-xs font-mono text-[#121224] focus:outline-none focus:border-[#1A1AFF]"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
                      <div>
                        <label className="block text-xs font-semibold text-[#121224] mb-1.5">
                          Proxy Endpoint URL (Opsional)
                        </label>
                        <input
                          type="text"
                          value={draft.proxyEndpoint}
                          onChange={(e) =>
                            setDraft((p) => ({
                              ...p,
                              proxyEndpoint: e.target.value,
                            }))
                          }
                          placeholder="http://user:pass@proxy.internal:8080"
                          className="w-full px-3.5 py-2.5 rounded-xl border-[1.5px] border-[#121224] bg-[#FBF8F0] text-xs font-mono text-[#121224] focus:outline-none focus:border-[#1A1AFF]"
                        />
                      </div>

                      <label className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl border border-[#121224]/20 bg-[#F4EFE2] cursor-pointer">
                        <span className="text-xs font-semibold text-[#121224]">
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

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-[#121224]/15">
                      <div>
                        <label className="block text-xs font-semibold text-[#121224] mb-1.5">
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
                          className="w-full px-3.5 py-2.5 rounded-xl border-[1.5px] border-[#121224] bg-[#FBF8F0] text-xs font-medium text-[#121224] focus:outline-none focus:border-[#1A1AFF]"
                        >
                          <option value="Asia/Jakarta">Asia/Jakarta — WIB</option>
                          <option value="Asia/Makassar">Asia/Makassar — WITA</option>
                          <option value="Asia/Jayapura">Asia/Jayapura — WIT</option>
                          <option value="UTC">UTC</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-[#121224] mb-1.5">
                          Jam Sinkronisasi Terjadwal Default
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
                          className="w-full px-3.5 py-2.5 rounded-xl border-[1.5px] border-[#121224] bg-[#FBF8F0] text-xs font-mono text-[#121224] focus:outline-none focus:border-[#1A1AFF]"
                        />
                      </div>
                    </div>
                  </section>
                </>
              )}

              {/* ========================================================= */}
              {/* SECTION 4: METODOLOGI UXR & EXPORT PDF                    */}
              {/* ========================================================= */}
              {activeSection === 'methodology-pdf' && (
                <section className="bg-[#FBF8F0] rounded-2xl border-[1.5px] border-[#121224] shadow-[4px_4px_0_#121224] p-6 space-y-5">
                  <div className="border-b border-[#121224]/15 pb-3.5">
                    <h2 className="text-sm font-bold text-[#121224] flex items-center gap-2">
                      <FileText className="w-4 h-4 text-[#1A1AFF]" />
                      <span>Metodologi UXR &amp; Preferensi Cetak PDF</span>
                    </h2>
                    <p className="text-xs text-[#5B5A6E] mt-0.5">
                      Atur disiplin pengolahan bukti riset pengguna dan komponen yang muncul pada laporan akhir.
                    </p>
                  </div>

                  <div className="space-y-3">
                    <label className="flex items-center justify-between gap-3 p-4 rounded-xl border border-[#121224]/20 bg-[#F4EFE2] cursor-pointer">
                      <div>
                        <p className="text-xs font-semibold text-[#121224]">
                          Pisahkan Jurnal Ilmiah (OpenAlex) dari 4 Kuadran Empathy Map
                        </p>
                        <p className="text-[11.5px] text-[#5B5A6E] mt-0.5">
                          Menjaga kuadran Empathy Map murni berisi kutipan suara pengguna langsung, sementara jurnal tampil di bagian pendukung.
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

                    <label className="flex items-center justify-between gap-3 p-4 rounded-xl border border-[#121224]/20 bg-[#F4EFE2] cursor-pointer">
                      <div>
                        <p className="text-xs font-semibold text-[#121224]">
                          Auto-Highlight Kata Kunci Parameter di Kartu Temuan
                        </p>
                        <p className="text-[11.5px] text-[#5B5A6E] mt-0.5">
                          Menyorot kata pemicu parameter pada teks ulasan di tab Hasil Temuan &amp; Triage Cepat.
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

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
                      <div>
                        <label className="block text-xs font-semibold text-[#121224] mb-1.5">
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
                          className="w-full px-3.5 py-2.5 rounded-xl border-[1.5px] border-[#121224] bg-[#FBF8F0] text-xs font-mono text-[#121224] focus:outline-none focus:border-[#1A1AFF]"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-[#121224] mb-1.5">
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
                          className="w-full px-3.5 py-2.5 rounded-xl border-[1.5px] border-[#121224] bg-[#FBF8F0] text-xs font-medium text-[#121224] focus:outline-none focus:border-[#1A1AFF]"
                        >
                          <option value="A4">A4 (210 × 297 mm)</option>
                          <option value="Letter">Letter (8.5 × 11 in)</option>
                        </select>
                      </div>
                    </div>
                  </div>

                  <div className="pt-3 border-t border-[#121224]/15 space-y-3">
                    <p className="text-xs font-bold text-[#121224]">
                      Bagian yang Disertakan pada Clean Print PDF (Tab Resume)
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {(
                        [
                          { key: 'keywords', label: 'Daftar Keyword & Query' },
                          {
                            key: 'empathySummary',
                            label: 'Ringkasan 4 Kuadran Empathy Map',
                          },
                          {
                            key: 'humanTalkAccuracy',
                            label: 'Skor Validasi Akurasi Human Talk',
                          },
                          { key: 'researchNotes', label: 'Catatan Riset Tim' },
                          {
                            key: 'evidenceQuotes',
                            label: 'Lampiran Bukti Kutipan (FND-xxx)',
                          },
                        ] as const
                      ).map((item) => (
                        <label
                          key={item.key}
                          className="flex items-center gap-2.5 p-3 rounded-xl border border-[#121224]/20 bg-[#F4EFE2] cursor-pointer text-xs font-medium text-[#121224]"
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

              {/* ========================================================= */}
              {/* SECTION 5: BACKUP & PEMELIHARAAN                          */}
              {/* ========================================================= */}
              {activeSection === 'workspace-data' && (
                <>
                  <section className="bg-[#FBF8F0] rounded-2xl border-[1.5px] border-[#121224] shadow-[4px_4px_0_#121224] p-6 space-y-4">
                    <div className="border-b border-[#121224]/15 pb-3.5">
                      <h2 className="text-sm font-bold text-[#121224] flex items-center gap-2">
                        <Database className="w-4 h-4 text-[#1A1AFF]" />
                        <span>Portabilitas &amp; Backup Workspace (.json)</span>
                      </h2>
                      <p className="text-xs text-[#5B5A6E] mt-0.5">
                        Unduh salinan arsip JSON dari seluruh project dan konfigurasi workspace saat ini.
                      </p>
                    </div>

                    <div className="p-4 rounded-xl bg-[#F4EFE2] border border-[#121224]/15 flex flex-wrap items-center justify-between gap-4">
                      <div className="space-y-1">
                        <p className="text-xs font-bold text-[#121224]">
                          Ringkasan Data Workspace Aktif
                        </p>
                        <p className="text-[11.5px] text-[#5B5A6E] font-mono">
                          {projects.length} Project · {totalVersionsCount} Versi · ~
                          {estimatedStorageKb} KB payload
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2.5">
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
                          className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#1A1AFF] hover:bg-[#1414CC] text-white text-xs font-semibold border-[1.5px] border-[#121224] shadow-[2px_2px_0_#121224] cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>Export Backup JSON</span>
                        </button>
                        {DATA_MODE === 'local' && (
                          <button
                            type="button"
                            onClick={() => fileInputRef.current?.click()}
                            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#FBF8F0] hover:bg-[#EAE5D6] border-[1.5px] border-[#121224] text-[#121224] text-xs font-semibold cursor-pointer"
                          >
                            <Upload className="w-3.5 h-3.5" />
                            <span>Import Restore JSON</span>
                          </button>
                        )}
                      </div>
                    </div>

                    {importFeedback && (
                      <div
                        className={`flex items-center gap-2 px-3.5 py-2.5 rounded-xl border text-xs ${
                          importFeedback.type === 'success'
                            ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                            : 'bg-rose-50 border-rose-200 text-rose-800'
                        }`}
                      >
                        {importFeedback.type === 'success' ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                        ) : (
                          <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                        )}
                        <span>{importFeedback.message}</span>
                      </div>
                    )}
                  </section>

                  <section className="bg-[#FBF8F0] rounded-2xl border-[1.5px] border-rose-300 p-6 space-y-3">
                    <div className="flex items-center gap-2 text-rose-700">
                      <ShieldAlert className="w-4 h-4 shrink-0" />
                      <h3 className="text-sm font-bold">Pemulihan Konfigurasi</h3>
                    </div>
                    <p className="text-xs text-[#5B5A6E]">
                      Kembalikan nilai parameter AI, kuota token, dan preferensi PDF ke setelan standar pabrik tanpa menghapus data riset di database.
                    </p>
                    <div className="flex flex-wrap items-center gap-2.5 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          if (
                            window.confirm(
                              'Reset seluruh pengaturan workspace ke nilai standar?'
                            )
                          ) {
                            setDraft(DEFAULT_SETTINGS);
                            onSaveSettings(DEFAULT_SETTINGS);
                          }
                        }}
                        className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-300 text-xs font-semibold text-rose-800 cursor-pointer transition-colors"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Reset Pengaturan ke Standar</span>
                      </button>
                      {DATA_MODE === 'local' && (
                        <button
                          type="button"
                          onClick={() => {
                            if (
                              window.confirm(
                                'Reset seluruh data lokal ke kondisi awal?'
                              )
                            ) {
                              onResetDemoData();
                            }
                          }}
                          className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold cursor-pointer"
                        >
                          <AlertTriangle className="w-3.5 h-3.5" />
                          <span>Reset Penyimpanan Lokal</span>
                        </button>
                      )}
                    </div>
                  </section>
                </>
              )}
            </motion.div>
          </AnimatePresence>
        </div>
      </div>

      {/* Floating Bottom Save Bar when scrolled */}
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
                  Perubahan pengaturan belum disimpan
                  {dirtyTabCount > 0 && (
                    <span className="text-[#B9B6CC] ml-1.5 font-mono text-[11px]">
                      ({dirtyTabCount} kategori)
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

      <ConnectSocialAccountModal
        isOpen={connectModalPlatform !== null}
        platform={connectModalPlatform}
        onClose={() => setConnectModalPlatform(null)}
        onConnected={(platformKey, cookieMarker, updatedSettings) => {
          if (updatedSettings) {
            setDraft(updatedSettings);
            onSyncSavedSettings?.(updatedSettings);
          } else {
            setDraft((prev) => ({
              ...prev,
              sessionCookies: {
                ...(prev.sessionCookies || {}),
                [platformKey]: cookieMarker,
              },
            }));
          }
          setSocialCardStatus((prev) => ({
            ...prev,
            [platformKey]: {
              ok: true,
              message: 'Akun berhasil terhubung & sesi siap dipakai worker.',
            },
          }));
        }}
      />
    </div>
  );
}
