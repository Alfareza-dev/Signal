'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Ban,
  Check,
  CheckCircle2,
  FlaskConical,
  Loader2,
  Minus,
  Plus,
  RotateCcw,
  Sliders,
  X,
  XCircle,
} from 'lucide-react';
import {
  MonitoredAccount,
  ScoringParameter,
  SourcePlatform,
  ThresholdConfig,
} from '@/types/problemhub';
import {
  calculateFindingScore,
  detectStructuralSpam,
  normalizeNoiseKeywords,
} from '@signal/shared';
import { DEFAULT_THRESHOLD_CONFIG } from '@/lib/workspaceDefaults';
import { Dialog } from '@/components/ui';
import { SourceBadge } from './SourceBadge';

interface ThresholdPageProps {
  userId?: string;
  config: ThresholdConfig;
  monitoredAccounts?: MonitoredAccount[];
  isSaving?: boolean;
  onUpdateConfig: (nextConfig: ThresholdConfig) => void;
}

const SIM_PLATFORMS: SourcePlatform[] = [
  'Play Store',
  'X / Twitter',
  'Instagram',
  'TikTok',
  'Threads',
  'Facebook',
  'Jurnal (OpenAlex)',
];

const SOCIAL_SIM_PLATFORMS = new Set<SourcePlatform>([
  'X / Twitter',
  'Instagram',
  'TikTok',
  'Threads',
  'Facebook',
]);

const SIM_EXAMPLE_QUOTES: Record<SourcePlatform, string> = {
  'Play Store':
    'Aplikasi sering force close pas mau bayar pakai QRIS, padahal saldo sudah terpotong dan OTP tidak masuk.',
  'X / Twitter':
    'Min @akun_produk kenapa pembayaran QRIS gagal OTP terus padahal saldo mencukupi?',
  Threads:
    'Min @akun_produk kenapa pembayaran QRIS gagal OTP terus padahal saldo mencukupi?',
  Instagram:
    'Min @akun_produk kenapa pembayaran QRIS gagal OTP terus padahal saldo mencukupi?',
  TikTok:
    'Min @akun_produk kenapa pembayaran QRIS gagal OTP terus padahal saldo mencukupi?',
  Facebook:
    'Min @akun_produk kenapa pembayaran QRIS gagal OTP terus padahal saldo mencukupi?',
  'Jurnal (OpenAlex)':
    'Analisis hambatan kegagalan transaksi pembayaran digital dan latensi otentikasi OTP pada aplikasi mobile.',
  'CSV / Manual':
    'Pembayaran QRIS gagal dengan pesan error berulang saat otentikasi OTP.',
};

function getDisplayParameterMeta(param: ScoringParameter): {
  title: string;
  description: string;
} {
  if (param.type === 'direct_tag') {
    return {
      title: 'Penyebutan Akun / Aplikasi Terdaftar',
      description:
        'Menyebut username atau aplikasi yang terdaftar pada menu Deteksi Mention.',
    };
  }
  return {
    title: param.title,
    description: param.description,
  };
}

export function ThresholdPage({
  userId,
  config,
  monitoredAccounts = [],
  isSaving = false,
  onUpdateConfig,
}: ThresholdPageProps) {
  const draftStorageKey = userId
    ? `signal_threshold_draft_${userId}`
    : 'signal_threshold_draft_anon';

  const readStoredBuffers = (): {
    newKeywordMap: Record<string, string>;
    newNoiseKeyword: string;
  } => {
    if (typeof window === 'undefined') {
      return { newKeywordMap: {}, newNoiseKeyword: '' };
    }
    try {
      const raw = window.sessionStorage.getItem(draftStorageKey);
      if (!raw) return { newKeywordMap: {}, newNoiseKeyword: '' };
      const parsed = JSON.parse(raw) as {
        newKeywordMap?: Record<string, string>;
        newNoiseKeyword?: string;
      };
      return {
        newKeywordMap:
          parsed.newKeywordMap && typeof parsed.newKeywordMap === 'object'
            ? parsed.newKeywordMap
            : {},
        newNoiseKeyword:
          typeof parsed.newNoiseKeyword === 'string'
            ? parsed.newNoiseKeyword
            : '',
      };
    } catch {
      return { newKeywordMap: {}, newNoiseKeyword: '' };
    }
  };

  const [newKeywordMap, setNewKeywordMap] = useState<Record<string, string>>(
    () => readStoredBuffers().newKeywordMap
  );
  const [newNoiseKeyword, setNewNoiseKeyword] = useState(
    () => readStoredBuffers().newNoiseKeyword
  );
  const [isResetConfirmOpen, setIsResetConfirmOpen] = useState(false);

  useEffect(() => {
    if (!userId || typeof window === 'undefined') return;
    const stored = readStoredBuffers();
    if (
      Object.values(stored.newKeywordMap).some((v) => v.trim().length > 0) &&
      Object.keys(newKeywordMap).length === 0
    ) {
      setNewKeywordMap(stored.newKeywordMap);
    }
    if (stored.newNoiseKeyword.trim().length > 0 && !newNoiseKeyword) {
      setNewNoiseKeyword(stored.newNoiseKeyword);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftStorageKey, userId]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const hasKeywordDraft = Object.values(newKeywordMap).some(
      (v) => v.trim().length > 0
    );
    const hasNoiseDraft = newNoiseKeyword.trim().length > 0;
    try {
      if (hasKeywordDraft || hasNoiseDraft) {
        window.sessionStorage.setItem(
          draftStorageKey,
          JSON.stringify({ newKeywordMap, newNoiseKeyword })
        );
      } else {
        window.sessionStorage.removeItem(draftStorageKey);
      }
    } catch {
      // ignore storage error
    }
  }, [newKeywordMap, newNoiseKeyword, draftStorageKey]);

  // Live Simulator State
  const [simSource, setSimSource] = useState<SourcePlatform>('Play Store');
  const [simText, setSimText] = useState(SIM_EXAMPLE_QUOTES['Play Store']);
  const [hasCustomSimText, setHasCustomSimText] = useState(false);
  const [simInteractions, setSimInteractions] = useState<number>(620);
  const [simVerified, setSimVerified] = useState<boolean>(false);
  const [simHasMedia, setSimHasMedia] = useState<boolean>(false);
  const [simDirectTag, setSimDirectTag] = useState<boolean>(true);
  const [simRepeatReporter, setSimRepeatReporter] = useState<boolean>(false);

  const socialAttrsRef = useRef({ verified: true, hasMedia: true });
  const isSocialSim = SOCIAL_SIM_PLATFORMS.has(simSource);

  const commitConfigUpdate = (nextConfig: ThresholdConfig) => {
    onUpdateConfig({
      ...nextConfig,
      enabled: true,
    });
  };

  const activeParams = config.parameters.filter((p) => p.active);
  const maxActiveScore = activeParams.reduce((sum, p) => sum + p.points, 0);

  const simMonitoredHandles = useMemo(() => {
    const set = new Set<string>(['@akun_produk']);
    for (const acc of monitoredAccounts) {
      if (acc.active && acc.handle.trim()) {
        set.add(acc.handle.trim());
      }
    }
    return Array.from(set);
  }, [monitoredAccounts]);

  const effectiveVerified = isSocialSim ? simVerified : false;
  const effectiveHasMedia = isSocialSim ? simHasMedia : false;

  const simResult = calculateFindingScore(
    {
      quote: simText,
      author: '@pengguna_uji',
      interactions: simInteractions,
      isVerified: effectiveVerified,
      hasMedia: effectiveHasMedia,
      isDirectTag: simDirectTag,
    },
    { ...config, enabled: true },
    simMonitoredHandles,
    simRepeatReporter ? { '@pengguna_uji': 2 } : undefined,
    { trustDirectTag: simDirectTag }
  );
  const simSpamMatch = detectStructuralSpam(simText, config.noiseKeywords);
  const noiseKeywords = useMemo(
    () => normalizeNoiseKeywords(config.noiseKeywords),
    [config.noiseKeywords]
  );

  const handleSelectSimPlatform = (nextPlatform: SourcePlatform) => {
    const wasSocial = SOCIAL_SIM_PLATFORMS.has(simSource);
    const nextIsSocial = SOCIAL_SIM_PLATFORMS.has(nextPlatform);

    setSimSource(nextPlatform);
    if (!hasCustomSimText) {
      setSimText(SIM_EXAMPLE_QUOTES[nextPlatform]);
    }

    if (!nextIsSocial) {
      setSimVerified(false);
      setSimHasMedia(false);
    } else if (!wasSocial) {
      setSimVerified(socialAttrsRef.current.verified);
      setSimHasMedia(socialAttrsRef.current.hasMedia);
    }
  };

  const handleResetSimText = () => {
    setSimText(SIM_EXAMPLE_QUOTES[simSource]);
    setHasCustomSimText(false);
  };

  const updateParameter = (
    id: string,
    updates: Partial<ScoringParameter>
  ) => {
    commitConfigUpdate({
      ...config,
      parameters: config.parameters.map((p) =>
        p.id === id ? { ...p, ...updates } : p
      ),
    });
  };

  const handleAddKeyword = (param: ScoringParameter) => {
    const raw = (newKeywordMap[param.id] || '').trim().toLowerCase();
    if (!raw) return;
    const current = param.keywords || [];
    if (!current.includes(raw)) {
      updateParameter(param.id, { keywords: [...current, raw] });
    }
    setNewKeywordMap((prev) => ({ ...prev, [param.id]: '' }));
  };

  const handleRemoveKeyword = (param: ScoringParameter, kw: string) => {
    updateParameter(param.id, {
      keywords: (param.keywords || []).filter((k) => k !== kw),
    });
  };

  const handleAddNoiseKeywords = () => {
    const parts = newNoiseKeyword
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    if (parts.length === 0) return;
    const merged = normalizeNoiseKeywords([...noiseKeywords, ...parts]);
    commitConfigUpdate({
      ...config,
      noiseKeywords: merged,
    });
    setNewNoiseKeyword('');
  };

  const handleRemoveNoiseKeyword = (kw: string) => {
    commitConfigUpdate({
      ...config,
      noiseKeywords: noiseKeywords.filter((item) => item !== kw),
    });
  };

  const lowMax = Math.max(0, Math.floor(config.scoreThreshold * 0.5) - 1);
  const medMin = Math.max(1, Math.floor(config.scoreThreshold * 0.5));
  const medMax = Math.max(medMin, config.scoreThreshold - 1);
  const highMin = config.scoreThreshold;
  const canResetExample =
    hasCustomSimText || simText !== SIM_EXAMPLE_QUOTES[simSource];

  return (
    <div className="h-full overflow-y-auto bg-[#F4EFE2] px-6 py-6">
      <div className="max-w-6xl mx-auto space-y-6 pb-10">
        {/* Top Header */}
        <div className="flex flex-wrap items-end justify-between gap-4 pb-4 border-b border-[#DFD7C5]">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold uppercase tracking-wider text-[#1D28F2]">
              <Sliders className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Penilaian Temuan Otomatis</span>
            </div>
            <h1 className="disp text-2xl font-bold tracking-tight text-[#121224]">
              Aturan &amp; Bobot Penilaian
            </h1>
            <p className="text-xs text-[#5B5A6E] max-w-2xl leading-relaxed">
              Atur kata kunci penting dan bobot poin otomatis untuk membantu menilai temuan mana yang paling mendesak dan masuk{' '}
              <span className="font-semibold text-[#121224]">Prioritas</span>.
            </p>
          </div>

          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#5B5A6E]">
              {isSaving ? (
                <>
                  <Loader2
                    aria-hidden="true"
                    className="w-3.5 h-3.5 animate-spin text-[#1D28F2]"
                  />
                  <span className="text-[#1D28F2]">Menyimpan...</span>
                </>
              ) : (
                <>
                  <Check
                    aria-hidden="true"
                    className="w-3.5 h-3.5 text-emerald-700"
                  />
                  <span>Tersimpan otomatis</span>
                </>
              )}
            </span>

            <button
              type="button"
              onClick={() => setIsResetConfirmOpen(true)}
              className="inline-flex items-center gap-1.5 px-3.5 h-9 rounded-xl bg-[#FCFBF7] border border-[#DFD7C5] hover:bg-[#EFE9DA] text-xs font-semibold text-[#121224] transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5 text-[#5B5A6E]" aria-hidden="true" />
              <span>Reset ke Default</span>
            </button>
          </div>
        </div>

        {/* Auto-Arsip Noise Card */}
        <section className="rounded-xl bg-[#FCFBF7] border border-[#DFD7C5] shadow-[0_2px_10px_rgba(18,18,36,0.04)] p-4 sm:p-5">
          <div className="flex items-center justify-between gap-4">
            <div className="space-y-0.5 min-w-0">
              <p className="text-xs font-bold text-[#121224]">
                Auto-Arsip Noise di Bawah Threshold
              </p>
              <p className="text-[11.5px] text-[#5B5A6E] leading-relaxed">
                Temuan baru di bawah ambang skor dan tanpa kecocokan Deteksi Mention otomatis dipindahkan ke tab Noise.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-label="Auto-Arsip Noise di Bawah Threshold"
              aria-checked={Boolean(config.autoArchiveBelowThreshold)}
              onClick={() =>
                commitConfigUpdate({
                  ...config,
                  autoArchiveBelowThreshold: !config.autoArchiveBelowThreshold,
                })
              }
              className={`relative inline-flex h-6 w-11 shrink-0 rounded-full border transition-colors cursor-pointer ${
                config.autoArchiveBelowThreshold
                  ? 'bg-[#1D28F2] border-[#1D28F2]'
                  : 'bg-[#DFD7C5] border-[#C9C0AA]'
              }`}
            >
              <span
                className={`inline-block h-[18px] w-[18px] my-auto mx-0.5 rounded-full bg-white shadow transform transition-transform ${
                  config.autoArchiveBelowThreshold
                    ? 'translate-x-5'
                    : 'translate-x-0'
                }`}
              />
            </button>
          </div>
        </section>

        {/* 2-Column Layout: Left (Rules & Weights) | Right (Sticky Live Simulator) */}
        <div className="grid grid-cols-1 xl:grid-cols-[1.35fr_1fr] gap-6 items-start">
          {/* LEFT COLUMN */}
          <div className="space-y-5">
            {/* Card 1: Ambang Batas Skor Utama */}
            <section className="rounded-xl bg-[#FCFBF7] border border-[#DFD7C5] shadow-[0_2px_10px_rgba(18,18,36,0.04)] p-5 sm:p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="space-y-0.5">
                  <h2 className="disp text-base font-bold text-[#121224]">
                    Ambang Skor Prioritas (Score Threshold)
                  </h2>
                  <p className="text-xs text-[#5B5A6E]">
                    Maksimal skor dari {activeParams.length} parameter aktif saat ini:{' '}
                    <span className="font-mono font-bold text-[#121224]">
                      {maxActiveScore} poin
                    </span>
                  </p>
                </div>

                <div className="inline-flex items-center gap-2 bg-[#F4EFE2] border border-[#DFD7C5] rounded-xl p-1">
                  <button
                    type="button"
                    onClick={() =>
                      commitConfigUpdate({
                        ...config,
                        scoreThreshold: Math.max(1, config.scoreThreshold - 1),
                      })
                    }
                    className="w-8 h-8 rounded-lg hover:bg-[#EAE5D6] flex items-center justify-center text-[#121224] cursor-pointer"
                    aria-label="Kurangi threshold"
                  >
                    <Minus className="w-3.5 h-3.5" />
                  </button>
                  <div className="px-3 text-center min-w-[72px]">
                    <span className="font-mono text-lg font-bold text-[#1D28F2] tabular-nums">
                      {config.scoreThreshold}
                    </span>
                    <span className="text-[11px] text-[#5B5A6E] ml-1">poin</span>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      commitConfigUpdate({
                        ...config,
                        scoreThreshold: Math.min(50, config.scoreThreshold + 1),
                      })
                    }
                    className="w-8 h-8 rounded-lg hover:bg-[#EAE5D6] flex items-center justify-center text-[#121224] cursor-pointer"
                    aria-label="Tambah threshold"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <input
                type="range"
                min={2}
                max={Math.max(20, maxActiveScore + 4)}
                step={1}
                value={config.scoreThreshold}
                onChange={(e) =>
                  commitConfigUpdate({
                    ...config,
                    scoreThreshold: Number(e.target.value),
                  })
                }
                className="w-full accent-[#1D28F2] cursor-pointer"
              />

              {/* Urgency Scale Legend */}
              <div className="grid grid-cols-3 gap-2.5 pt-1 text-xs">
                <div className="rounded-xl bg-[#F4EFE2]/70 border border-[#DFD7C5] px-3 py-2.5">
                  <div className="flex items-center gap-1.5 font-semibold text-[#5B5A6E]">
                    <span className="w-2 h-2 rounded-full bg-zinc-400" />
                    <span>Urgensi Rendah</span>
                  </div>
                  <p className="font-mono text-[11px] text-[#121224] mt-1">
                    0 - {lowMax} poin
                  </p>
                </div>
                <div className="rounded-xl bg-amber-50/70 border border-amber-200 px-3 py-2.5">
                  <div className="flex items-center gap-1.5 font-semibold text-amber-800">
                    <span className="w-2 h-2 rounded-full bg-amber-500" />
                    <span>Urgensi Sedang</span>
                  </div>
                  <p className="font-mono text-[11px] text-amber-900 mt-1">
                    {medMin} - {medMax} poin
                  </p>
                </div>
                <div className="rounded-xl bg-[#EEF0FF] border border-[#1D28F2]/30 px-3 py-2.5">
                  <div className="flex items-center gap-1.5 font-semibold text-[#1D28F2]">
                    <span className="w-2 h-2 rounded-full bg-[#1D28F2]" />
                    <span>Prioritas Tinggi</span>
                  </div>
                  <p className="font-mono text-[11px] text-[#121224] mt-1">
                    ≥ {highMin} poin (Masuk Prioritas)
                  </p>
                </div>
              </div>
            </section>

            {/* Card 2: Daftar Terpadu Seluruh Parameter */}
            <section className="rounded-xl bg-[#FCFBF7] border border-[#DFD7C5] shadow-[0_2px_10px_rgba(18,18,36,0.04)] overflow-hidden">
              <div className="px-5 sm:px-6 py-4 border-b border-[#DFD7C5] flex items-center justify-between gap-2">
                <div>
                  <h2 className="disp text-base font-bold text-[#121224]">
                    Kriteria &amp; Bobot Poin Temuan
                  </h2>
                  <p className="text-xs text-[#5B5A6E]">
                    Aktifkan parameter yang relevan dengan project riset dan sesuaikan bobot poinnya.
                  </p>
                </div>
                <span className="font-mono text-xs font-semibold px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-300 shrink-0">
                  {activeParams.length}/{config.parameters.length} Aktif
                </span>
              </div>

              <div className="divide-y divide-[#E8E0CE]">
                {config.parameters.map((param) => {
                  const meta = getDisplayParameterMeta(param);
                  return (
                    <div
                      key={param.id}
                      className={`px-5 sm:px-6 py-4 transition-colors space-y-3 ${
                        param.active ? 'bg-[#FCFBF7]' : 'bg-[#F4EFE2]/60 opacity-75'
                      }`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="flex items-start gap-3 flex-1 min-w-[220px]">
                          <button
                            type="button"
                            role="switch"
                            aria-checked={param.active}
                            aria-label={meta.title}
                            onClick={() =>
                              updateParameter(param.id, { active: !param.active })
                            }
                            className={`mt-0.5 relative inline-flex h-6 w-11 shrink-0 rounded-full border transition-colors cursor-pointer ${
                              param.active
                                ? 'bg-[#1D28F2] border-[#1D28F2]'
                                : 'bg-[#DFD7C5] border-[#C9C0AA]'
                            }`}
                          >
                            <span
                              className={`inline-block h-[18px] w-[18px] my-auto mx-0.5 rounded-full bg-white shadow transform transition-transform ${
                                param.active ? 'translate-x-5' : 'translate-x-0'
                              }`}
                            />
                          </button>

                          <div className="space-y-0.5">
                            <h3 className="text-sm font-bold text-[#121224]">
                              {meta.title}
                            </h3>
                            <p className="text-xs text-[#5B5A6E] leading-relaxed">
                              {meta.description}
                            </p>
                          </div>
                        </div>

                        {/* Stepper Bobot Poin */}
                        <div className="inline-flex items-center gap-1.5 bg-[#F4EFE2] border border-[#DFD7C5] rounded-xl p-1 shrink-0">
                          <button
                            type="button"
                            disabled={!param.active || param.points <= 1}
                            onClick={() =>
                              updateParameter(param.id, {
                                points: Math.max(1, param.points - 1),
                              })
                            }
                            className="w-7 h-7 rounded-lg hover:bg-[#EAE5D6] flex items-center justify-center text-[#121224] disabled:opacity-35 cursor-pointer"
                            aria-label={`Kurangi poin ${meta.title}`}
                          >
                            <Minus className="w-3 h-3" />
                          </button>
                          <span className="font-mono text-xs font-bold text-[#121224] px-2 tabular-nums">
                            +{param.points} poin
                          </span>
                          <button
                            type="button"
                            disabled={!param.active || param.points >= 25}
                            onClick={() =>
                              updateParameter(param.id, {
                                points: Math.min(25, param.points + 1),
                              })
                            }
                            className="w-7 h-7 rounded-lg hover:bg-[#EAE5D6] flex items-center justify-center text-[#121224] disabled:opacity-35 cursor-pointer"
                            aria-label={`Tambah poin ${meta.title}`}
                          >
                            <Plus className="w-3 h-3" />
                          </button>
                        </div>
                      </div>

                      {/* Sub-konfigurasi bila aktif */}
                      {param.active && param.type === 'keyword' && (
                        <div className="ml-0 sm:ml-14 p-3.5 rounded-xl bg-[#F4EFE2]/55 border border-[#DFD7C5] space-y-2.5">
                          <div className="flex flex-wrap gap-1.5">
                            {(param.keywords || []).map((kw) => (
                              <span
                                key={kw}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#F4EFE2] text-[#121224] border border-[#CFC6B2] text-xs font-medium"
                              >
                                <span>{kw}</span>
                                <button
                                  type="button"
                                  onClick={() => handleRemoveKeyword(param, kw)}
                                  className="text-[#5B5A6E] hover:text-rose-600 cursor-pointer"
                                  aria-label={`Hapus kata kunci ${kw}`}
                                >
                                  <X className="w-3 h-3" />
                                </button>
                              </span>
                            ))}
                          </div>
                          <div className="flex gap-2">
                            <input
                              type="text"
                              value={newKeywordMap[param.id] || ''}
                              onChange={(e) =>
                                setNewKeywordMap((prev) => ({
                                  ...prev,
                                  [param.id]: e.target.value,
                                }))
                              }
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  handleAddKeyword(param);
                                }
                              }}
                              placeholder="Ketik kata kunci pemicu lalu tekan Enter..."
                              className="flex-1 min-w-0 bg-[#FCFBF7] border border-[#D5CCB8] rounded-lg px-3 py-1.5 text-xs text-[#121224] focus:border-[#1D28F2] focus:ring-2 focus:ring-[#1D28F2]/15 focus:outline-none"
                            />
                            <button
                              type="button"
                              onClick={() => handleAddKeyword(param)}
                              className="px-3.5 py-1.5 rounded-lg bg-[#1D28F2] hover:bg-[#1520D6] text-white text-xs font-semibold transition-colors cursor-pointer"
                            >
                              Tambah
                            </button>
                          </div>
                        </div>
                      )}

                      {param.active && param.type === 'interactions' && (
                        <div className="ml-0 sm:ml-14 flex flex-wrap items-center justify-between gap-3 p-3 rounded-xl bg-[#F4EFE2]/55 border border-[#DFD7C5]">
                          <span className="text-xs font-medium text-[#121224]">
                            Ambang minimum interaksi (Likes + Shares + Komentar):
                          </span>
                          <input
                            type="number"
                            min={1}
                            step={25}
                            value={param.minInteractions ?? 500}
                            onChange={(e) =>
                              updateParameter(param.id, {
                                minInteractions: Math.max(
                                  1,
                                  Number(e.target.value) || 1
                                ),
                              })
                            }
                            className="w-28 bg-[#FCFBF7] border border-[#D5CCB8] rounded-lg px-3 py-1.5 font-mono text-xs font-bold text-[#121224] text-right tabular-nums focus:border-[#1D28F2] focus:ring-2 focus:ring-[#1D28F2]/15 focus:outline-none"
                          />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>

            {/* Card 3: Kata Kunci Blokir (Noise Keywords) */}
            <section className="rounded-xl bg-[#FCFBF7] border border-[#DFD7C5] shadow-[0_2px_10px_rgba(18,18,36,0.04)] overflow-hidden">
              <div className="px-5 sm:px-6 py-4 border-b border-[#DFD7C5] flex items-center justify-between gap-2">
                <div className="flex items-start gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-[#F4EFE2] border border-[#DFD7C5] flex items-center justify-center shrink-0 mt-0.5">
                    <Ban className="w-4 h-4 text-[#121224]" aria-hidden="true" />
                  </div>
                  <div>
                    <h2 className="disp text-base font-bold text-[#121224]">
                      Kata Kunci Blokir (Noise Keywords)
                    </h2>
                    <p className="text-xs text-[#5B5A6E]">
                      Temuan yang mengandung frasa berikut otomatis ditandai sebagai Noise / Archived saat penarikan data.
                    </p>
                  </div>
                </div>
                <span className="font-mono text-xs font-semibold px-2.5 py-1 rounded-full bg-[#EFE9DA] text-[#121224] border border-[#DFD7C5] shrink-0">
                  {noiseKeywords.length} Frasa
                </span>
              </div>

              <div className="px-5 sm:px-6 py-4 space-y-3">
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={newNoiseKeyword}
                    onChange={(e) => setNewNoiseKeyword(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddNoiseKeywords();
                      }
                    }}
                    placeholder="Ketik kata/frasa blokir (pisahkan koma, misal: slot, gacor, giveaway, ready stok)..."
                    className="flex-1 h-10 bg-[#FCFBF7] border border-[#D5CCB8] rounded-xl px-3.5 text-xs text-[#121224] placeholder:text-[#8E877C] focus:border-[#1D28F2] focus:ring-2 focus:ring-[#1D28F2]/15 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleAddNoiseKeywords}
                    className="h-10 px-4 rounded-xl bg-[#121224] hover:bg-[#1D28F2] text-white text-xs font-semibold transition-colors cursor-pointer shrink-0"
                  >
                    + Tambah
                  </button>
                </div>

                {noiseKeywords.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5">
                    {noiseKeywords.map((kw) => (
                      <span
                        key={kw}
                        className="inline-flex items-center gap-1.5 rounded-full bg-[#F4EFE2] border border-[#DFD7C5] px-3 py-1 text-xs font-medium text-[#121224]"
                      >
                        <span>{kw}</span>
                        <button
                          type="button"
                          onClick={() => handleRemoveNoiseKeyword(kw)}
                          className="text-[#5B5A6E] hover:text-red-600 transition-colors cursor-pointer"
                          aria-label={`Hapus ${kw}`}
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-[#6B645C]">
                    Belum ada kata kunci blokir kustom. Pola spam jualan, judol, giveaway, tagar berlebih, dan template tutorial tetap disaring otomatis.
                  </p>
                )}
              </div>
            </section>
          </div>

          {/* RIGHT COLUMN: Sticky Live Simulator */}
          <aside className="xl:sticky xl:top-6 rounded-xl bg-[#FCFBF7] border border-[#DFD7C5] shadow-[0_2px_10px_rgba(18,18,36,0.04)] p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#DFD7C5]">
              <div className="flex items-center gap-2">
                <FlaskConical className="w-4 h-4 text-[#1D28F2]" aria-hidden="true" />
                <h2 className="disp text-base font-bold text-[#121224]">
                  Uji Simulasi Skor Langsung
                </h2>
              </div>
              <SourceBadge source={simSource} />
            </div>

            {/* Pilih Sumber & Kutipan */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label className="block text-xs font-semibold text-[#121224]">
                  Sumber Data &amp; Contoh Kutipan
                </label>
                {canResetExample && (
                  <button
                    type="button"
                    onClick={handleResetSimText}
                    className="text-[11px] font-semibold text-[#1D28F2] hover:underline cursor-pointer"
                  >
                    Reset Contoh
                  </button>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {SIM_PLATFORMS.map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => handleSelectSimPlatform(p)}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border transition-colors cursor-pointer ${
                      simSource === p
                        ? 'bg-[#1D28F2] text-white border-[#1D28F2]'
                        : 'bg-[#FCFBF7] text-[#5B5A6E] border-[#DFD7C5] hover:text-[#121224] hover:border-[#C7BDA8]'
                    }`}
                  >
                    {p}
                  </button>
                ))}
              </div>
              <textarea
                rows={3}
                value={simText}
                onChange={(e) => {
                  const val = e.target.value;
                  setSimText(val);
                  setHasCustomSimText(val !== SIM_EXAMPLE_QUOTES[simSource]);
                }}
                placeholder="Ketik contoh kutipan atau ulasan pengguna untuk menguji skor..."
                className="w-full rounded-xl bg-[#FCFBF7] border border-[#D5CCB8] p-3 text-xs text-[#121224] leading-relaxed focus:border-[#1D28F2] focus:ring-2 focus:ring-[#1D28F2]/15 focus:outline-none"
              />
            </div>

            {/* Interaksi Slider */}
            <div className="space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-[#121224]">
                  Total Interaksi Postingan
                </span>
                <span className="font-mono font-bold text-[#121224] tabular-nums">
                  {simInteractions.toLocaleString('id-ID')}
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={2000}
                step={20}
                value={simInteractions}
                onChange={(e) => setSimInteractions(Number(e.target.value))}
                className="w-full accent-[#1D28F2] cursor-pointer"
              />
            </div>

            {/* Atribut Sinyal */}
            <div className="space-y-1.5">
              <div className="grid grid-cols-2 gap-2">
                {[
                  {
                    label: 'Akun Verified',
                    checked: effectiveVerified,
                    socialOnly: true,
                    toggle: () => {
                      const next = !simVerified;
                      socialAttrsRef.current.verified = next;
                      setSimVerified(next);
                    },
                  },
                  {
                    label: 'Ada Foto/Video',
                    checked: effectiveHasMedia,
                    socialOnly: true,
                    toggle: () => {
                      const next = !simHasMedia;
                      socialAttrsRef.current.hasMedia = next;
                      setSimHasMedia(next);
                    },
                  },
                  {
                    label: 'Deteksi Mention',
                    checked: simDirectTag,
                    socialOnly: false,
                    toggle: () => setSimDirectTag((v) => !v),
                  },
                  {
                    label: 'Pelapor ≥ 2x',
                    checked: simRepeatReporter,
                    socialOnly: false,
                    toggle: () => setSimRepeatReporter((v) => !v),
                  },
                ].map((attr) => {
                  const disabled = attr.socialOnly && !isSocialSim;
                  return (
                    <button
                      key={attr.label}
                      type="button"
                      disabled={disabled}
                      onClick={attr.toggle}
                      className={`px-3 py-2 rounded-xl border text-xs font-semibold text-left flex items-center justify-between transition-colors ${
                        disabled
                          ? 'bg-[#F4EFE2]/70 border-[#DFD7C5] text-[#6B645C] opacity-50 pointer-events-none'
                          : attr.checked
                          ? 'bg-[#EEF0FF] border-[#1D28F2] text-[#1D28F2] cursor-pointer'
                          : 'bg-[#FCFBF7] border-[#DFD7C5] text-[#5B5A6E] cursor-pointer hover:text-[#121224]'
                      }`}
                    >
                      <span>{attr.label}</span>
                      <span className="font-mono text-[10px]">
                        {attr.checked ? 'ON' : 'OFF'}
                      </span>
                    </button>
                  );
                })}
              </div>
              {!isSocialSim && (
                <p className="text-[11px] text-[#6B645C]">
                  Akun Verified dan Ada Foto/Video hanya berlaku untuk platform media sosial.
                </p>
              )}
            </div>

            {/* Hasil Evaluasi Skor */}
            <div
              className={`rounded-2xl border p-4 space-y-3 ${
                simResult.passedThreshold
                  ? 'bg-emerald-50/80 border-emerald-400'
                  : 'bg-[#F4EFE2]/55 border-[#DFD7C5]'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-[11px] font-mono uppercase tracking-wider text-[#5B5A6E]">
                    Skor Terhitung
                  </p>
                  <div className="flex items-baseline gap-1.5">
                    <span className="disp text-3xl font-bold text-[#121224] tabular-nums">
                      {simResult.totalScore}
                    </span>
                    <span className="text-xs text-[#5B5A6E]">
                      / batas {config.scoreThreshold} poin
                    </span>
                  </div>
                </div>

                {simResult.passedThreshold ? (
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-600 text-white text-xs font-semibold">
                    <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Lolos Prioritas</span>
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-zinc-200 text-[#5B5A6E] text-xs font-semibold">
                    <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Di Bawah Threshold</span>
                  </span>
                )}
              </div>

              {simResult.breakdown.length > 0 ? (
                <div className="pt-2 border-t border-[#DFD7C5] space-y-1.5">
                  {simResult.breakdown.map((b, i) => (
                    <div
                      key={i}
                      className="flex items-center justify-between text-xs"
                    >
                      <span className="text-[#5B5A6E]">{b.label}</span>
                      <span className="font-mono font-bold text-[#121224]">
                        +{b.points}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-[#5B5A6E] italic">
                  Tidak ada parameter aktif yang cocok dengan kutipan di atas.
                </p>
              )}

              {simSpamMatch && (
                <div className="rounded-xl bg-amber-50 border border-amber-300 px-3 py-2 flex items-start gap-2 text-xs text-amber-900">
                  <Ban className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-700" aria-hidden="true" />
                  <span>
                    <strong className="font-semibold">Terdeteksi Noise:</strong>{' '}
                    {simSpamMatch.reason}
                  </span>
                </div>
              )}
            </div>
          </aside>
        </div>
      </div>

      <Dialog
        open={isResetConfirmOpen}
        onClose={() => setIsResetConfirmOpen(false)}
        maxWidthClass="max-w-md"
        title="Reset Parameter Skor?"
        subtitle="Skor seluruh temuan akan dihitung ulang mengikuti setelan awal."
        footer={
          <>
            <button
              type="button"
              onClick={() => setIsResetConfirmOpen(false)}
              className="px-4 h-9.5 rounded-xl border border-[#DFD7C5] bg-[#FCFBF7] hover:bg-[#EFE9DA] text-xs font-semibold text-[#121224] transition-colors cursor-pointer"
            >
              Batal
            </button>
            <button
              type="button"
              onClick={() => {
                commitConfigUpdate(DEFAULT_THRESHOLD_CONFIG);
                setIsResetConfirmOpen(false);
              }}
              className="px-4 h-9.5 rounded-xl bg-[#1D28F2] hover:bg-[#1620C9] text-xs font-semibold text-white shadow-sm transition-colors cursor-pointer"
            >
              Ya, Reset ke Default
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <p className="text-xs text-[#121224] leading-relaxed">
            Kembalikan konfigurasi skor ke setelan awal? Perubahan berikut akan diterapkan:
          </p>
          <ul className="space-y-2 rounded-xl bg-[#F4EFE2] border border-[#DFD7C5] p-3.5 text-xs text-[#5B5A6E]">
            <li className="flex items-center justify-between gap-2">
              <span>Ambang skor prioritas</span>
              <span className="font-mono font-bold text-[#121224]">
                {DEFAULT_THRESHOLD_CONFIG.scoreThreshold} poin
              </span>
            </li>
            <li className="flex items-center justify-between gap-2">
              <span>Bobot &amp; kata kunci parameter</span>
              <span className="font-semibold text-[#121224]">Standar awal</span>
            </li>
            <li className="flex items-center justify-between gap-2">
              <span>Auto-arsip noise di bawah threshold</span>
              <span className="font-semibold text-[#121224]">Dimatikan</span>
            </li>
          </ul>
        </div>
      </Dialog>
    </div>
  );
}
