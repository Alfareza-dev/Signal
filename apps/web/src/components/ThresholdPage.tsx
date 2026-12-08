'use client';

import React, { useState } from 'react';
import {
  CheckCircle2,
  FlaskConical,
  Minus,
  Plus,
  RotateCcw,
  Sliders,
  X,
  XCircle,
} from 'lucide-react';
import {
  ScoringParameter,
  SourcePlatform,
  ThresholdConfig,
} from '@/types/problemhub';
import { calculateFindingScore } from '@signal/shared';
import { DEFAULT_THRESHOLD_CONFIG } from '@/lib/workspaceDefaults';
import { Dialog } from '@/components/ui';
import { SourceBadge } from './SourceBadge';

interface ThresholdPageProps {
  config: ThresholdConfig;
  onUpdateConfig: (nextConfig: ThresholdConfig) => void;
}

const SIM_PLATFORMS: SourcePlatform[] = [
  'X / Twitter',
  'Play Store',
  'Instagram',
  'TikTok',
  'Threads',
  'Jurnal (OpenAlex)',
];

export function ThresholdPage({ config, onUpdateConfig }: ThresholdPageProps) {
  const [newKeywordMap, setNewKeywordMap] = useState<Record<string, string>>(
    {}
  );
  const [isResetConfirmOpen, setIsResetConfirmOpen] = useState(false);

  // Live Simulator State
  const [simSource, setSimSource] = useState<SourcePlatform>('Play Store');
  const [simText, setSimText] = useState(
    'Min @akun_produk kenapa pembayaran QRIS gagal OTP terus padahal saldo mencukupi?'
  );
  const [simInteractions, setSimInteractions] = useState<number>(620);
  const [simVerified, setSimVerified] = useState<boolean>(true);
  const [simHasMedia, setSimHasMedia] = useState<boolean>(true);
  const [simDirectTag, setSimDirectTag] = useState<boolean>(true);
  const [simRepeatReporter, setSimRepeatReporter] = useState<boolean>(false);

  const activeParams = config.parameters.filter((p) => p.active);
  const maxActiveScore = activeParams.reduce((sum, p) => sum + p.points, 0);

  const simResult = calculateFindingScore(
    {
      quote: simText,
      author: '@pengguna_uji',
      interactions: simInteractions,
      isVerified: simVerified,
      hasMedia: simHasMedia,
      isDirectTag: simDirectTag,
    },
    config,
    ['@akun_produk'],
    simRepeatReporter ? { '@pengguna_uji': 2 } : undefined
  );

  const updateParameter = (
    id: string,
    updates: Partial<ScoringParameter>
  ) => {
    onUpdateConfig({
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

  const lowMax = Math.max(0, Math.floor(config.scoreThreshold * 0.5) - 1);
  const medMin = Math.max(1, Math.floor(config.scoreThreshold * 0.5));
  const medMax = Math.max(medMin, config.scoreThreshold - 1);
  const highMin = config.scoreThreshold;

  return (
    <div className="h-full overflow-y-auto bg-[#F4EFE2] px-6 py-6">
      <div className="max-w-6xl mx-auto space-y-6 pb-10">
        {/* Top Header */}
        <div className="flex flex-wrap items-end justify-between gap-4 pb-4 border-b border-[#DFD7C5]">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold uppercase tracking-wider text-[#1A1AFF]">
              <Sliders className="w-3.5 h-3.5" />
              <span>Penilaian Sinyal Otomatis</span>
            </div>
            <h1 className="disp text-2xl font-bold tracking-tight text-[#121224]">
              Threshold &amp; Parameter Skor
            </h1>
            <p className="text-xs text-[#5B5A6E] max-w-2xl leading-relaxed">
              Setiap kutipan hasil penarikan data otomatis dihitung skornya. Temuan yang mencapai batas minimal ditandai sebagai{' '}
              <span className="font-semibold text-[#121224]">Prioritas &amp; Mention</span>{' '}
              di tab Hasil Temuan.
            </p>
          </div>

          <button
            type="button"
            onClick={() => setIsResetConfirmOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 h-9 rounded-xl bg-[#FCFBF7] border border-[#DFD7C5] hover:bg-[#EFE9DA] text-xs font-semibold text-[#121224] transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5 text-[#5B5A6E]" />
            <span>Reset ke Default</span>
          </button>
        </div>

        {/* Mode & Opsi Penggunaan Saat Scraping */}
        <section className="rounded-xl bg-[#FCFBF7] border border-[#DFD7C5] shadow-[0_2px_10px_rgba(18,18,36,0.04)] p-4 sm:p-5 grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="flex items-start justify-between gap-3 p-3.5 rounded-xl bg-[#F4EFE2]/55 border border-[#DFD7C5]">
            <div className="space-y-0.5">
              <p className="text-xs font-bold text-[#121224]">
                Hitung Skor Threshold Saat Penarikan Data
              </p>
              <p className="text-[11px] text-[#5B5A6E] leading-relaxed">
                Hitung skor setiap data baru &amp; tandai otomatis temuan bernilai tinggi.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={config.enabled !== false}
              onClick={() =>
                onUpdateConfig({
                  ...config,
                  enabled: config.enabled === false,
                })
              }
              className={`mt-0.5 relative inline-flex h-6 w-11 shrink-0 rounded-full border transition-colors cursor-pointer ${
                config.enabled !== false
                  ? 'bg-[#1A1AFF] border-[#1A1AFF]'
                  : 'bg-zinc-300 border-zinc-400'
              }`}
            >
              <span
                className={`inline-block h-4.5 w-4.5 my-auto mx-0.5 rounded-full bg-white shadow transform transition-transform ${
                  config.enabled !== false ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>

          <div className="flex items-start justify-between gap-3 p-3.5 rounded-xl bg-[#F4EFE2]/55 border border-[#DFD7C5]">
            <div className="space-y-0.5">
              <p className="text-xs font-bold text-[#121224]">
                Auto-Arsip Noise di Bawah Threshold
              </p>
              <p className="text-[11px] text-[#5B5A6E] leading-relaxed">
                Jika aktif, kutipan hasil penarikan yang tidak menyebut akun pantauan &amp; skornya di bawah batas langsung masuk Noise / Archived.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              disabled={config.enabled === false}
              aria-checked={Boolean(config.autoArchiveBelowThreshold)}
              onClick={() =>
                onUpdateConfig({
                  ...config,
                  autoArchiveBelowThreshold: !config.autoArchiveBelowThreshold,
                })
              }
              className={`mt-0.5 relative inline-flex h-6 w-11 shrink-0 rounded-full border transition-colors cursor-pointer disabled:opacity-45 ${
                config.autoArchiveBelowThreshold && config.enabled !== false
                  ? 'bg-[#1A1AFF] border-[#1A1AFF]'
                  : 'bg-zinc-300 border-zinc-400'
              }`}
            >
              <span
                className={`inline-block h-4.5 w-4.5 my-auto mx-0.5 rounded-full bg-white shadow transform transition-transform ${
                  config.autoArchiveBelowThreshold && config.enabled !== false
                    ? 'translate-x-5'
                    : 'translate-x-0'
                }`}
              />
            </button>
          </div>
        </section>

        {/* 2-Column Comfortable Layout: Left (Rules & Weights) | Right (Sticky Live Simulator) */}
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
                      onUpdateConfig({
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
                    <span className="font-mono text-lg font-bold text-[#1A1AFF] tabular-nums">
                      {config.scoreThreshold}
                    </span>
                    <span className="text-[11px] text-[#5B5A6E] ml-1">poin</span>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateConfig({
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
                  onUpdateConfig({
                    ...config,
                    scoreThreshold: Number(e.target.value),
                  })
                }
                className="w-full accent-[#1A1AFF] cursor-pointer"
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
                <div className="rounded-xl bg-[#EDEBFF] border border-[#1A1AFF]/30 px-3 py-2.5">
                  <div className="flex items-center gap-1.5 font-semibold text-[#1A1AFF]">
                    <span className="w-2 h-2 rounded-full bg-[#1A1AFF]" />
                    <span>Prioritas Tinggi</span>
                  </div>
                  <p className="font-mono text-[11px] text-[#121224] mt-1">
                    ≥ {highMin} poin (Auto-Mention)
                  </p>
                </div>
              </div>
            </section>

            {/* Card 2: Daftar Terpadu Seluruh Parameter */}
            <section className="rounded-xl bg-[#FCFBF7] border border-[#DFD7C5] shadow-[0_2px_10px_rgba(18,18,36,0.04)] overflow-hidden">
              <div className="px-5 sm:px-6 py-4 border-b border-[#DFD7C5] flex items-center justify-between gap-2">
                <div>
                  <h2 className="disp text-base font-bold text-[#121224]">
                    Kriteria &amp; Bobot Poin Sinyal
                  </h2>
                  <p className="text-xs text-[#5B5A6E]">
                    Nyalakan parameter yang relevan dengan proyek riset Anda dan sesuaikan bobot poinnya.
                  </p>
                </div>
                <span className="font-mono text-xs font-semibold px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-300 shrink-0">
                  {activeParams.length}/{config.parameters.length} Aktif
                </span>
              </div>

              <div className="divide-y divide-[#E8E0CE]">
                {config.parameters.map((param) => (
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
                          onClick={() =>
                            updateParameter(param.id, { active: !param.active })
                          }
                          className={`mt-0.5 relative inline-flex h-6 w-11 shrink-0 rounded-full border transition-colors cursor-pointer ${
                            param.active
                              ? 'bg-[#1A1AFF] border-[#1A1AFF]'
                              : 'bg-zinc-300 border-zinc-400'
                          }`}
                        >
                          <span
                            className={`inline-block h-4.5 w-4.5 my-auto mx-0.5 rounded-full bg-white shadow transform transition-transform ${
                              param.active ? 'translate-x-5' : 'translate-x-0'
                            }`}
                          />
                        </button>

                        <div className="space-y-0.5">
                          <h3 className="text-sm font-bold text-[#121224]">
                            {param.title}
                          </h3>
                          <p className="text-xs text-[#5B5A6E] leading-relaxed">
                            {param.description}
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
                ))}
              </div>
            </section>
          </div>

          {/* RIGHT COLUMN: Sticky Live Simulator */}
          <aside className="xl:sticky xl:top-6 rounded-xl bg-[#FCFBF7] border border-[#DFD7C5] shadow-[0_2px_10px_rgba(18,18,36,0.04)] p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#DFD7C5]">
              <div className="flex items-center gap-2">
                <FlaskConical className="w-4 h-4 text-[#1A1AFF]" />
                <h2 className="disp text-base font-bold text-[#121224]">
                  Uji Simulasi Skor Langsung
                </h2>
              </div>
              <SourceBadge source={simSource} />
            </div>

            {/* Pilih Sumber & Kutipan */}
            <div className="space-y-2">
              <label className="block text-xs font-semibold text-[#121224]">
                Kanal &amp; Contoh Kutipan Pengguna
              </label>
              <div className="flex flex-wrap gap-1.5">
                {SIM_PLATFORMS.map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setSimSource(p)}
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
                onChange={(e) => setSimText(e.target.value)}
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
                className="w-full accent-[#1A1AFF] cursor-pointer"
              />
            </div>

            {/* Atribut Sinyal */}
            <div className="grid grid-cols-2 gap-2">
              {[
                {
                  label: 'Akun Verified',
                  checked: simVerified,
                  toggle: () => setSimVerified((v) => !v),
                },
                {
                  label: 'Ada Foto/Video',
                  checked: simHasMedia,
                  toggle: () => setSimHasMedia((v) => !v),
                },
                {
                  label: 'Mention @Brand',
                  checked: simDirectTag,
                  toggle: () => setSimDirectTag((v) => !v),
                },
                {
                  label: 'Pelapor ≥ 2x',
                  checked: simRepeatReporter,
                  toggle: () => setSimRepeatReporter((v) => !v),
                },
              ].map((attr) => (
                <button
                  key={attr.label}
                  type="button"
                  onClick={attr.toggle}
                  className={`px-3 py-2 rounded-xl border text-xs font-semibold text-left flex items-center justify-between transition-colors cursor-pointer ${
                    attr.checked
                      ? 'bg-[#DCDBFF]/70 border-[#1D28F2] text-[#1D28F2]'
                      : 'bg-[#FCFBF7] border-[#DFD7C5] text-[#5B5A6E]'
                  }`}
                >
                  <span>{attr.label}</span>
                  <span className="font-mono text-[10px]">
                    {attr.checked ? 'ON' : 'OFF'}
                  </span>
                </button>
              ))}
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
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Lolos Prioritas</span>
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-zinc-200 text-[#5B5A6E] text-xs font-semibold">
                    <XCircle className="w-3.5 h-3.5" />
                    <span>Di Bawah Threshold</span>
                  </span>
                )}
              </div>

              {simResult.breakdown.length > 0 ? (
                <div className="pt-2 border-t border-black/10 space-y-1.5">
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
            </div>
          </aside>
        </div>
      </div>

      <Dialog
        open={isResetConfirmOpen}
        onClose={() => setIsResetConfirmOpen(false)}
        maxWidthClass="max-w-md"
        title="Reset Threshold ke Default?"
        subtitle="Skor temuan yang tersimpan di workspace akan dihitung ulang."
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
                onUpdateConfig(DEFAULT_THRESHOLD_CONFIG);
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
            Apakah Anda yakin ingin mengembalikan konfigurasi skor ke setelan awal? Perubahan berikut akan diterapkan:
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
