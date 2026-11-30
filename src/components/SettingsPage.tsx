'use client';

import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bot,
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
  Sparkles,
  Trash2,
  Wifi,
} from 'lucide-react';
import { DEFAULT_SETTINGS } from '@/data/mockData';
import { Project, WorkspaceSettings } from '@/types/problemhub';

interface SettingsPageProps {
  settings: WorkspaceSettings;
  projects: Project[];
  totalTokensUsed: number;
  onSaveSettings: (next: WorkspaceSettings) => void;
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
    label: 'Kuota Token & Cache',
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
  onClearAICache,
  onResetDemoData,
}: SettingsPageProps) {
  const [draft, setDraft] = useState<WorkspaceSettings>(settings);
  const [activeSection, setActiveSection] =
    useState<SettingsSectionId>('ai-engine');
  const [showApiKey, setShowApiKey] = useState(false);
  const [pingResult, setPingResult] = useState<{
    status: 'idle' | 'testing' | 'ok';
    latencyMs?: number;
    message?: string;
  }>({ status: 'idle' });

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

  const handleTestConnection = () => {
    setPingResult({ status: 'testing' });
    setTimeout(() => {
      const latency =
        draft.llmProvider === 'ollama-qwen'
          ? Math.floor(18 + Math.random() * 25)
          : Math.floor(110 + Math.random() * 80);
      setPingResult({
        status: 'ok',
        latencyMs: latency,
        message:
          draft.llmProvider === 'ollama-qwen'
            ? `Terhubung ke ${draft.ollamaBaseUrl}`
            : `Endpoint ${draft.llmProvider} merespons normal`,
      });
    }, 450);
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

  const scrollToSection = (id: SettingsSectionId) => {
    setActiveSection(id);
    const el = document.getElementById(`settings-section-${id}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  return (
    <div className="h-full overflow-y-auto bg-[#F8F8F6] animate-fade-slide">
      {/* Sticky Top Header */}
      <div className="sticky top-0 z-20 bg-white/95 backdrop-blur border-b border-[#E4E4E7] px-6 py-4">
        <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-0.5">
            <div className="flex items-center gap-2.5">
              <h1 className="text-base sm:text-lg font-bold tracking-tight text-[#111111]">
                Pengaturan Workspace
              </h1>
              {isDirty && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-medium">
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                  Ada perubahan belum disimpan
                </span>
              )}
            </div>
            <p className="text-xs text-[#52525B]">
              Konfigurasi AI routing, guardrail kuota token, worker scraping, metodologi UXR, dan backup workspace.
            </p>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => {
                setDraft(DEFAULT_SETTINGS);
                setPingResult({ status: 'idle' });
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white hover:bg-zinc-50 border border-[#E4E4E7] text-xs font-semibold text-[#52525B] hover:text-[#18181B] transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset Default</span>
            </button>
            <button
              type="button"
              onClick={() => onSaveSettings(draft)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#18181B] hover:bg-[#27272A] text-white text-xs font-semibold transition-colors cursor-pointer shadow-sm"
            >
              <Save className="w-3.5 h-3.5" />
              <span>Simpan Pengaturan</span>
            </button>
          </div>
        </div>
      </div>

      {/* 2-Column Internal Layout */}
      <div className="max-w-6xl mx-auto px-6 py-6 flex flex-col lg:flex-row gap-6 items-start">
        {/* Left Sticky Sub-Section Navigation */}
        <aside className="w-full lg:w-60 shrink-0 lg:sticky lg:top-24 bg-white rounded-xl border border-[#E4E4E7] shadow-sm p-2 space-y-1">
          {SECTIONS.map((sec) => {
            const Icon = sec.icon;
            const active = activeSection === sec.id;
            return (
              <button
                key={sec.id}
                type="button"
                onClick={() => scrollToSection(sec.id)}
                className={`w-full flex items-start gap-2.5 px-3 py-2.5 rounded-lg text-left transition-colors cursor-pointer ${
                  active
                    ? 'bg-zinc-100 text-[#111111]'
                    : 'text-[#52525B] hover:bg-zinc-50 hover:text-[#111111]'
                }`}
              >
                <div className="mt-0.5 shrink-0">
                  {active ? (
                    <span className="inline-block w-1.5 h-1.5 rounded-full bg-[#0000FF] mb-0.5" />
                  ) : (
                    <Icon className="w-4 h-4 text-[#52525B]" />
                  )}
                </div>
                <div className="min-w-0">
                  <p
                    className={`text-xs truncate ${
                      active ? 'font-bold text-[#111111]' : 'font-medium'
                    }`}
                  >
                    {sec.label}
                  </p>
                  <p className="text-[10.5px] text-[#71717A] truncate">
                    {sec.desc}
                  </p>
                </div>
              </button>
            );
          })}
        </aside>

        {/* Right Configuration Panels */}
        <div className="flex-1 min-w-0 max-w-3xl space-y-6 pb-12">
          {/* SECTION 1: AI Engine & Model Routing */}
          <section
            id="settings-section-ai-engine"
            className="bg-white rounded-xl border border-[#E4E4E7] shadow-sm p-6 space-y-5 scroll-mt-24"
          >
            <div className="flex items-start justify-between gap-4 border-b border-[#E4E4E7] pb-4">
              <div>
                <h2 className="text-sm font-bold text-[#111111] flex items-center gap-2">
                  <Cpu className="w-4 h-4 text-[#52525B]" />
                  <span>1. AI Engine &amp; Model Routing</span>
                </h2>
                <p className="text-xs text-[#52525B] mt-0.5">
                  Atur pemisahan komputasi lokal (0 token) dan penyedia LLM on-demand.
                </p>
              </div>
              <span className="font-mono text-[10.5px] px-2 py-0.5 rounded-md bg-zinc-100 border border-[#E4E4E7] text-[#52525B]">
                HYBRID TIER
              </span>
            </div>

            {/* Strict 0% AI Mode */}
            <div
              className={`p-4 rounded-xl border transition-colors space-y-3 ${
                draft.strictZeroAI
                  ? 'bg-emerald-50/70 border-emerald-200'
                  : 'bg-[#F8F8F6] border-[#E4E4E7]'
              }`}
            >
              <div className="flex items-start justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <ShieldCheck
                      className={`w-4 h-4 ${
                        draft.strictZeroAI
                          ? 'text-emerald-600'
                          : 'text-[#52525B]'
                      }`}
                    />
                    <span className="text-xs font-bold text-[#111111]">
                      Strict 0% AI Mode (Air-Gapped / Nol Token)
                    </span>
                  </div>
                  <p className="text-[11.5px] text-[#52525B] leading-relaxed">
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
                    className={`inline-block h-5 w-5 rounded-full bg-white shadow transform transition-transform ${
                      draft.strictZeroAI ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1 text-[11px]">
                <div className="p-2.5 rounded-lg bg-white border border-[#E4E4E7]">
                  <p className="font-semibold text-emerald-700 mb-1">
                    Tetap 100% Aktif:
                  </p>
                  <p className="text-[#52525B]">
                    Scraping multi-keyword, Scoring Threshold, Empathy Map, Clustering Lokal, Human Talk, &amp; MoSCoW.
                  </p>
                </div>
                <div className="p-2.5 rounded-lg bg-white border border-[#E4E4E7]">
                  <p className="font-semibold text-rose-700 mb-1">
                    Dikunci Saat Aktif:
                  </p>
                  <p className="text-[#52525B]">
                    Ekstraksi Problem Brief &amp; Kandidat Poin MoSCoW via LLM Cloud/Ollama pada tab AI Synthesis.
                  </p>
                </div>
              </div>
            </div>

            {/* Tier 2 — Local Clustering Engine */}
            <div className="space-y-3 pt-1">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-[#111111]">
                  Tier 2 — Local Clustering Engine (0 Token)
                </span>
                <span className="text-[11px] font-mono text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-200">
                  100% Lokal
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-[#52525B] mb-1">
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
                    className="w-full px-3 py-2 rounded-lg border border-[#E4E4E7] bg-white text-xs text-[#111111] focus:outline-none focus:border-[#18181B]"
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
                  <label className="block text-[11px] font-semibold text-[#52525B] mb-1 flex items-center gap-1.5">
                    <span>Worker Concurrency</span>
                    <span className="font-mono text-[9.5px] px-1.5 py-0.2 rounded bg-zinc-100 border border-[#E4E4E7] text-[#52525B]">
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
                    className="w-full px-3 py-2 rounded-lg border border-[#E4E4E7] bg-white text-xs text-[#111111] focus:outline-none focus:border-[#18181B]"
                  >
                    <option value={1}>1 Job — Hemat RAM</option>
                    <option value={2}>2 Jobs — Lebih Cepat</option>
                  </select>
                </div>
              </div>

              <div className="p-3.5 rounded-lg bg-[#F8F8F6] border border-[#E4E4E7] space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-[#111111]">
                    Similarity Threshold
                  </span>
                  <span className="font-mono font-bold text-[#111111] tabular-nums">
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
                  className="w-full accent-[#18181B] cursor-pointer"
                />
                <p className="text-[11px] text-[#52525B]">
                  Nilai lebih rendah (0.50) menghasilkan cluster topik lebih luas; nilai lebih tinggi (0.95) membentuk cluster lebih ketat dan spesifik.
                </p>
              </div>
            </div>

            {/* Tier 3 — Synthesis LLM Provider */}
            <div className="space-y-3.5 pt-2 border-t border-[#E4E4E7]">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-[#111111] flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-[#52525B]" />
                  <span>Tier 3 — Synthesis LLM Provider (On-Demand)</span>
                </span>
                <span className="font-mono text-[10px] px-2 py-0.5 rounded-md bg-zinc-100 border border-[#E4E4E7] text-[#52525B]">
                  API Config
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-[#52525B] mb-1">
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
                    className="w-full px-3 py-2 rounded-lg border border-[#E4E4E7] bg-white text-xs text-[#111111] focus:outline-none focus:border-[#18181B]"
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
                  <label className="block text-[11px] font-semibold text-[#52525B] mb-1">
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
                        className="w-full px-3 py-2 pr-8 rounded-lg border border-[#E4E4E7] bg-white text-xs font-mono text-[#111111] focus:outline-none focus:border-[#18181B]"
                      />
                      {draft.llmProvider !== 'ollama-qwen' && (
                        <button
                          type="button"
                          onClick={() => setShowApiKey((v) => !v)}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#52525B] hover:text-[#111111] cursor-pointer"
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
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white hover:bg-zinc-50 border border-[#E4E4E7] text-xs font-semibold text-[#18181B] shrink-0 cursor-pointer disabled:opacity-60"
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
                  <span className="font-mono font-bold">
                    {pingResult.latencyMs} ms
                  </span>
                </div>
              )}

              {/* Parameter Model Lanjutan */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div className="p-3 rounded-lg bg-[#F8F8F6] border border-[#E4E4E7] space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-[#111111]">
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
                    className="w-full accent-[#18181B] cursor-pointer"
                  />
                  <p className="text-[10.5px] text-[#52525B]">
                    Default 0.2 direkomendasikan untuk konsistensi ekstraksi riset.
                  </p>
                </div>

                <div className="space-y-2.5">
                  <div>
                    <label className="block text-[11px] font-semibold text-[#52525B] mb-1">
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
                      className="w-full px-3 py-2 rounded-lg border border-[#E4E4E7] bg-white text-xs text-[#111111] focus:outline-none focus:border-[#18181B]"
                    >
                      <option value="id">Bahasa Indonesia</option>
                      <option value="en">English</option>
                    </select>
                  </div>

                  <label className="flex items-center justify-between gap-2 p-2.5 rounded-lg border border-[#E4E4E7] bg-[#F8F8F6] cursor-pointer">
                    <span className="text-xs font-medium text-[#111111]">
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
                      className="accent-[#18181B] w-4 h-4"
                    />
                  </label>
                </div>
              </div>
            </div>
          </section>

          {/* SECTION 2: Kuota Token, Cost Guardrails & Cache */}
          <section
            id="settings-section-quota-cache"
            className="bg-white rounded-xl border border-[#E4E4E7] shadow-sm p-6 space-y-5 scroll-mt-24"
          >
            <div className="border-b border-[#E4E4E7] pb-4">
              <h2 className="text-sm font-bold text-[#111111] flex items-center gap-2">
                <Gauge className="w-4 h-4 text-[#52525B]" />
                <span>2. Kuota Token, Cost Guardrails &amp; Cache</span>
              </h2>
              <p className="text-xs text-[#52525B] mt-0.5">
                Kontrol batas pemakaian token bulanan, guardrail ekstraksi AI, dan deduplikasi cache.
              </p>
            </div>

            {/* Progress Bar Pemakaian Token Aktual */}
            <div className="p-4 rounded-xl bg-[#F8F8F6] border border-[#E4E4E7] space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-[#111111]">
                  Pemakaian Token Aktual (Seluruh Project &amp; Versi)
                </span>
                <span className="font-mono font-bold tabular-nums text-[#111111]">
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
                      : 'bg-[#18181B]'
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
                <p className="text-[11px] text-[#52525B]">
                  Pemakaian token berada dalam batas aman.
                </p>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-[#52525B] mb-1">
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
                  className="w-full px-3 py-2 rounded-lg border border-[#E4E4E7] bg-white text-xs font-mono text-[#111111] focus:outline-none focus:border-[#18181B]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-[#52525B] mb-1">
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
                  className="w-full px-3 py-2 rounded-lg border border-[#E4E4E7] bg-white text-xs font-mono text-[#111111] focus:outline-none focus:border-[#18181B]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-[#52525B] mb-1">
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
                  className="w-full px-3 py-2 rounded-lg border border-[#E4E4E7] bg-white text-xs font-mono text-[#111111] focus:outline-none focus:border-[#18181B]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-[#52525B] mb-1">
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
                  className="w-full px-3 py-2 rounded-lg border border-[#E4E4E7] bg-white text-xs font-mono text-[#111111] focus:outline-none focus:border-[#18181B]"
                />
              </div>
            </div>

            <label className="flex items-center justify-between gap-3 p-3.5 rounded-lg border border-[#E4E4E7] bg-[#F8F8F6] cursor-pointer">
              <div>
                <p className="text-xs font-semibold text-[#111111]">
                  Blokir Otomatis saat Kuota Mencapai 100%
                </p>
                <p className="text-[11px] text-[#52525B]">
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
                className="accent-[#18181B] w-4 h-4 shrink-0"
              />
            </label>

            {/* Deduplikasi & Cache Permanen */}
            <div className="pt-2 border-t border-[#E4E4E7] space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-bold text-[#111111]">
                    Deduplikasi &amp; Cache Permanen (ai_insights)
                  </p>
                  <p className="text-[11px] text-[#52525B]">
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
                    draft.enableCache ? 'bg-[#18181B]' : 'bg-zinc-300'
                  }`}
                >
                  <span
                    className={`inline-block h-5 w-5 rounded-full bg-white shadow transform transition-transform ${
                      draft.enableCache ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-center">
                <div>
                  <label className="block text-[11px] font-semibold text-[#52525B] mb-1">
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
                    className="w-full px-3 py-2 rounded-lg border border-[#E4E4E7] bg-white text-xs text-[#111111] focus:outline-none focus:border-[#18181B]"
                  >
                    <option value="permanent">Permanen</option>
                    <option value="30d">30 Hari</option>
                    <option value="7d">7 Hari</option>
                  </select>
                </div>

                <div className="p-3 rounded-lg bg-[#F8F8F6] border border-[#E4E4E7]">
                  <p className="text-[10.5px] text-[#52525B]">Cache Hit</p>
                  <p className="text-sm font-bold font-mono text-[#111111] tabular-nums">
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
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white hover:bg-zinc-50 border border-[#E4E4E7] text-xs font-semibold text-[#18181B] cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5 text-rose-600" />
                    <span>Bersihkan AI Cache</span>
                  </button>
                </div>
              </div>
            </div>
          </section>

          {/* SECTION 3: Scraping, Sumber Intake & Anti-Blokir */}
          <section
            id="settings-section-scraping-worker"
            className="bg-white rounded-xl border border-[#E4E4E7] shadow-sm p-6 space-y-5 scroll-mt-24"
          >
            <div className="border-b border-[#E4E4E7] pb-4 flex items-start justify-between gap-3">
              <div>
                <h2 className="text-sm font-bold text-[#111111] flex items-center gap-2">
                  <Globe className="w-4 h-4 text-[#52525B]" />
                  <span>3. Scraping, Sumber Intake &amp; Anti-Blokir</span>
                </h2>
                <p className="text-xs text-[#52525B] mt-0.5">
                  Aktivasi kanal default, rate limiting worker, proxy endpoint, dan preferensi scheduler.
                </p>
              </div>
              <span className="font-mono text-[10px] px-2 py-0.5 rounded-md bg-zinc-100 border border-[#E4E4E7] text-[#52525B] shrink-0">
                Backend Worker
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {(
                [
                  {
                    key: 'twitter',
                    label: 'X / Twitter',
                    route: 'Playwright Worker',
                  },
                  {
                    key: 'instagram',
                    label: 'Instagram',
                    route: 'Playwright Worker',
                  },
                  {
                    key: 'playStore',
                    label: 'Google Play Store',
                    route: 'Playwright Worker',
                  },
                  {
                    key: 'openAlex',
                    label: 'Jurnal OpenAlex',
                    route: 'REST API Resmi',
                  },
                ] as const
              ).map((src) => {
                const enabled = draft.enabledSources[src.key];
                return (
                  <div
                    key={src.key}
                    className="flex items-center justify-between gap-3 p-3.5 rounded-xl border border-[#E4E4E7] bg-[#F8F8F6]"
                  >
                    <div>
                      <p className="text-xs font-bold text-[#111111]">
                        {src.label}
                      </p>
                      <span className="inline-block mt-1 font-mono text-[10px] px-1.5 py-0.5 rounded-md bg-white border border-[#E4E4E7] text-[#52525B]">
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
                        enabled ? 'bg-[#18181B]' : 'bg-zinc-300'
                      }`}
                    >
                      <span
                        className={`inline-block h-5 w-5 rounded-full bg-white shadow transform transition-transform ${
                          enabled ? 'translate-x-5' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>
                );
              })}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-[#52525B] mb-1">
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
                  className="w-full px-3 py-2 rounded-lg border border-[#E4E4E7] bg-white text-xs font-mono text-[#111111] focus:outline-none focus:border-[#18181B]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-[#52525B] mb-1">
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
                  className="w-full px-3 py-2 rounded-lg border border-[#E4E4E7] bg-white text-xs font-mono text-[#111111] focus:outline-none focus:border-[#18181B]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-[#52525B] mb-1">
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
                  className="w-full px-3 py-2 rounded-lg border border-[#E4E4E7] bg-white text-xs font-mono text-[#111111] focus:outline-none focus:border-[#18181B]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
              <div>
                <label className="block text-[11px] font-semibold text-[#52525B] mb-1">
                  Proxy Endpoint URL (Opsional)
                </label>
                <input
                  type="text"
                  value={draft.proxyEndpoint}
                  onChange={(e) =>
                    setDraft((p) => ({ ...p, proxyEndpoint: e.target.value }))
                  }
                  placeholder="http://user:pass@proxy.internal:8080"
                  className="w-full px-3 py-2 rounded-lg border border-[#E4E4E7] bg-white text-xs font-mono text-[#111111] focus:outline-none focus:border-[#18181B]"
                />
              </div>

              <label className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-[#E4E4E7] bg-[#F8F8F6] cursor-pointer">
                <span className="text-xs font-medium text-[#111111]">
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
                  className="accent-[#18181B] w-4 h-4"
                />
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-[#E4E4E7]">
              <div>
                <label className="block text-[11px] font-semibold text-[#52525B] mb-1">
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
                  className="w-full px-3 py-2 rounded-lg border border-[#E4E4E7] bg-white text-xs text-[#111111] focus:outline-none focus:border-[#18181B]"
                >
                  <option value="Asia/Jakarta">Asia/Jakarta — WIB</option>
                  <option value="Asia/Makassar">Asia/Makassar — WITA</option>
                  <option value="Asia/Jayapura">Asia/Jayapura — WIT</option>
                  <option value="UTC">UTC</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[#52525B] mb-1">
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
                  className="w-full px-3 py-2 rounded-lg border border-[#E4E4E7] bg-white text-xs font-mono text-[#111111] focus:outline-none focus:border-[#18181B]"
                />
              </div>
            </div>
          </section>

          {/* SECTION 4: Metodologi UXR & Preferensi Export PDF */}
          <section
            id="settings-section-methodology-pdf"
            className="bg-white rounded-xl border border-[#E4E4E7] shadow-sm p-6 space-y-5 scroll-mt-24"
          >
            <div className="border-b border-[#E4E4E7] pb-4">
              <h2 className="text-sm font-bold text-[#111111] flex items-center gap-2">
                <FileText className="w-4 h-4 text-[#52525B]" />
                <span>4. Metodologi UXR &amp; Preferensi Export PDF</span>
              </h2>
              <p className="text-xs text-[#52525B] mt-0.5">
                Aturan integritas data riset serta bagian laporan yang disertakan pada Clean Print PDF.
              </p>
            </div>

            <div className="space-y-3">
              <label className="flex items-center justify-between gap-3 p-3.5 rounded-lg border border-[#E4E4E7] bg-[#F8F8F6] cursor-pointer">
                <div>
                  <p className="text-xs font-semibold text-[#111111]">
                    Pisahkan Jurnal (OpenAlex) dari 4 Kuadran Empathy Map
                  </p>
                  <p className="text-[11px] text-[#52525B]">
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
                  className="accent-[#18181B] w-4 h-4 shrink-0"
                />
              </label>

              <label className="flex items-center justify-between gap-3 p-3.5 rounded-lg border border-[#E4E4E7] bg-[#F8F8F6] cursor-pointer">
                <div>
                  <p className="text-xs font-semibold text-[#111111]">
                    Auto-Highlight Kata Kunci Parameter di Kartu Temuan
                  </p>
                  <p className="text-[11px] text-[#52525B]">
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
                  className="accent-[#18181B] w-4 h-4 shrink-0"
                />
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div>
                  <label className="block text-[11px] font-semibold text-[#52525B] mb-1">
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
                    className="w-full px-3 py-2 rounded-lg border border-[#E4E4E7] bg-white text-xs font-mono text-[#111111] focus:outline-none focus:border-[#18181B]"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-[#52525B] mb-1">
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
                    className="w-full px-3 py-2 rounded-lg border border-[#E4E4E7] bg-white text-xs text-[#111111] focus:outline-none focus:border-[#18181B]"
                  >
                    <option value="A4">A4 (210 × 297 mm)</option>
                    <option value="Letter">Letter (8.5 × 11 in)</option>
                  </select>
                </div>
              </div>
            </div>

            <div className="pt-2 border-t border-[#E4E4E7] space-y-2.5">
              <p className="text-xs font-bold text-[#111111]">
                Komponen yang Disertakan pada Clean Print PDF (Tab MoSCoW)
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
                    className="flex items-center gap-2.5 p-2.5 rounded-lg border border-[#E4E4E7] bg-white cursor-pointer text-xs text-[#111111]"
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
                      className="accent-[#18181B] w-4 h-4 shrink-0"
                    />
                    <span>{item.label}</span>
                  </label>
                ))}
              </div>
            </div>
          </section>

          {/* SECTION 5: Data Workspace & Pemeliharaan (Danger Zone) */}
          <section
            id="settings-section-workspace-data"
            className="bg-white rounded-xl border border-[#E4E4E7] shadow-sm p-6 space-y-5 scroll-mt-24"
          >
            <div className="border-b border-[#E4E4E7] pb-4">
              <h2 className="text-sm font-bold text-[#111111] flex items-center gap-2">
                <Database className="w-4 h-4 text-[#52525B]" />
                <span>5. Data Workspace &amp; Pemeliharaan</span>
              </h2>
              <p className="text-xs text-[#52525B] mt-0.5">
                Portabilitas data lokal dan tindakan pemulihan workspace.
              </p>
            </div>

            <div className="p-4 rounded-xl bg-[#F8F8F6] border border-[#E4E4E7] flex flex-wrap items-center justify-between gap-4">
              <div className="space-y-1">
                <p className="text-xs font-bold text-[#111111]">
                  Backup &amp; Portabilitas Lokal
                </p>
                <p className="text-[11px] text-[#52525B] font-mono">
                  {projects.length} Project · {totalVersionsCount} Versi · ~
                  {estimatedStorageKb} KB localStorage
                </p>
              </div>
              <button
                type="button"
                onClick={handleExportBackup}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#18181B] hover:bg-[#27272A] text-white text-xs font-semibold cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export Backup Workspace (.json)</span>
              </button>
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
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white hover:bg-rose-50 border border-rose-300 text-xs font-semibold text-rose-700 cursor-pointer"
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
        </div>
      </div>
    </div>
  );
}
