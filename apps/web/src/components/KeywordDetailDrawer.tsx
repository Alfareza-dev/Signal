'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  Clock,
  RefreshCw,
  Save,
  Square,
  X,
} from 'lucide-react';
import {
  ChannelSyncStatus,
  FarmingSchedule,
  formatScrapeBreakdown,
  getAllowedSourcesForScope,
  getChannelReadiness,
  KeywordEntry,
  ScrapeLogEntryDto,
  ScrapeLogStatus,
  SourcePlatform,
  validateKeywordQuery,
  WorkspaceSettings,
} from '@signal/shared';
import { apiFetch, DATA_MODE } from '@/lib/apiClient';
import { ChannelSelectorGuard } from './ChannelSelectorGuard';
import { SourceIcon } from './SourceBadge';

export interface KeywordConfigUpdatePayload {
  query: string;
  operator: 'AND' | 'OR';
  sources: SourcePlatform[];
  schedule?: FarmingSchedule;
  targetPerChannel: number;
  timeoutSeconds: number;
}

const TARGET_PRESETS = [10, 25, 50, 100] as const;
const TIMEOUT_PRESETS = [30, 60, 120, 180] as const;

function formatMaxEstimate(activeSourcesCount: number, timeoutSeconds: number): string {
  const count = Math.max(1, activeSourcesCount);
  const totalSec = count * timeoutSeconds;
  if (totalSec < 60) {
    return `~${totalSec} detik`;
  }
  const minutes = Math.ceil(totalSec / 60);
  return `~${minutes} menit`;
}

interface KeywordDetailDrawerProps {
  keyword: KeywordEntry | null;
  findingsCount: number;
  settings: WorkspaceSettings;
  isSyncing: boolean;
  onClose: () => void;
  onViewFindings: (keywordId: string) => void;
  onSaveConfig: (
    keywordId: string,
    payload: KeywordConfigUpdatePayload
  ) => Promise<void>;
  onSaveAndRescrape: (
    keywordId: string,
    payload: KeywordConfigUpdatePayload,
    clearRaw: boolean
  ) => Promise<void>;
  onRetrySource?: (keywordId: string, source: SourcePlatform) => Promise<void>;
  onStopKeyword?: (keywordId: string) => Promise<void> | void;
  onOpenSettings: () => void;
}

type ScheduleMode = 'manual' | 'hourly' | 'daily' | 'weekly' | 'once';

function toScheduleMode(schedule?: FarmingSchedule): ScheduleMode {
  if (!schedule?.enabled) return 'manual';
  if (schedule.frequency === 'Per Jam') return 'hourly';
  if (schedule.frequency === 'Mingguan') return 'weekly';
  if (schedule.frequency === 'Sekali') return 'once';
  return 'daily';
}

function getReportBadge(status: ChannelSyncStatus | ScrapeLogStatus) {
  if (status === 'running') {
    return {
      label: 'Berjalan',
      cls: 'bg-[#EEF0FF] text-[#1D28F2] border-[#CFD6FF]',
    };
  }
  if (status === 'success') {
    return {
      label: 'Berhasil',
      cls: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    };
  }
  if (status === 'timeout') {
    return {
      label: 'Batas Waktu',
      cls: 'bg-[#FDF6E7] text-[#5C3B09] border-[#E6C685]',
    };
  }
  if (status === 'skipped_unauthenticated') {
    return {
      label: 'Dilewati',
      cls: 'bg-[#FDF6E7] text-[#5C3B09] border-[#E6C685]',
    };
  }
  if (status === 'session_expired') {
    return {
      label: 'Sesi Kedaluwarsa',
      cls: 'bg-rose-50 text-rose-800 border-rose-200',
    };
  }
  if (status === 'rate_limited') {
    return {
      label: 'Rate-Limit',
      cls: 'bg-[#FDF6E7] text-[#5C3B09] border-[#E6C685]',
    };
  }
  if (status === 'cancelled') {
    return {
      label: 'Dihentikan',
      cls: 'bg-[#FDF2F2] text-[#991B1B] border-[#E5B8B8]',
    };
  }
  return {
    label: 'Error',
    cls: 'bg-rose-50 text-rose-800 border-rose-200',
  };
}

export function KeywordDetailDrawer({
  keyword,
  findingsCount,
  settings,
  isSyncing,
  onClose,
  onViewFindings,
  onSaveConfig,
  onSaveAndRescrape,
  onRetrySource,
  onStopKeyword,
  onOpenSettings,
}: KeywordDetailDrawerProps) {
  const [query, setQuery] = useState('');
  const [operator, setOperator] = useState<'AND' | 'OR'>('OR');
  const [sources, setSources] = useState<SourcePlatform[]>([]);
  const [scheduleMode, setScheduleMode] = useState<ScheduleMode>('manual');
  const [scheduleTime, setScheduleTime] = useState('09:00');
  const [scheduleDate, setScheduleDate] = useState(
    new Date().toISOString().slice(0, 10)
  );
  const [targetPerChannel, setTargetPerChannel] = useState<number>(25);
  const [timeoutSeconds, setTimeoutSeconds] = useState<number>(60);
  const [clearRaw, setClearRaw] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const sessionSeqRef = useRef(0);
  const hydratedKeywordIdRef = useRef<string | null>(null);
  const [scrapeLogs, setScrapeLogs] = useState<ScrapeLogEntryDto[]>([]);
  const [isLoadingLogs, setIsLoadingLogs] = useState(false);
  const [retryingSource, setRetryingSource] = useState<SourcePlatform | null>(
    null
  );
  const [showAllLogs, setShowAllLogs] = useState(false);

  const queryValidation = useMemo(() => validateKeywordQuery(query), [query]);

  const activeSourcesCountForEstimate = useMemo(() => {
    const readyCount = sources.filter(
      (s) => getChannelReadiness(s, settings).ready
    ).length;
    return readyCount > 0 ? readyCount : Math.max(1, sources.length);
  }, [sources, settings]);

  const drawerAllowedSources = useMemo(() => {
    const base = getAllowedSourcesForScope(keyword?.scopeType);
    const merged = [...base];
    for (const src of (keyword?.sources || []) as SourcePlatform[]) {
      if (!merged.includes(src)) merged.push(src);
    }
    return merged;
  }, [keyword?.scopeType, keyword?.sources]);

  useEffect(() => {
    if (!keyword) {
      sessionSeqRef.current += 1;
      hydratedKeywordIdRef.current = null;
      setIsSaving(false);
      setErrorMsg(null);
      return;
    }
    if (hydratedKeywordIdRef.current === keyword.id) {
      return;
    }
    sessionSeqRef.current += 1;
    hydratedKeywordIdRef.current = keyword.id;
    setQuery(keyword.query);
    setOperator(keyword.operator === 'AND' ? 'AND' : 'OR');
    setSources((keyword.sources || []) as SourcePlatform[]);
    setScheduleMode(toScheduleMode(keyword.schedule));
    setScheduleTime(
      keyword.schedule?.time || settings.schedulerDefaultTime || '09:00'
    );
    setScheduleDate(
      keyword.schedule?.date || new Date().toISOString().slice(0, 10)
    );
    setTargetPerChannel(keyword.targetPerChannel ?? 25);
    setTimeoutSeconds(keyword.timeoutSeconds ?? 60);
    setClearRaw(false);
    setErrorMsg(null);
    setIsSaving(false);
    setRetryingSource(null);
  }, [keyword, settings.schedulerDefaultTime]);

  useEffect(() => {
    if (!keyword || DATA_MODE !== 'api') {
      setScrapeLogs([]);
      return;
    }
    let active = true;
    setIsLoadingLogs(true);
    apiFetch<ScrapeLogEntryDto[]>(`/keywords/${keyword.id}/logs`)
      .then((rows) => {
        if (active && Array.isArray(rows)) {
          setScrapeLogs(rows);
        }
      })
      .catch(() => {
        if (active) setScrapeLogs([]);
      })
      .finally(() => {
        if (active) setIsLoadingLogs(false);
      });
    return () => {
      active = false;
    };
  }, [keyword?.id, keyword?.syncStatus, keyword?.lastSyncedAt]);

  useEffect(() => {
    if (!keyword) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [keyword, onClose]);

  if (!keyword) return null;

  const running =
    keyword.syncStatus === 'running' ||
    (isSyncing && keyword.syncStatus !== 'queued');
  const queued = keyword.syncStatus === 'queued';
  const inFlight = running || queued;
  const reports = keyword.lastSyncReport || [];
  const hasAuthIssueInReport = reports.some(
    (r) =>
      r.status === 'skipped_unauthenticated' || r.status === 'session_expired'
  );

  const buildSchedulePayload = (): FarmingSchedule => {
    if (scheduleMode === 'manual') {
      return {
        enabled: false,
        date: scheduleDate,
        time: scheduleTime,
        frequency: 'Harian',
      };
    }
    const freqMap: Record<
      Exclude<ScheduleMode, 'manual'>,
      FarmingSchedule['frequency']
    > = {
      hourly: 'Per Jam',
      daily: 'Harian',
      weekly: 'Mingguan',
      once: 'Sekali',
    };
    return {
      enabled: true,
      date: scheduleDate,
      time: scheduleTime,
      frequency: freqMap[scheduleMode],
    };
  };

  const buildPayload = (): KeywordConfigUpdatePayload | null => {
    const cleanQuery = query.trim();
    const isGlobalScope = !keyword.scopeType || keyword.scopeType === 'global';
    if ((isGlobalScope || cleanQuery.length > 0) && !queryValidation.isValid) {
      setErrorMsg(
        queryValidation.errorMessage ||
          'Kata kunci minimal 3 karakter agar hasil riset tetap relevan.'
      );
      return null;
    }
    if (sources.length === 0) {
      setErrorMsg('Pilih minimal 1 sumber data untuk keyword ini.');
      return null;
    }
    setErrorMsg(null);
    return {
      query: cleanQuery,
      operator,
      sources,
      schedule: buildSchedulePayload(),
      targetPerChannel: Math.min(500, Math.max(1, Number(targetPerChannel) || 25)),
      timeoutSeconds: Math.min(300, Math.max(15, Number(timeoutSeconds) || 60)),
    };
  };

  const handleSaveOnly = async () => {
    const payload = buildPayload();
    if (!payload) return;
    const seq = sessionSeqRef.current;
    setIsSaving(true);
    try {
      await onSaveConfig(keyword.id, payload);
    } catch (err) {
      if (sessionSeqRef.current !== seq) return;
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Gagal menyimpan konfigurasi keyword.'
      );
    } finally {
      if (sessionSeqRef.current === seq) {
        setIsSaving(false);
      }
    }
  };

  const handleSaveAndSync = async () => {
    const payload = buildPayload();
    if (!payload) return;
    const seq = sessionSeqRef.current;
    setIsSaving(true);
    try {
      await onSaveAndRescrape(keyword.id, payload, clearRaw);
    } catch (err) {
      if (sessionSeqRef.current !== seq) return;
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Gagal menarik ulang data keyword.'
      );
    } finally {
      if (sessionSeqRef.current === seq) {
        setIsSaving(false);
      }
    }
  };

  const formattedLastSync = keyword.lastSyncedAt
    ? new Date(keyword.lastSyncedAt).toLocaleString('id-ID', {
        dateStyle: 'medium',
        timeStyle: 'short',
      })
    : 'Belum pernah dijalankan';

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex justify-end bg-[#121224]/30 backdrop-blur-[2px]"
    >
      <aside
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={`Detail keyword ${keyword.query}`}
        className="w-full max-w-xl h-full bg-[#F4EFE2] border-l border-[#DFD7C5] shadow-[0_16px_40px_rgba(18,18,36,0.14)] flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-[#DFD7C5] bg-[#EFE9DA] space-y-3 shrink-0">
          {/* Top Bar: Close (top-left) & View Findings CTA (top-right) */}
          <div className="flex items-center justify-between gap-3">
            <button
              type="button"
              aria-label="Tutup panel keyword"
              title="Tutup panel keyword (Esc)"
              onClick={onClose}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-[#DFD7C5] bg-[#FCFBF7] hover:bg-[#F4EFE2] text-xs font-semibold text-[#4A4754] hover:text-[#121224] cursor-pointer transition-colors"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Tutup</span>
            </button>

            <button
              type="button"
              onClick={() => {
                onViewFindings(keyword.id);
                onClose();
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#1D28F2] hover:bg-[#1520D6] text-white text-xs font-semibold cursor-pointer transition-colors shrink-0"
            >
              <span>Lihat Hasil Temuan ({findingsCount})</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Title, Status & Meta */}
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="disp text-sm font-bold text-[#121224]">
                Detail &amp; Konfigurasi Keyword
              </h2>
              {(inFlight || keyword.syncStatus === 'error') && (
                <span
                  className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full border text-[10px] font-semibold ${
                    running
                      ? 'bg-[#FCFBF7] text-[#1D28F2] border-[#1D28F2]/35'
                      : queued
                        ? 'bg-[#F4EFE2] text-[#5B5A6E] border-[#D5CCB8]'
                        : 'bg-rose-50 text-rose-800 border-rose-200'
                  }`}
                >
                  {running ? (
                    <span>Mengambil Data...</span>
                  ) : queued ? (
                    <>
                      <Clock className="w-2.5 h-2.5" aria-hidden="true" />
                      <span>Dalam Antrean</span>
                    </>
                  ) : (
                    <>
                      <AlertTriangle className="w-2.5 h-2.5" />
                      <span>Perlu Tinjauan</span>
                    </>
                  )}
                </span>
              )}
              {inFlight && onStopKeyword && (
                <button
                  type="button"
                  onClick={() => void onStopKeyword(keyword.id)}
                  className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-[#FDF2F2] text-[#991B1B] border border-[#E5B8B8] hover:bg-[#FCE6E6] text-[11px] font-semibold cursor-pointer transition-colors"
                >
                  <Square className="w-2.5 h-2.5 fill-current" />
                  <span>Hentikan</span>
                </button>
              )}
            </div>
            <p className="text-[11px] font-mono text-[#5B5A6E] truncate">
              Dibuat {keyword.createdAt} · {findingsCount} temuan di versi ini
            </p>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 pb-10 space-y-5 bg-[#F4EFE2]">
          {errorMsg && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-900 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-600 mt-0.5 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* 1. Edit Parameter Pencarian */}
          <section className="rounded-xl bg-[#FCFBF7] border border-[#DFD7C5] p-4 space-y-4">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#121224] font-mono">
              1. Parameter Pencarian &amp; Jadwal
            </h3>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-semibold text-[#121224]">
                  Kata Kunci / Query
                </label>
                <div className="inline-flex rounded-lg bg-[#F4EFE2] border border-[#DFD7C5] p-0.5">
                  {(['OR', 'AND'] as const).map((op) => (
                    <button
                      key={op}
                      type="button"
                      disabled={isSaving || inFlight}
                      onClick={() => setOperator(op)}
                      className={`px-2.5 py-0.5 rounded-md text-[11px] font-bold transition-colors cursor-pointer ${
                        operator === op
                          ? 'bg-[#1D28F2] text-white'
                          : 'text-[#5B5A6E] hover:text-[#121224]'
                      }`}
                    >
                      {op}
                    </button>
                  ))}
                </div>
              </div>
              <input
                type="text"
                value={query}
                disabled={isSaving || inFlight}
                onChange={(e) => setQuery(e.target.value)}
                placeholder='Contoh: "biaya admin", "potongan saldo"'
                className="w-full rounded-xl bg-[#FCFBF7] border border-[#D5CCB8] px-3 py-2 font-mono text-xs text-[#121224] focus:border-[#1D28F2] focus:ring-2 focus:ring-[#1D28F2]/15 focus:outline-none transition-all"
              />
              <p className="text-[11px] text-[#5B5A6E] leading-snug">
                {operator === 'OR'
                  ? 'Mode OR: pisahkan istilah dengan koma (,) atau OR — hasil cocok jika salah satu kata muncul.'
                  : 'Mode AND: pisahkan istilah dengan koma (,) atau AND — hasil wajib memuat semua kata.'}
              </p>
              {!queryValidation.isValid && (
                <p className="text-[11.5px] text-rose-700 font-medium leading-snug pt-0.5">
                  {queryValidation.errorMessage}
                </p>
              )}
              {queryValidation.strayTokens.length > 0 &&
                queryValidation.cleanedQuery.length > 0 && (
                  <div className="rounded-xl bg-[#FDF6E7] border border-[#E6C685] text-[#5C3B09] px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="flex items-start gap-1.5 leading-snug">
                      <AlertTriangle className="w-3.5 h-3.5 text-[#B47814] mt-0.5 shrink-0" />
                      <span>
                        Terdeteksi karakter tunggal{' '}
                        <strong>
                          {queryValidation.strayTokens
                            .map((t) => `'${t}'`)
                            .join(', ')}
                        </strong>{' '}
                        yang dapat menarik hasil tidak relevan
                      </span>
                    </span>
                    <button
                      type="button"
                      disabled={isSaving || inFlight}
                      onClick={() => setQuery(queryValidation.cleanedQuery)}
                      className="px-2.5 py-1 rounded-lg bg-[#FCFBF7] hover:bg-[#F4EFE2] border border-[#E6C685] text-[11px] font-semibold text-[#5C3B09] cursor-pointer transition-colors shrink-0 disabled:opacity-50"
                    >
                      Bersihkan{' '}
                      {queryValidation.strayTokens
                        .map((t) => `'${t}'`)
                        .join(', ')}
                    </button>
                  </div>
                )}
            </div>

            <div className="space-y-2 pt-3 border-t border-[#DFD7C5]">
              <label className="flex items-center gap-1.5 text-xs font-semibold text-[#121224]">
                <CalendarClock className="w-3.5 h-3.5 text-[#5B5A6E]" />
                <span>Jadwal Penarikan Data Otomatis</span>
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                <select
                  value={scheduleMode}
                  disabled={isSaving || inFlight}
                  onChange={(e) =>
                    setScheduleMode(e.target.value as ScheduleMode)
                  }
                  className="rounded-xl bg-[#FCFBF7] border border-[#D5CCB8] px-2.5 py-2 text-xs font-medium text-[#121224] focus:border-[#1D28F2] focus:ring-2 focus:ring-[#1D28F2]/15 focus:outline-none"
                >
                  <option value="manual">Manual</option>
                  <option value="hourly">Setiap Jam (Hourly)</option>
                  <option value="daily">Harian (Daily)</option>
                  <option value="weekly">Mingguan</option>
                  <option value="once">Sekali</option>
                </select>

                {scheduleMode !== 'manual' && scheduleMode !== 'hourly' && (
                  <input
                    type="time"
                    value={scheduleTime}
                    disabled={isSaving || inFlight}
                    onChange={(e) => setScheduleTime(e.target.value)}
                    aria-label="Jam eksekusi"
                    className="rounded-xl bg-[#FCFBF7] border border-[#D5CCB8] px-2.5 py-2 text-xs text-[#121224] focus:border-[#1D28F2] focus:ring-2 focus:ring-[#1D28F2]/15 focus:outline-none"
                  />
                )}

                {(scheduleMode === 'once' || scheduleMode === 'weekly') && (
                  <input
                    type="date"
                    value={scheduleDate}
                    disabled={isSaving || inFlight}
                    onChange={(e) => setScheduleDate(e.target.value)}
                    aria-label="Tanggal jadwal"
                    className="rounded-xl bg-[#FCFBF7] border border-[#D5CCB8] px-2.5 py-2 text-xs text-[#121224] focus:border-[#1D28F2] focus:ring-2 focus:ring-[#1D28F2]/15 focus:outline-none"
                  />
                )}
              </div>
            </div>

            <div className="space-y-3 pt-3 border-t border-[#DFD7C5]">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-[#121224]">
                    Target per Sumber
                  </label>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="number"
                      min={1}
                      max={500}
                      disabled={isSaving || inFlight}
                      value={targetPerChannel}
                      onChange={(e) =>
                        setTargetPerChannel(
                          Math.min(500, Math.max(1, Number(e.target.value) || 25))
                        )
                      }
                      aria-label="Target kutipan per sumber"
                      className="w-20 rounded-lg bg-[#FCFBF7] border border-[#D5CCB8] px-2.5 py-1.5 font-mono text-xs text-[#121224] focus:border-[#1D28F2] focus:outline-none"
                    />
                    <div className="flex flex-wrap items-center gap-1">
                      {TARGET_PRESETS.map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          disabled={isSaving || inFlight}
                          onClick={() => setTargetPerChannel(preset)}
                          className={`px-2 py-1 rounded-md border text-[11px] font-mono font-semibold cursor-pointer transition-colors ${
                            targetPerChannel === preset
                              ? 'bg-[#1D28F2] text-white border-[#1D28F2]'
                              : 'bg-[#F4EFE2] text-[#121224] border-[#DFD7C5] hover:bg-[#EFE9DA]'
                          }`}
                        >
                          {preset}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-[#121224]">
                    Batas Waktu per Sumber
                  </label>
                  <div className="flex flex-wrap items-center gap-1">
                    {TIMEOUT_PRESETS.map((sec) => (
                      <button
                        key={sec}
                        type="button"
                        disabled={isSaving || inFlight}
                        onClick={() => setTimeoutSeconds(sec)}
                        className={`px-2.5 py-1.5 rounded-md border text-[11px] font-semibold cursor-pointer transition-colors ${
                          timeoutSeconds === sec
                            ? 'bg-[#1D28F2] text-white border-[#1D28F2]'
                            : 'bg-[#F4EFE2] text-[#121224] border-[#DFD7C5] hover:bg-[#EFE9DA]'
                        }`}
                      >
                        {sec} detik
                      </button>
                    ))}
                  </div>
                </div>
              </div>
              <p className="text-[11px] text-[#5B5A6E]">
                Estimasi maksimal{' '}
                <strong className="text-[#121224]">
                  {formatMaxEstimate(activeSourcesCountForEstimate, timeoutSeconds)}
                </strong>{' '}
                untuk {activeSourcesCountForEstimate} sumber aktif.
              </p>
            </div>

            <div className="space-y-2 pt-3 border-t border-[#DFD7C5]">
              <label className="block text-xs font-semibold text-[#121224]">
                Sumber Data Aktif ({sources.length} dipilih)
              </label>
              <ChannelSelectorGuard
                selectedSources={sources}
                onChange={setSources}
                settings={settings}
                allowedSources={drawerAllowedSources}
                disabled={isSaving || inFlight}
                isScanning={running}
                onOpenSettings={() => {
                  onOpenSettings();
                  onClose();
                }}
              />
            </div>
          </section>

          {/* 2. Riwayat Penarikan Data */}
          <section className="rounded-xl bg-[#FCFBF7] border border-[#DFD7C5] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#121224] font-mono">
                2. Riwayat Penarikan Data
              </h3>
              <span className="inline-flex items-center gap-1 text-[11px] font-mono text-[#5B5A6E]">
                <Clock className="w-3 h-3" />
                <span>{formattedLastSync}</span>
              </span>
            </div>

            {reports.length === 0 ? (
              <p className="text-xs text-[#5B5A6E] py-2">
                Belum ada riwayat penarikan. Klik{' '}
                <strong>Simpan &amp; Tarik Data</strong> untuk melihat status
                tiap sumber.
              </p>
            ) : (
              <div className="divide-y divide-[#DFD7C5] rounded-xl border border-[#DFD7C5] bg-[#F4EFE2]/70 overflow-hidden">
                {reports.map((rep, idx) => {
                  const badge = getReportBadge(rep.status);
                  const isSystemEntry =
                    (rep.source as string) === 'system' ||
                    rep.channel === 'system';
                  const isFailedLike =
                    rep.status === 'error' ||
                    rep.status === 'timeout' ||
                    rep.status === 'session_expired' ||
                    rep.status === 'rate_limited' ||
                    rep.status === 'skipped_unauthenticated' ||
                    rep.status === 'cancelled';
                  const isRetryingThis = retryingSource === rep.source;
                  return (
                    <div
                      key={`${rep.source}-${idx}`}
                      className="px-3.5 py-2.5 flex items-start justify-between gap-3 text-xs"
                    >
                      <div className="flex items-start gap-2 min-w-0">
                        {isSystemEntry ? (
                          <Square className="w-3.5 h-3.5 text-[#991B1B] mt-0.5 shrink-0" />
                        ) : (
                          <SourceIcon
                            source={rep.source as SourcePlatform}
                            className="w-4 h-4 mt-0.5 shrink-0"
                          />
                        )}
                        <div className="min-w-0 space-y-0.5">
                          <p className="font-bold text-[#121224]">
                            {isSystemEntry ? 'Sistem' : rep.source}
                          </p>
                          <p className="text-[11.5px] text-[#5B5A6E] leading-snug">
                            {rep.message}
                          </p>
                          {!isSystemEntry &&
                            typeof rep.fetchedCount === 'number' &&
                            !rep.message.includes('Ditarik ') && (
                              <p className="font-mono text-[10.5px] text-[#4A4754]">
                                {formatScrapeBreakdown({
                                  fetchedCount: rep.fetchedCount,
                                  passedFilterCount:
                                    rep.passedFilterCount ?? rep.collectedCount,
                                  filteredOutCount: rep.filteredOutCount,
                                })}
                              </p>
                            )}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span
                          className={`px-2 py-0.5 rounded-full border text-[10px] font-bold shrink-0 ${badge.cls}`}
                        >
                          {badge.label}
                        </span>
                        {!isSystemEntry && onRetrySource && (
                          <button
                            type="button"
                            disabled={inFlight || retryingSource !== null}
                            onClick={async () => {
                              const targetSource = rep.source as SourcePlatform;
                              setRetryingSource(targetSource);
                              try {
                                await onRetrySource(keyword.id, targetSource);
                              } finally {
                                setRetryingSource(null);
                              }
                            }}
                            title={`Tarik ulang ${rep.source} saja`}
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10.5px] font-semibold cursor-pointer transition-colors disabled:opacity-50 ${
                              isFailedLike
                                ? 'bg-[#1D28F2]/10 border-[#1D28F2]/30 text-[#1D28F2] hover:bg-[#1D28F2]/20'
                                : 'bg-[#FCFBF7] border-[#DFD7C5] text-[#5B5A6E] hover:text-[#121224] hover:bg-[#EFE9DA]'
                            }`}
                          >
                            <RefreshCw
                              className={`w-2.5 h-2.5 ${
                                isRetryingThis ? 'animate-spin' : ''
                              }`}
                            />
                            <span>Coba Lagi</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {DATA_MODE === 'api' && (scrapeLogs.length > 0 || isLoadingLogs) && (
              <div className="pt-2 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-[#5B5A6E] font-mono">
                    Log Eksekusi Per Sumber
                  </p>
                  {scrapeLogs.length > 5 && (
                    <button
                      type="button"
                      onClick={() => setShowAllLogs((v) => !v)}
                      className="text-[11px] font-semibold text-[#1D28F2] hover:underline cursor-pointer"
                    >
                      {showAllLogs
                        ? 'Ringkas'
                        : `Lihat semua (${scrapeLogs.length})`}
                    </button>
                  )}
                </div>
                {isLoadingLogs && scrapeLogs.length === 0 ? (
                  <p className="text-[11px] text-[#5B5A6E]">
                    Memuat log eksekusi...
                  </p>
                ) : (
                  <div className="divide-y divide-[#DFD7C5] rounded-xl border border-[#DFD7C5] bg-[#FCFBF7] overflow-hidden">
                    {(showAllLogs ? scrapeLogs : scrapeLogs.slice(0, 5)).map(
                      (log) => {
                        const badge = getReportBadge(log.status);
                        const timeLabel = new Date(
                          log.startedAt
                        ).toLocaleString('id-ID', {
                          day: '2-digit',
                          month: 'short',
                          hour: '2-digit',
                          minute: '2-digit',
                        });
                        return (
                          <div
                            key={log.id}
                            className="px-3 py-2 flex items-start justify-between gap-2 text-[11px]"
                          >
                            <div className="min-w-0 space-y-0.5">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-bold text-[#121224]">
                                  {log.platform}
                                </span>
                                {log.accountLabel && (
                                  <span className="px-1.5 py-0.2 rounded bg-[#F4EFE2] border border-[#DFD7C5] text-[10px] font-medium text-[#4A4754]">
                                    {log.accountLabel}
                                  </span>
                                )}
                                <span className="font-mono text-[10px] text-[#5B5A6E]">
                                  {timeLabel}
                                </span>
                              </div>
                              <p className="text-[#5B5A6E] leading-snug line-clamp-2">
                                {log.message}
                              </p>
                            </div>
                            <div className="flex flex-col items-end gap-1 shrink-0">
                              <span
                                className={`px-2 py-0.5 rounded-full border text-[10px] font-bold ${badge.cls}`}
                              >
                                {badge.label}
                              </span>
                              <span className="font-mono text-[10px] text-[#5B5A6E]">
                                +{log.addedCount} / {log.collectedCount}
                              </span>
                            </div>
                          </div>
                        );
                      }
                    )}
                  </div>
                )}
              </div>
            )}

            {hasAuthIssueInReport && (
              <div className="pt-1 flex justify-end">
                <button
                  type="button"
                  onClick={() => {
                    onOpenSettings();
                    onClose();
                  }}
                  className="text-xs font-bold text-[#1D28F2] hover:underline cursor-pointer"
                >
                  Buka Pengaturan Sumber Data
                </button>
              </div>
            )}
          </section>
        </div>

        {/* Footer Actions */}
        <div className="px-5 py-4 border-t border-[#DFD7C5] bg-[#EFE9DA] space-y-3 shrink-0">
          <div className="flex flex-wrap items-center gap-3 text-xs text-[#121224]">
            <span className="font-semibold">Mode Penarikan Data:</span>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="radio"
                name="rescrape-mode"
                checked={!clearRaw}
                disabled={isSaving || inFlight}
                onChange={() => setClearRaw(false)}
                className="accent-[#1D28F2]"
              />
              <span>
                Tambahkan ke data yang ada{' '}
                <span className="text-[#5B5A6E] font-normal">
                  (menyimpan kutipan baru tanpa menghapus hasil sebelumnya)
                </span>
              </span>
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="radio"
                name="rescrape-mode"
                checked={clearRaw}
                disabled={isSaving || inFlight}
                onChange={() => setClearRaw(true)}
                className="accent-[#1D28F2]"
              />
              <span>
                Perbarui data belum dipilah (Raw){' '}
                <span className="text-[#5B5A6E] font-normal">
                  (mengganti kutipan Raw lama dengan hasil penarikan terbaru)
                </span>
              </span>
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2.5">
            {inFlight && onStopKeyword && (
              <button
                type="button"
                onClick={() => void onStopKeyword(keyword.id)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#FDF2F2] text-[#991B1B] border border-[#E5B8B8] hover:bg-[#FCE6E6] text-xs font-semibold cursor-pointer transition-colors"
              >
                <Square className="w-3 h-3 fill-current" />
                <span>{queued ? 'Batalkan Antrean' : 'Hentikan'}</span>
              </button>
            )}
            <button
              type="button"
              disabled={isSaving || !queryValidation.isValid}
              onClick={handleSaveOnly}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#FCFBF7] hover:bg-[#F4EFE2] border border-[#DFD7C5] hover:border-[#C7BDA8] text-xs font-semibold text-[#121224] cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            >
              <Save className="w-3.5 h-3.5" />
              <span>Simpan Perubahan</span>
            </button>
            <button
              type="button"
              disabled={
                isSaving ||
                inFlight ||
                sources.length === 0 ||
                !queryValidation.isValid
              }
              onClick={handleSaveAndSync}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#1D28F2] hover:bg-[#1520D6] text-xs font-semibold text-white cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            >
              {queued ? (
                <Clock className="w-3.5 h-3.5" aria-hidden="true" />
              ) : (
                <RefreshCw
                  className={`w-3.5 h-3.5 ${running || isSaving ? 'animate-spin' : ''}`}
                />
              )}
              <span>
                {running
                  ? 'Mengambil Data...'
                  : queued
                    ? 'Dalam Antrean...'
                    : isSaving
                      ? 'Memproses...'
                      : 'Simpan & Tarik Data'}
              </span>
            </button>
          </div>
        </div>
      </aside>
    </div>
  );
}
