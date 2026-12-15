'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  ChevronDown,
  Clock,
  Hash,
  Loader2,
  RefreshCw,
  Search,
  Square,
  Trash2,
} from 'lucide-react';
import {
  Finding,
  FindingStatus,
  KeywordEntry,
  MonitoredAccount,
  ResearchVersion,
  SourcePlatform,
  ThresholdConfig,
  WorkspaceSettings,
} from '@/types/problemhub';
import {
  buildAuthorFrequencyMap,
  calculateFindingScore,
  formatScrapeBreakdown,
  getChannelReadiness,
  normalizeKeywordScopeConfig,
} from '@signal/shared';
import { SourceIcon } from './SourceBadge';
import { DotMatrixPenguin } from './DotMatrixPenguin';
import { AnimatedNumber, Badge } from '@/components/ui';

interface KeywordTabProps {
  version: ResearchVersion;
  thresholdConfig: ThresholdConfig;
  monitoredAccounts: MonitoredAccount[];
  settings?: WorkspaceSettings;
  syncingKeywordIds?: Set<string>;
  keywordDeltas?: Record<string, number>;
  onOpenIntakeModal: () => void;
  onReScrapeKeyword: (keyword: KeywordEntry) => void;
  onStopKeyword?: (keywordId: string) => void;
  onDeleteKeyword: (keywordId: string) => void;
  onSelectKeywordDetail: (keywordId: string) => void;
  onSelectStatusFilter: (status: FindingStatus) => void;
}

function formatCooldownRemaining(cooldownUntil?: string | null): string | null {
  if (!cooldownUntil) return null;
  const targetMs = Date.parse(cooldownUntil);
  if (!Number.isFinite(targetMs)) return null;
  const diffMs = targetMs - Date.now();
  if (diffMs <= 0) return null;
  const totalMins = Math.max(1, Math.ceil(diffMs / 60_000));
  if (totalMins < 60) return `${totalMins} mnt`;
  const hours = Math.floor(totalMins / 60);
  const mins = totalMins % 60;
  return mins > 0 ? `${hours} jam ${mins} mnt` : `${hours} jam`;
}

function getChannelScanTooltip(
  src: string,
  ready: boolean,
  reason: string,
  isRunning: boolean,
  badgeLabel: string,
  cooldownUntil?: string | null
): string {
  const remaining = formatCooldownRemaining(cooldownUntil);
  if (!isRunning) {
    if (reason === 'rate_limited') {
      return `${src} · Jeda Rate-Limit${remaining ? ` (~${remaining} lagi)` : ''}`;
    }
    return `${src} · ${badgeLabel}`;
  }
  if (!ready) {
    if (reason === 'disabled') {
      return `${src} · Nonaktif di pengaturan (akan dilewati)`;
    }
    if (reason === 'rate_limited') {
      return `${src} · Sedang jeda rate-limit (dilewati sementara)`;
    }
    return `${src} · Belum terhubung (akan dilewati)`;
  }
  if (src === 'Play Store') return 'Play Store · Sedang memindai ulasan';
  if (src === 'Jurnal (OpenAlex)') {
    return 'Jurnal (OpenAlex) · Sedang memindai publikasi';
  }
  return `${src} · Sedang memindai postingan`;
}

export function KeywordTab({
  version,
  thresholdConfig,
  monitoredAccounts,
  settings,
  syncingKeywordIds = new Set(),
  keywordDeltas = {},
  onOpenIntakeModal,
  onReScrapeKeyword,
  onStopKeyword,
  onDeleteKeyword,
  onSelectKeywordDetail,
  onSelectStatusFilter,
}: KeywordTabProps) {
  const [hoveredSegment, setHoveredSegment] = useState<FindingStatus | null>(
    null
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [channelFilter, setChannelFilter] = useState<'All' | Finding['source']>(
    'All'
  );
  const [quickFilter, setQuickFilter] = useState<'all' | 'scheduled' | 'has_raw'>('all');
  const [clickRipples, setClickRipples] = useState<
    Array<{ id: number; keywordId: string; x: number; y: number }>
  >([]);
  const [liveDeltas, setLiveDeltas] = useState<Record<string, number>>({});
  const [stageTick, setStageTick] = useState(0);

  const prevTotalScrapedRef = useRef<Record<string, number>>({});
  const wasRunningRef = useRef<Set<string>>(new Set());
  const rippleTimersRef = useRef<number[]>([]);
  const deltaTimersRef = useRef<Record<string, number>>({});

  const findings = version.findings;
  const keywords = version.keywords || [];

  const isRowRunningState = (kw: KeywordEntry) =>
    kw.syncStatus === 'running' ||
    (syncingKeywordIds.has(kw.id) && kw.syncStatus !== 'queued');

  const isRowQueuedState = (kw: KeywordEntry) => kw.syncStatus === 'queued';

  const runningSyncCount = useMemo(
    () => keywords.filter((kw) => isRowRunningState(kw)).length,
    [keywords, syncingKeywordIds]
  );

  const queuedSyncCount = useMemo(
    () => keywords.filter((kw) => isRowQueuedState(kw)).length,
    [keywords]
  );

  const hasRunningKeyword = runningSyncCount > 0;

  const queuedPositionMap = useMemo(() => {
    const queued = keywords
      .map((kw, index) => ({ kw, index }))
      .filter(({ kw }) => kw.syncStatus === 'queued')
      .sort((a, b) => {
        const aTime = a.kw.syncStartedAt
          ? Date.parse(a.kw.syncStartedAt)
          : NaN;
        const bTime = b.kw.syncStartedAt
          ? Date.parse(b.kw.syncStartedAt)
          : NaN;
        if (Number.isFinite(aTime) && Number.isFinite(bTime) && aTime !== bTime) {
          return aTime - bTime;
        }
        const aCreated = a.kw.createdAt ? Date.parse(a.kw.createdAt) : NaN;
        const bCreated = b.kw.createdAt ? Date.parse(b.kw.createdAt) : NaN;
        if (
          Number.isFinite(aCreated) &&
          Number.isFinite(bCreated) &&
          aCreated !== bCreated
        ) {
          return aCreated - bCreated;
        }
        return a.index - b.index;
      });
    const map = new Map<string, { position: number; total: number }>();
    queued.forEach(({ kw }, idx) => {
      map.set(kw.id, { position: idx + 1, total: queued.length });
    });
    return map;
  }, [keywords]);

  useEffect(() => {
    if (!hasRunningKeyword) {
      setStageTick(0);
      return;
    }
    const timer = window.setInterval(() => {
      setStageTick((prev) => (prev + 1) % 4);
    }, 2500);
    return () => window.clearInterval(timer);
  }, [hasRunningKeyword]);

  useEffect(() => {
    for (const kw of keywords) {
      const prevTotal = prevTotalScrapedRef.current[kw.id];
      const isRunning = isRowRunningState(kw);
      const trackedRunning = isRunning || wasRunningRef.current.has(kw.id);

      if (prevTotal !== undefined && kw.totalScraped > prevTotal && trackedRunning) {
        const diff = kw.totalScraped - prevTotal;
        setLiveDeltas((prev) => ({ ...prev, [kw.id]: diff }));
        if (deltaTimersRef.current[kw.id]) {
          window.clearTimeout(deltaTimersRef.current[kw.id]);
        }
        deltaTimersRef.current[kw.id] = window.setTimeout(() => {
          setLiveDeltas((prev) => {
            const copy = { ...prev };
            delete copy[kw.id];
            return copy;
          });
          delete deltaTimersRef.current[kw.id];
        }, 3000);
      }

      prevTotalScrapedRef.current[kw.id] = kw.totalScraped;
      if (isRunning) {
        wasRunningRef.current.add(kw.id);
      } else {
        wasRunningRef.current.delete(kw.id);
      }
    }
  }, [keywords, syncingKeywordIds]);

  useEffect(() => {
    return () => {
      for (const id of rippleTimersRef.current) {
        window.clearTimeout(id);
      }
      for (const timer of Object.values(deltaTimersRef.current)) {
        window.clearTimeout(timer);
      }
    };
  }, []);

  const handleRowClick = (
    e: React.MouseEvent<HTMLDivElement>,
    keywordId: string
  ) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const hasCoords = e.clientX !== 0 || e.clientY !== 0;
    const x = hasCoords ? e.clientX - rect.left : rect.width / 2;
    const y = hasCoords ? e.clientY - rect.top : rect.height / 2;
    const rippleId = Date.now() + Math.random();

    setClickRipples((prev) => [...prev, { id: rippleId, keywordId, x, y }]);

    const clearRippleTimer = window.setTimeout(() => {
      setClickRipples((prev) => prev.filter((r) => r.id !== rippleId));
    }, 560);
    rippleTimersRef.current.push(clearRippleTimer);

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (prefersReducedMotion) {
      onSelectKeywordDetail(keywordId);
      return;
    }

    const openTimer = window.setTimeout(() => {
      onSelectKeywordDetail(keywordId);
    }, 160);
    rippleTimersRef.current.push(openTimer);
  };
  const monitoredHandles = monitoredAccounts.map((a) => a.handle);
  const authorFreqMap = useMemo(
    () => buildAuthorFrequencyMap(findings),
    [findings]
  );

  // Accurate Data Math: Temuan Valid ONLY counts pain_point + workaround + positive (NEVER Raw)
  const totalRaw = findings.length;
  const painCount = findings.filter((f) => f.status === 'Pain Point').length;
  const workCount = findings.filter((f) => f.status === 'Workaround').length;
  const posCount = findings.filter((f) => f.status === 'Positif / Delighter').length;
  const rawCount = findings.filter((f) => f.status === 'Raw / Perlu Triage').length;
  const noiseCount = findings.filter((f) => f.status === 'Noise / Archived').length;
  const validCount = painCount + workCount + posCount;

  // 5-segment percentages summing to exact 100%
  const segments = useMemo(() => {
    if (totalRaw === 0) {
      return { pain: 0, work: 0, pos: 0, raw: 0, noise: 0 };
    }
    const rawPcts = [
      { key: 'pain', val: (painCount / totalRaw) * 100 },
      { key: 'work', val: (workCount / totalRaw) * 100 },
      { key: 'pos', val: (posCount / totalRaw) * 100 },
      { key: 'raw', val: (rawCount / totalRaw) * 100 },
      { key: 'noise', val: (noiseCount / totalRaw) * 100 },
    ];
    const floored = rawPcts.map((item) => ({
      key: item.key,
      floor: Math.floor(item.val),
      rem: item.val - Math.floor(item.val),
    }));
    let diff = 100 - floored.reduce((s, x) => s + x.floor, 0);
    const byRem = [...floored].sort((a, b) => b.rem - a.rem);
    for (let i = 0; i < diff; i++) {
      byRem[i % byRem.length].floor += 1;
    }
    const map = Object.fromEntries(floored.map((x) => [x.key, x.floor]));
    return {
      pain: map.pain,
      work: map.work,
      pos: map.pos,
      raw: map.raw,
      noise: map.noise,
    };
  }, [totalRaw, painCount, workCount, posCount, rawCount, noiseCount]);

  const filteredKeywords = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    return keywords.filter((kw) => {
      const kwFindings = findings.filter((f) => f.keywordId === kw.id);
      const hasRaw = kwFindings.some((f) => f.status === 'Raw / Perlu Triage');
      const matchesSearch =
        !q ||
        kw.query.toLowerCase().includes(q) ||
        kw.sources.some((s) => s.toLowerCase().includes(q));
      const matchesFilter =
        quickFilter === 'all' ||
        (quickFilter === 'scheduled' && Boolean(kw.schedule?.enabled)) ||
        (quickFilter === 'has_raw' && hasRaw);
      const matchesChannel =
        channelFilter === 'All' || kw.sources.includes(channelFilter);
      return matchesSearch && matchesFilter && matchesChannel;
    });
  }, [keywords, findings, searchQuery, quickFilter, channelFilter]);

  const activeSyncCount = runningSyncCount + queuedSyncCount;

  const hasKeywords = keywords.length > 0;

  return (
    <div className="h-full overflow-y-auto p-6 space-y-5 bg-[#F4EFE2]">
      {/* Compact Summary Strip (hidden until at least 1 keyword exists) */}
      {hasKeywords && (
        <div className="rounded-xl border border-[#DFD7C5] bg-[#FCFBF7] p-5 shadow-[0_2px_12px_rgba(18,18,36,0.04)] space-y-4">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 divide-y sm:divide-y-0 sm:divide-x divide-dotted divide-[#D5CCB8]">
          <div className="px-2 space-y-1.5">
            <span className="block font-mono text-[10.5px] font-semibold uppercase tracking-[0.1em] text-[#5B5A6E]">
              Keyword Aktif
            </span>
            <span className="dotf block text-[34px] leading-none text-[#1D28F2] tabular-nums">
              <AnimatedNumber value={keywords.length} />
            </span>
          </div>
          <div className="relative px-2 space-y-1.5">
            <span className="block font-mono text-[10.5px] font-semibold uppercase tracking-[0.1em] text-[#5B5A6E]">
              Total Mentah
            </span>
            <span className="dotf block text-[34px] leading-none text-[#1D28F2] tabular-nums">
              <AnimatedNumber value={totalRaw} />
            </span>
          </div>
          <button
            type="button"
            onClick={() => onSelectStatusFilter('Raw / Perlu Triage')}
            className="relative px-2 text-left hover:bg-[#F4EFE2] rounded-xl transition-colors cursor-pointer space-y-1.5"
            title="Klik untuk mulai pilah temuan mentah"
          >
            <span className="flex items-center gap-1.5 font-mono text-[10.5px] font-semibold uppercase tracking-[0.1em] text-[#5B5A6E]">
              <span>Perlu Label Sentimen</span>
              {rawCount > 0 && (
                <span
                  aria-hidden="true"
                  className="inline-flex rounded-full h-2 w-2 bg-amber-500"
                />
              )}
            </span>
            <span className="dotf block text-[34px] leading-none text-[#1D28F2] tabular-nums">
              <AnimatedNumber value={rawCount} />
            </span>
          </button>
          <div className="relative px-2 space-y-1.5">
            <span className="block font-mono text-[10.5px] font-semibold uppercase tracking-[0.1em] text-[#5B5A6E]">
              Temuan Valid
            </span>
            <span className="dotf block text-[34px] leading-none text-[#1D28F2] tabular-nums">
              <AnimatedNumber value={validCount} />
            </span>
          </div>
        </div>

        {/* Interactive 5-Segment 100% Breakdown Bar */}
        <div className="relative space-y-2 pt-2 border-t border-[#DFD7C5]">
          <div className="w-full h-3 rounded-full bg-[#EAE5D6] overflow-hidden flex">
            {(
              [
                {
                  status: 'Pain Point' as FindingStatus,
                  label: 'Pain Point',
                  pct: segments.pain,
                  count: painCount,
                  cls: 'bg-rose-500',
                },
                {
                  status: 'Workaround' as FindingStatus,
                  label: 'Workaround',
                  pct: segments.work,
                  count: workCount,
                  cls: 'bg-amber-400',
                },
                {
                  status: 'Positif / Delighter' as FindingStatus,
                  label: 'Positif',
                  pct: segments.pos,
                  count: posCount,
                  cls: 'bg-emerald-500',
                },
                {
                  status: 'Raw / Perlu Triage' as FindingStatus,
                  label: 'Perlu Label Sentimen',
                  pct: segments.raw,
                  count: rawCount,
                  cls: 'bg-zinc-400',
                },
                {
                  status: 'Noise / Archived' as FindingStatus,
                  label: 'Diarsipkan',
                  pct: segments.noise,
                  count: noiseCount,
                  cls: 'bg-zinc-200',
                },
              ] as const
            ).map((seg) => {
              if (seg.pct <= 0) return null;
              const isDimmed =
                hoveredSegment !== null && hoveredSegment !== seg.status;
              const isHovered = hoveredSegment === seg.status;
              return (
                <motion.button
                  key={seg.status}
                  type="button"
                  onClick={() => onSelectStatusFilter(seg.status)}
                  onMouseEnter={() => setHoveredSegment(seg.status)}
                  onMouseLeave={() => setHoveredSegment(null)}
                  initial={false}
                  animate={{
                    width: `${seg.pct}%`,
                    opacity: isDimmed ? 0.45 : 1,
                    scaleY: isHovered ? 1.15 : 1,
                  }}
                  transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
                  className={`h-full ${seg.cls} cursor-pointer focus:outline-none`}
                  aria-label={`${seg.label}: ${seg.count} temuan (${seg.pct}%)`}
                />
              );
            })}
          </div>

          {/* Floating Storytelling Tooltip */}
          <AnimatePresence>
            {hoveredSegment && (
              <motion.div
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 2 }}
                transition={{ duration: 0.15 }}
                className="text-[11px] font-medium text-[#121224] bg-[#EFE9DA] border border-[#DFD7C5] rounded-lg px-2.5 py-1 inline-flex items-center gap-1.5"
              >
                {(() => {
                  const map: Record<
                    FindingStatus,
                    { label: string; count: number; pct: number }
                  > = {
                    'Pain Point': {
                      label: 'Pain Point',
                      count: painCount,
                      pct: segments.pain,
                    },
                    Workaround: {
                      label: 'Workaround',
                      count: workCount,
                      pct: segments.work,
                    },
                    'Positif / Delighter': {
                      label: 'Positif',
                      count: posCount,
                      pct: segments.pos,
                    },
                    'Raw / Perlu Triage': {
                      label: 'Perlu Label Sentimen',
                      count: rawCount,
                      pct: segments.raw,
                    },
                    'Noise / Archived': {
                      label: 'Diarsipkan',
                      count: noiseCount,
                      pct: segments.noise,
                    },
                  };
                  const info = map[hoveredSegment];
                  return (
                    <>
                      <span className="font-semibold">{info.label}</span>
                      <span>·</span>
                      <span className="font-mono">
                        {info.count} temuan ({info.pct}%)
                      </span>
                      <span className="text-[#5B5A6E]">
                        · Klik untuk melihat daftarnya
                      </span>
                    </>
                  );
                })()}
              </motion.div>
            )}
          </AnimatePresence>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#5B5A6E]">
            <div className="flex flex-wrap items-center gap-3">
              {(
                [
                  {
                    status: 'Pain Point' as FindingStatus,
                    label: 'Pain Point',
                    pct: segments.pain,
                    count: painCount,
                    dot: 'bg-rose-500',
                  },
                  {
                    status: 'Workaround' as FindingStatus,
                    label: 'Workaround',
                    pct: segments.work,
                    count: workCount,
                    dot: 'bg-amber-400',
                  },
                  {
                    status: 'Positif / Delighter' as FindingStatus,
                    label: 'Positif',
                    pct: segments.pos,
                    count: posCount,
                    dot: 'bg-emerald-500',
                  },
                  {
                    status: 'Raw / Perlu Triage' as FindingStatus,
                    label: 'Perlu Label',
                    pct: segments.raw,
                    count: rawCount,
                    dot: 'bg-zinc-400',
                  },
                  {
                    status: 'Noise / Archived' as FindingStatus,
                    label: 'Diarsipkan',
                    pct: segments.noise,
                    count: noiseCount,
                    dot: 'bg-zinc-200',
                  },
                ] as const
              ).map((leg) => (
                <button
                  key={leg.status}
                  type="button"
                  onClick={() => onSelectStatusFilter(leg.status)}
                  onMouseEnter={() => setHoveredSegment(leg.status)}
                  onMouseLeave={() => setHoveredSegment(null)}
                  className={`inline-flex items-center gap-1.5 transition-opacity cursor-pointer hover:text-[#121224] ${
                    hoveredSegment && hoveredSegment !== leg.status
                      ? 'opacity-45'
                      : 'opacity-100'
                  }`}
                >
                  <span className={`w-2 h-2 rounded-full ${leg.dot}`} />
                  <span>
                    {leg.label} {leg.pct}% ({leg.count})
                  </span>
                </button>
              ))}
            </div>
            <span className="font-mono text-[10.5px] text-[#5B5A6E]">
              Total: {totalRaw > 0 ? '100%' : '0%'}
            </span>
          </div>
        </div>
        </div>
      )}

      {/* Actionable Keyword List */}
      <div className="rounded-xl border border-[#DFD7C5] bg-[#FCFBF7] shadow-[0_2px_10px_rgba(18,18,36,0.04)] overflow-visible">
        {/* Search & Quick Filter Toolbar (hidden while empty) */}
        {hasKeywords && (
          <div className="relative px-4 py-3 border-b border-[#DFD7C5] flex flex-wrap items-center justify-between gap-3 bg-[#EFE9DA]/60">
            <div className="flex flex-wrap items-center gap-2">
              <Hash className="w-4 h-4 text-[#5B5A6E] shrink-0" />
              <h3 className="text-sm font-semibold text-[#121224]">
                Daftar Keyword Riset ({filteredKeywords.length})
              </h3>
              {activeSyncCount > 0 && (
                <span
                  className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full border text-[11px] font-semibold ${
                    runningSyncCount > 0
                      ? 'bg-[#EEF0FF] border-[#CFD6FF] text-[#1D28F2]'
                      : 'bg-[#F4EFE2] border-[#D5CCB8] text-[#5B5A6E]'
                  }`}
                >
                  {runningSyncCount > 0 ? (
                    <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                  ) : (
                    <Clock className="w-3 h-3" aria-hidden="true" />
                  )}
                  <span>
                    {runningSyncCount > 0 && queuedSyncCount > 0
                      ? `Menarik ${runningSyncCount} aktif · ${queuedSyncCount} antrean`
                      : runningSyncCount > 0
                        ? `Menarik ${runningSyncCount} keyword...`
                        : `${queuedSyncCount} keyword dalam antrean`}
                  </span>
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#5B5A6E] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Cari keyword..."
                  className="w-44 bg-[#FCFBF7] border border-[#D5CCB8] rounded-lg pl-8 pr-2.5 py-1.5 text-xs text-[#121224] placeholder:text-[#5B5A6E] focus:border-[#1D28F2] focus:ring-2 focus:ring-[#1D28F2]/15 focus:outline-none transition-all"
                />
              </div>

              <div className="relative">
                <select
                  value={channelFilter}
                  onChange={(e) =>
                    setChannelFilter(e.target.value as 'All' | Finding['source'])
                  }
                  aria-label="Filter sumber data keyword"
                  className="appearance-none bg-[#FCFBF7] border border-[#D5CCB8] rounded-lg pl-2.5 pr-9 py-1.5 text-xs font-medium text-[#121224] focus:border-[#1D28F2] focus:ring-2 focus:ring-[#1D28F2]/15 focus:outline-none cursor-pointer"
                >
                  <option value="All">Semua Sumber</option>
                  <option value="X / Twitter">X / Twitter</option>
                  <option value="Instagram">Instagram</option>
                  <option value="TikTok">TikTok</option>
                  <option value="Threads">Threads</option>
                  <option value="Facebook">Facebook</option>
                  <option value="Play Store">Play Store</option>
                  <option value="Jurnal (OpenAlex)">Jurnal (OpenAlex)</option>
                </select>
                <ChevronDown
                  aria-hidden="true"
                  className="w-4 h-4 pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[#6B645C]"
                />
              </div>

              <div className="inline-flex rounded-lg bg-[#F4EFE2] border border-[#CFC6B2] p-0.5 text-xs">
                {(
                  [
                    { id: 'all', label: 'Semua' },
                    { id: 'scheduled', label: 'Terjadwal' },
                    { id: 'has_raw', label: 'Ada Raw' },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setQuickFilter(f.id)}
                    className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                      quickFilter === f.id
                        ? 'bg-[#EEF0FF] text-[#1D28F2] border border-[#CFD6FF] font-semibold'
                        : 'text-[#4A4754] border border-transparent hover:bg-[#F4EFE2] hover:text-[#121224]'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {hasKeywords && hasRunningKeyword && (
          <div
            aria-hidden="true"
            className="h-[2px] w-full bg-[#1D28F2]/15 overflow-hidden"
          >
            <div className="h-full w-2/5 rounded-full bg-[#1D28F2] animate-signal-indeterminate" />
          </div>
        )}

        {/* List Rows */}
        {filteredKeywords.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <div className="flex justify-center">
              <DotMatrixPenguin mode="outline" size={76} />
            </div>
            <p className="text-sm font-semibold text-[#121224]">
              {keywords.length === 0
                ? `Belum ada keyword pada versi ${version.label}`
                : 'Tidak ada keyword yang cocok dengan filter'}
            </p>
            {keywords.length === 0 && (
              <button
                type="button"
                data-tour="keyword-primary-action"
                onClick={onOpenIntakeModal}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#1D28F2] hover:bg-[#1520D6] text-white text-xs font-semibold cursor-pointer transition-colors"
              >
                + Tambah Keyword Pertama
              </button>
            )}
          </div>
        ) : (
          <div className="divide-y divide-[#DFD7C5]">
            {filteredKeywords.map((kw) => {
              const kwFindings: Finding[] = findings.filter(
                (f) => f.keywordId === kw.id
              );
              const kwPain = kwFindings.filter(
                (f) => f.status === 'Pain Point'
              ).length;
              const kwWork = kwFindings.filter(
                (f) => f.status === 'Workaround'
              ).length;
              const kwPos = kwFindings.filter(
                (f) => f.status === 'Positif / Delighter'
              ).length;
              const kwRaw = kwFindings.filter(
                (f) => f.status === 'Raw / Perlu Triage'
              ).length;
              const kwValidCount = kwPain + kwWork + kwPos;
              const kwMentions = kwFindings.filter(
                (f) =>
                  f.status !== 'Noise / Archived' &&
                  calculateFindingScore(
                    f,
                    thresholdConfig,
                    monitoredHandles,
                    authorFreqMap
                  ).isMentionCollection
              ).length;

              const isRowSyncing = isRowRunningState(kw);
              const isRowQueued = isRowQueuedState(kw);
              const isRowInFlight = isRowSyncing || isRowQueued;
              const queueInfo = isRowQueued
                ? queuedPositionMap.get(kw.id)
                : undefined;
              const hasSyncError = kw.syncStatus === 'error' && !isRowInFlight;
              const deltaCount =
                liveDeltas[kw.id] || keywordDeltas[kw.id] || 0;
              const rowRipples = clickRipples.filter(
                (r) => r.keywordId === kw.id
              );
              const validRatio =
                kwFindings.length > 0
                  ? Math.round((kwValidCount / kwFindings.length) * 100)
                  : 0;

              return (
                <div
                  key={kw.id}
                  onClick={(e) => handleRowClick(e, kw.id)}
                  className={`relative px-4 py-3.5 transition-colors duration-150 cursor-pointer grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_auto] lg:grid-cols-[minmax(0,1fr)_255px_auto] gap-3 items-center ${
                    isRowSyncing
                      ? 'border-l-2 border-l-[#1D28F2] bg-[#FAF9FF]'
                      : isRowQueued
                        ? 'border-l-2 border-l-[#C7BDA8] bg-[#FAF8F2]'
                        : 'hover:bg-[#F4EFE2]'
                  }`}
                >
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 overflow-hidden"
                  >
                    {rowRipples.map((r) => (
                      <span
                        key={r.id}
                        style={{ left: r.x, top: r.y }}
                        className="absolute w-24 h-24 rounded-full bg-[#DCDBFF] animate-signal-click-ripple"
                      />
                    ))}
                  </div>

                  {/* Left: Query, Operator, Sources, Schedule */}
                  <div className="relative z-[1] space-y-1.5 min-w-0 md:col-span-2 lg:col-span-1">
                    <div className="flex items-center gap-2 min-w-0 flex-nowrap">
                      <span className="shrink-0 px-1.5 py-0.5 rounded-md bg-[#EAE5D6] text-zinc-700 font-mono text-[10px] font-semibold">
                        {kw.operator || 'QUERY'}
                      </span>
                      <span className="font-mono text-[13px] font-semibold text-[#121224] truncate min-w-0">
                        {kw.query}
                      </span>
                      {isRowSyncing && (() => {
                        const readySources = kw.sources.filter(
                          (src) =>
                            getChannelReadiness(src as SourcePlatform, settings)
                              .ready
                        );
                        const isPlayStoreOnly =
                          readySources.length === 1 &&
                          readySources[0] === 'Play Store';
                        const stages = [
                          'Menghubungkan…',
                          isPlayStoreOnly
                            ? 'Memindai ulasan…'
                            : 'Memindai kanal…',
                          'Menyaring data…',
                          'Menghitung skor…',
                        ];
                        const currentStage = stages[stageTick % stages.length];
                        return (
                          <div className="inline-flex items-center gap-2 min-w-0 flex-nowrap shrink-0 max-w-[290px]">
                            <span className="shrink-0 whitespace-nowrap inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full font-mono text-[10px] font-semibold bg-[#FCFBF7] text-[#1D28F2] border border-[#1D28F2]/30">
                              <Loader2
                                className="w-3 h-3 animate-spin shrink-0"
                                aria-hidden="true"
                              />
                              <span>Mengambil Data...</span>
                            </span>
                            <span className="text-[11px] font-medium text-[#1D28F2]/85 truncate min-w-0">
                              {currentStage}
                            </span>
                          </div>
                        );
                      })()}
                      {isRowQueued && (() => {
                        const pos = queueInfo?.position ?? 1;
                        const total = queueInfo?.total ?? 1;
                        const queueLabel =
                          total > 1
                            ? `Dalam Antrean · #${pos}/${total}`
                            : `Dalam Antrean · #${pos}`;
                        return (
                          <span
                            title={`Menunggu giliran di antrean penarikan data (urutan #${pos}). Akan diproses otomatis setelah keyword aktif selesai.`}
                            className="shrink-0 whitespace-nowrap inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full font-mono text-[10px] font-semibold bg-[#F4EFE2] text-[#5B5A6E] border border-[#D5CCB8]"
                          >
                            <Clock
                              className="w-3 h-3 text-[#6B645C] shrink-0"
                              aria-hidden="true"
                            />
                            <span>{queueLabel}</span>
                          </span>
                        );
                      })()}
                      {hasSyncError && (
                        <Badge
                          variant="warning"
                          className="shrink-0 font-mono text-[10px] whitespace-nowrap"
                        >
                          Perlu Tinjauan
                        </Badge>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#5B5A6E]">
                      <span>{kw.createdAt}</span>
                      <span>·</span>
                      <div
                        className={`inline-flex items-center gap-1.5 ${
                          isRowSyncing ? 'animate-pulse' : ''
                        }`}
                      >
                        {kw.sources.map((src, idx) => {
                          const readiness = getChannelReadiness(
                            src as SourcePlatform,
                            settings
                          );
                          const tooltipText = getChannelScanTooltip(
                            src,
                            readiness.ready,
                            readiness.reason,
                            isRowSyncing,
                            readiness.badgeLabel,
                            readiness.cooldownUntil
                          );
                          return (
                            <span
                              key={src}
                              title={tooltipText}
                              className="relative group/ch inline-flex items-center"
                            >
                              <span
                                style={
                                  isRowSyncing && readiness.ready
                                    ? { animationDelay: `${idx * 150}ms` }
                                    : undefined
                                }
                                className={`inline-flex items-center justify-center rounded-md p-0.5 transition-opacity ${
                                  isRowSyncing && readiness.ready
                                    ? 'animate-signal-channel-wave bg-[#EEF0FF] ring-1 ring-[#1D28F2]/25'
                                    : !readiness.ready
                                    ? 'opacity-50 grayscale-[35%]'
                                    : ''
                                }`}
                              >
                                <SourceIcon
                                  source={src as Finding['source']}
                                  className="w-3.5 h-3.5"
                                />
                              </span>
                              <span
                                role="tooltip"
                                className="pointer-events-none opacity-0 group-hover/ch:opacity-100 transition-opacity duration-150 absolute bottom-full left-1/2 -translate-x-1/2 mb-1.5 z-20 whitespace-nowrap rounded-lg bg-[#FCFBF7] text-[#121224] border border-[#DFD7C5] shadow-[0_6px_16px_rgba(18,18,36,0.12)] px-2 py-1 text-[10.5px] font-medium"
                              >
                                {tooltipText}
                              </span>
                            </span>
                          );
                        })}
                      </div>
                      {(() => {
                        const checkedChannels = Array.from(
                          new Set(
                            (kw.sources || []).filter((s) =>
                              [
                                'X / Twitter',
                                'Instagram',
                                'TikTok',
                                'Threads',
                                'Facebook',
                              ].includes(s)
                            )
                          )
                        );
                        const channelStates = checkedChannels.map((src) => ({
                          source: src,
                          readiness: getChannelReadiness(
                            src as SourcePlatform,
                            settings
                          ),
                        }));
                        const unauthenticatedSocials = channelStates
                          .filter((c) => c.readiness.reason === 'unauthenticated')
                          .map((c) => c.source);
                        const rateLimitedSocials = channelStates.filter(
                          (c) => c.readiness.reason === 'rate_limited'
                        );
                        if (
                          unauthenticatedSocials.length === 0 &&
                          rateLimitedSocials.length === 0
                        ) {
                          return null;
                        }
                        const unauthLabel =
                          unauthenticatedSocials.length === 1
                            ? `Akun ${unauthenticatedSocials[0]} belum terhubung`
                            : `Akun medsos belum terhubung (${unauthenticatedSocials.length})`;
                        const singleRateLimited = rateLimitedSocials[0];
                        const singleRemaining = singleRateLimited
                          ? formatCooldownRemaining(
                              singleRateLimited.readiness.cooldownUntil
                            )
                          : null;
                        const rateLimitedLabel =
                          rateLimitedSocials.length === 1
                            ? `Akun ${singleRateLimited.source} jeda rate-limit${
                                singleRemaining ? ` (${singleRemaining})` : ''
                              }`
                            : `Akun medsos jeda rate-limit (${rateLimitedSocials.length})`;
                        return (
                          <>
                            {rateLimitedSocials.length > 0 && (
                              <span
                                title={`Akun ${rateLimitedSocials
                                  .map((c) => c.source)
                                  .join(
                                    ', '
                                  )} tetap terhubung, namun sedang terkena jeda rate-limit sementara. Penarikan otomatis dilanjutkan setelah cooldown berakhir.`}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-sky-50 text-sky-800 border border-sky-200 text-[10.5px] font-medium"
                              >
                                <Clock
                                  className="w-3 h-3 text-sky-600 shrink-0"
                                  aria-hidden="true"
                                />
                                <span>{rateLimitedLabel}</span>
                              </span>
                            )}
                            {unauthenticatedSocials.length > 0 && (
                              <span
                                title={`Hubungkan akun di Pengaturan > Sumber Data (${unauthenticatedSocials.join(', ')}) agar penarikan medsos menghasilkan data.`}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-50 text-amber-800 border border-amber-200 text-[10.5px] font-medium"
                              >
                                <AlertTriangle
                                  className="w-3 h-3 text-amber-600 shrink-0"
                                  aria-hidden="true"
                                />
                                <span>{unauthLabel}</span>
                              </span>
                            )}
                          </>
                        );
                      })()}
                      {!isRowSyncing &&
                        Array.isArray(kw.lastSyncReport) &&
                        (() => {
                          const syncedWithCounts = kw.lastSyncReport.filter(
                            (r) =>
                              (r.source as string) !== 'system' &&
                              typeof r.fetchedCount === 'number'
                          );
                          if (syncedWithCounts.length === 0) return null;
                          const totalFetched = syncedWithCounts.reduce(
                            (acc, r) => acc + (r.fetchedCount ?? 0),
                            0
                          );
                          const totalPassed = syncedWithCounts.reduce(
                            (acc, r) =>
                              acc + (r.passedFilterCount ?? r.collectedCount ?? 0),
                            0
                          );
                          const totalFiltered = syncedWithCounts.reduce(
                            (acc, r) => acc + (r.filteredOutCount ?? 0),
                            0
                          );
                          const summaryText = formatScrapeBreakdown({
                            fetchedCount: totalFetched,
                            passedFilterCount: totalPassed,
                            filteredOutCount: totalFiltered,
                          });
                          if (!summaryText) return null;
                          return (
                            <span
                              title={syncedWithCounts
                                .map((r) => {
                                  const b = formatScrapeBreakdown({
                                    fetchedCount: r.fetchedCount,
                                    passedFilterCount:
                                      r.passedFilterCount ?? r.collectedCount,
                                    filteredOutCount: r.filteredOutCount,
                                  });
                                  return `${r.source}: ${b || r.message}`;
                                })
                                .join('\n')}
                              className="inline-flex items-center px-2 py-0.5 rounded-md bg-[#FCFBF7] text-[#5B5A6E] border border-[#DFD7C5] font-mono text-[10px] font-medium"
                            >
                              {summaryText}
                            </span>
                          );
                        })()}
                      {kw.schedule?.enabled && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-50 text-amber-800 border border-amber-200 text-[10.5px] font-medium">
                          <CalendarClock className="w-3 h-3" />
                          {kw.schedule.frequency} · {kw.schedule.time}
                        </span>
                      )}
                      {(() => {
                        const scope = normalizeKeywordScopeConfig({
                          scopeType: kw.scopeType,
                          targetAccounts: kw.targetAccounts,
                          postUrls: kw.postUrls,
                          maxRating: kw.maxRating,
                          dateRangeDays: kw.dateRangeDays,
                          excludeKeywords: kw.excludeKeywords,
                          keywordFilter: kw.keywordFilter,
                        });
                        const normalizeChannelKey = (
                          raw: string | undefined
                        ): string => {
                          const v = (raw || '').trim().toLowerCase();
                          if (
                            v === 'twitter' ||
                            v === 'x' ||
                            v === 'x / twitter'
                          ) {
                            return 'x / twitter';
                          }
                          if (
                            v === 'playstore' ||
                            v === 'play store' ||
                            v === 'google play store'
                          ) {
                            return 'play store';
                          }
                          if (
                            v === 'openalex' ||
                            v === 'jurnal (openalex)'
                          ) {
                            return 'jurnal (openalex)';
                          }
                          return v;
                        };
                        const activeChannels = (kw.sources || []).filter(Boolean);
                        const activeChannelSet = new Set(
                          activeChannels.map((s) => normalizeChannelKey(s))
                        );
                        const activeTargets = (scope.targetAccounts || []).filter(
                          (t) =>
                            activeChannelSet.size === 0 ||
                            activeChannelSet.has(
                              normalizeChannelKey(t.platform)
                            )
                        );
                        const targetGroupMap = new Map<
                          string,
                          { label: string; platforms: Set<string> }
                        >();
                        for (const t of activeTargets) {
                          const rawLabel = (
                            t.displayName?.trim() ||
                            t.identifier ||
                            ''
                          ).trim();
                          if (!rawLabel) continue;
                          const key = rawLabel.toLowerCase();
                          let entry = targetGroupMap.get(key);
                          if (!entry) {
                            entry = { label: rawLabel, platforms: new Set() };
                            targetGroupMap.set(key, entry);
                          }
                          entry.platforms.add(
                            normalizeChannelKey(t.platform) || t.identifier
                          );
                        }
                        const formattedTargets = Array.from(
                          targetGroupMap.values()
                        ).map((g) =>
                          g.platforms.size > 1
                            ? `${g.label} (${g.platforms.size} platform)`
                            : g.label
                        );
                        const targetsLabel = formattedTargets
                          .slice(0, 2)
                          .join(', ');
                        const extraTargets =
                          formattedTargets.length > 2
                            ? ` +${formattedTargets.length - 2}`
                            : '';
                        const isTargetScope =
                          scope.scopeType === 'account_mentions' ||
                          scope.scopeType === 'account_content';
                        const missingActiveTarget =
                          isTargetScope && formattedTargets.length === 0;
                        const missingTargetHint =
                          activeChannels.length === 1
                            ? `Belum ada target ${activeChannels[0]}`
                            : 'Belum ada target di sumber aktif';
                        return (
                          <>
                            <span
                              title={
                                formattedTargets.length > 2
                                  ? formattedTargets.join(', ')
                                  : undefined
                              }
                              className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[10.5px] font-medium ${
                                missingActiveTarget
                                  ? 'bg-amber-50 text-amber-800 border-amber-200'
                                  : scope.scopeType === 'global'
                                    ? 'bg-[#F4EFE2] text-[#5B5A6E] border-[#DFD7C5]'
                                    : 'bg-[#EEF0FF] text-[#1D28F2] border-[#CFD6FF]'
                              }`}
                            >
                              {scope.scopeType === 'global'
                                ? 'Semua Publik'
                                : scope.scopeType === 'account_mentions'
                                  ? missingActiveTarget
                                    ? `Mention: ${missingTargetHint}`
                                    : `Mention: ${targetsLabel}${extraTargets}`
                                  : scope.scopeType === 'post_urls'
                                    ? `URL Postingan (${scope.postUrls?.length || 1})`
                                    : missingActiveTarget
                                      ? `Akun: ${missingTargetHint}`
                                      : `Akun: ${targetsLabel}${extraTargets}`}
                            </span>
                            {scope.maxRating != null && (
                              <span className="inline-flex items-center px-1.5 py-0.5 rounded-md bg-[#FCFBF7] text-[#121224] border border-[#DFD7C5] font-mono text-[10px] font-semibold">
                                ★1–{scope.maxRating}
                              </span>
                            )}
                            {scope.dateRangeDays != null && (
                              <span className="inline-flex items-center px-1.5 py-0.5 rounded-md bg-[#FCFBF7] text-[#5B5A6E] border border-[#DFD7C5] text-[10.5px]">
                                {scope.dateRangeDays} Hari terakhir
                              </span>
                            )}
                            {(scope.excludeKeywords?.length || 0) > 0 && (
                              <span
                                title={`Dikecualikan: ${scope.excludeKeywords?.join(', ')}`}
                                className="inline-flex items-center px-1.5 py-0.5 rounded-md bg-[#FCFBF7] text-[#5B5A6E] border border-[#DFD7C5] text-[10.5px]"
                              >
                                Exclude: {scope.excludeKeywords?.length}
                              </span>
                            )}
                          </>
                        );
                      })()}
                    </div>
                  </div>

                  {/* Middle: Compact Funnel & Breakdown */}
                  <div className="relative z-[1] space-y-1 lg:w-[255px] shrink-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span
                        className={`font-mono font-semibold tabular-nums ${
                          isRowSyncing && kwFindings.length === 0
                            ? 'rounded px-1 -mx-1 animate-signal-shimmer text-[#1D28F2]/85'
                            : 'text-[#121224]'
                        }`}
                      >
                        {kwFindings.length} Mentah → {kwValidCount} Valid
                      </span>
                      {deltaCount > 0 && (
                        <span
                          key={`${kw.id}-delta-${deltaCount}`}
                          className="inline-flex items-center px-2 py-0.5 rounded-full font-mono text-[10px] font-semibold bg-[#EAF7EF] text-[#166534] border border-[#BCE3CA] animate-signal-count-pop"
                        >
                          +{deltaCount} baru
                        </span>
                      )}
                      {kwRaw > 0 && (
                        <span className="px-1.5 py-0.5 rounded-md bg-[#EAE5D6] text-zinc-700 font-mono text-[10.5px] font-medium">
                          {kwRaw} Raw
                        </span>
                      )}
                      {kwMentions > 0 && (
                        <span className="text-[11px] text-[#5B5A6E]">
                          · {kwMentions} Mention
                        </span>
                      )}
                    </div>
                    <div className="w-40 h-1 rounded-full bg-[#EAE5D6] overflow-hidden">
                      <motion.div
                        initial={false}
                        animate={{ width: `${validRatio}%` }}
                        transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
                        className="h-full bg-emerald-500 rounded-full"
                      />
                    </div>
                    <div className="text-[11px] text-[#5B5A6E] flex flex-wrap gap-2">
                      <span className="text-rose-600 font-medium">
                        {kwPain} Pain
                      </span>
                      <span>·</span>
                      <span className="text-amber-700 font-medium">
                        {kwWork} Work
                      </span>
                      <span>·</span>
                      <span className="text-emerald-700 font-medium">
                        {kwPos} Pos
                      </span>
                    </div>
                  </div>

                  {/* Right: Subtle Actions */}
                  <div
                    onClick={(e) => e.stopPropagation()}
                    className="relative z-[1] flex items-center gap-1.5 justify-end shrink-0"
                  >
                    {isRowInFlight && onStopKeyword ? (
                      <button
                        type="button"
                        onClick={() => onStopKeyword(kw.id)}
                        title={
                          isRowQueued
                            ? 'Batalkan keyword ini dari antrean penarikan data'
                            : 'Hentikan penarikan data keyword ini'
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#FDF2F2] text-[#991B1B] border border-[#E5B8B8] hover:bg-[#FCE6E6] text-[11px] font-semibold transition-colors cursor-pointer"
                      >
                        <Square className="w-2.5 h-2.5 fill-current" />
                        <span>{isRowQueued ? 'Batalkan' : 'Hentikan'}</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={isRowInFlight}
                        onClick={() => onReScrapeKeyword(kw)}
                        title={
                          isRowSyncing
                            ? 'Mengambil Data...'
                            : isRowQueued
                              ? 'Dalam Antrean'
                              : 'Tarik Data'
                        }
                        className="p-2 rounded-lg text-[#5B5A6E] hover:text-[#121224] hover:bg-[#EAE5D6] transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        <RefreshCw
                          className={`w-3.5 h-3.5 ${
                            isRowSyncing ? 'animate-spin text-[#1D28F2]' : ''
                          }`}
                        />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        if (
                          window.confirm(
                            `Hapus keyword "${kw.query}" beserta seluruh temuannya di versi ini?`
                          )
                        ) {
                          onDeleteKeyword(kw.id);
                        }
                      }}
                      title="Hapus Keyword"
                      className="p-2 rounded-lg text-[#5B5A6E] hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onSelectKeywordDetail(kw.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-[#121224] hover:bg-[#EAE5D6] transition-colors cursor-pointer"
                    >
                      <span>Detail</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
