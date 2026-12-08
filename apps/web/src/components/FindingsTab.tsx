'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Archive,
  AlertCircle,
  ArrowUpDown,
  AtSign,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Heart,
  LayoutGrid,
  List,
  MessageCircle,
  Plus,
  Search,
  Share2,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import { Button, Dialog, Input, Select, Textarea } from '@/components/ui';
import {
  EmpathyQuadrant,
  Finding,
  FindingStatus,
  KeywordEntry,
  MonitoredAccount,
  SourcePlatform,
  ThresholdConfig,
} from '@/types/problemhub';
import {
  buildAuthorFrequencyMap,
  calculateFindingScore,
} from '@signal/shared';
import { getActiveKeywords, HighlightQuote } from './HighlightQuote';
import { QuickTriageModal } from './QuickTriageModal';
import { DotMatrixPenguin } from './DotMatrixPenguin';
import { WildflowerAccents } from './WildflowerAccents';
import {
  getLabelColorClass,
  getQuadrantBadgeClass,
  SourceIcon,
  StatusIcon,
} from './SourceBadge';

interface FindingsTabProps {
  findings: Finding[];
  keywords: KeywordEntry[];
  selectedKeywordId: string | 'All';
  statusFilter?: 'All' | FindingStatus;
  mentionOnly?: boolean;
  onMentionOnlyChange?: (val: boolean) => void;
  nextCodeStart: number;
  newFindingIds: Set<string>;
  empathyMapCount: number;
  searchQuery: string;
  thresholdConfig: ThresholdConfig;
  monitoredAccounts?: MonitoredAccount[];
  autoHighlightKeywords?: boolean;
  separateJournalFromEmpathy?: boolean;
  onSelectKeywordId: (id: string | 'All') => void;
  onStatusFilterChange?: (val: 'All' | FindingStatus) => void;
  onSearchQueryChange: (val: string) => void;
  onUpdateFinding: (findingId: string, updates: Partial<Finding>) => void;
  onAddManualFinding: (finding: Finding) => void;
  onSelectFinding: (finding: Finding) => void;
  onOpenIntakeModal: () => void;
  onGoToEmpathyMap: () => void;
}

const SOURCE_FILTERS: ('All' | SourcePlatform)[] = [
  'All',
  'X / Twitter',
  'Instagram',
  'TikTok',
  'Threads',
  'Play Store',
  'Jurnal (OpenAlex)',
];

const STATUS_GROUPS: FindingStatus[] = [
  'Raw / Perlu Triage',
  'Pain Point',
  'Workaround',
  'Positif / Delighter',
  'Noise / Archived',
];

const QUADRANTS: EmpathyQuadrant[] = ['Says', 'Thinks', 'Feels', 'Does'];

function getStatusStripColor(status: FindingStatus): string {
  switch (status) {
    case 'Pain Point':
      return 'border-l-4 border-l-[#E62E2D]';
    case 'Workaround':
      return 'border-l-4 border-l-[#E9B949]';
    case 'Positif / Delighter':
      return 'border-l-4 border-l-emerald-400';
    case 'Raw / Perlu Triage':
      return 'border-l-4 border-l-[#E62E2D]';
    case 'Noise / Archived':
      return 'border-l-4 border-l-stone-300';
  }
}

export function FindingsTab({
  findings,
  keywords: versionKeywords,
  selectedKeywordId,
  statusFilter = 'All',
  mentionOnly,
  onMentionOnlyChange,
  nextCodeStart,
  newFindingIds,
  empathyMapCount,
  searchQuery,
  thresholdConfig,
  monitoredAccounts = [],
  autoHighlightKeywords = true,
  separateJournalFromEmpathy = true,
  onSelectKeywordId,
  onStatusFilterChange,
  onSearchQueryChange,
  onUpdateFinding,
  onAddManualFinding,
  onSelectFinding,
  onOpenIntakeModal,
  onGoToEmpathyMap,
}: FindingsTabProps) {
  const [viewMode, setViewMode] = useState<'cards' | 'list'>('cards');
  const [sourceFilter, setSourceFilter] = useState<'All' | SourcePlatform>('All');
  const [internalMentionOnly, setInternalMentionOnly] = useState(false);
  const mentionCollectionOnly = mentionOnly ?? internalMentionOnly;
  const setMentionCollectionOnly = (
    updater: boolean | ((prev: boolean) => boolean)
  ) => {
    const next =
      typeof updater === 'function' ? updater(mentionCollectionOnly) : updater;
    if (onMentionOnlyChange) onMentionOnlyChange(next);
    else setInternalMentionOnly(next);
  };
  const [sortBy, setSortBy] = useState<'newest' | 'score' | 'likes' | 'interactions'>('newest');
  const [isQuickTriageOpen, setIsQuickTriageOpen] = useState(false);
  const [isManualModalOpen, setIsManualModalOpen] = useState(false);
  const [manualKeywordId, setManualKeywordId] = useState<string>(
    versionKeywords[0]?.id || 'kw-manual'
  );
  const [manualSource, setManualSource] = useState<SourcePlatform>('CSV / Manual');
  const [manualQuote, setManualQuote] = useState('');
  const [manualAuthor, setManualAuthor] = useState('Responden UXR');
  const [manualStatus, setManualStatus] = useState<FindingStatus>('Pain Point');
  const [manualLabel, setManualLabel] = useState('');
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({
    'Noise / Archived': false,
  });
  const [addingTagForId, setAddingTagForId] = useState<string | null>(null);
  const [newTagText, setNewTagText] = useState('');
  const [statusMenuForId, setStatusMenuForId] = useState<string | null>(null);
  const [flashedFindingId, setFlashedFindingId] = useState<string | null>(null);

  const triggerTriageUpdate = (id: string, status: FindingStatus) => {
    onUpdateFinding(id, { status });
    setFlashedFindingId(id);
    setTimeout(() => {
      setFlashedFindingId((prev) => (prev === id ? null : prev));
    }, 650);
  };

  useEffect(() => {
    if (!statusMenuForId) return;
    const closeMenu = () => setStatusMenuForId(null);
    window.addEventListener('click', closeMenu);
    return () => window.removeEventListener('click', closeMenu);
  }, [statusMenuForId]);

  const keywords = useMemo(
    () => getActiveKeywords(thresholdConfig),
    [thresholdConfig]
  );

  const allProjectLabels = useMemo(() => {
    const set = new Set<string>();
    for (const f of findings) {
      for (const l of f.labels) {
        set.add(l);
      }
    }
    return Array.from(set);
  }, [findings]);

  const toggleGroup = (status: FindingStatus) => {
    setCollapsedGroups((prev) => ({ ...prev, [status]: !prev[status] }));
  };

  // Stats
  const rawFindings = findings.filter((f) => f.status === 'Raw / Perlu Triage');
  const rawCount = rawFindings.length;

  const monitoredHandles = useMemo(
    () => monitoredAccounts.map((a) => a.handle),
    [monitoredAccounts]
  );

  const authorFreqMap = useMemo(
    () => buildAuthorFrequencyMap(findings),
    [findings]
  );

  const mentionCollectionCount = useMemo(
    () =>
      findings.filter(
        (f) =>
          f.status !== 'Noise / Archived' &&
          calculateFindingScore(
            f,
            thresholdConfig,
            monitoredHandles,
            authorFreqMap
          ).isMentionCollection
      ).length,
    [findings, thresholdConfig, monitoredHandles, authorFreqMap]
  );

  const filteredFindings = useMemo(() => {
    const base = findings.filter((f) => {
      const matchesKeyword =
        selectedKeywordId === 'All' || f.keywordId === selectedKeywordId;
      const matchesStatus =
        statusFilter === 'All' || f.status === statusFilter;
      const matchesSource = sourceFilter === 'All' || f.source === sourceFilter;
      const scoreInfo = calculateFindingScore(
        f,
        thresholdConfig,
        monitoredHandles,
        authorFreqMap
      );
      const matchesMention =
        !mentionCollectionOnly ||
        (f.status !== 'Noise / Archived' && scoreInfo.isMentionCollection);
      const q = searchQuery.toLowerCase().trim();
      const matchesQuery =
        !q ||
        f.quote.toLowerCase().includes(q) ||
        f.id.toLowerCase().includes(q) ||
        f.author.toLowerCase().includes(q) ||
        (f.mentionedAccount && f.mentionedAccount.toLowerCase().includes(q)) ||
        f.labels.some((l) => l.toLowerCase().includes(q));
      return (
        matchesKeyword &&
        matchesStatus &&
        matchesSource &&
        matchesMention &&
        matchesQuery
      );
    });

    if (sortBy === 'newest') return base;

    return [...base].sort((a, b) => {
      if (sortBy === 'score') {
        return (
          calculateFindingScore(
            b,
            thresholdConfig,
            monitoredHandles,
            authorFreqMap
          ).totalScore -
          calculateFindingScore(
            a,
            thresholdConfig,
            monitoredHandles,
            authorFreqMap
          ).totalScore
        );
      }
      if (sortBy === 'likes') {
        return (b.likes ?? b.interactions ?? 0) - (a.likes ?? a.interactions ?? 0);
      }
      return (
        calculateFindingScore(
          b,
          thresholdConfig,
          monitoredHandles,
          authorFreqMap
        ).totalInteractions -
        calculateFindingScore(
          a,
          thresholdConfig,
          monitoredHandles,
          authorFreqMap
        ).totalInteractions
      );
    });
  }, [
    selectedKeywordId,
    statusFilter,
    findings,
    sourceFilter,
    thresholdConfig,
    monitoredHandles,
    authorFreqMap,
    mentionCollectionOnly,
    searchQuery,
    sortBy,
  ]);

  const handleAddTag = (finding: Finding, tagValue?: string) => {
    const trimmed = (tagValue ?? newTagText).trim();
    if (trimmed && !finding.labels.includes(trimmed)) {
      onUpdateFinding(finding.id, { labels: [...finding.labels, trimmed] });
    }
    setNewTagText('');
    setAddingTagForId(null);
  };

  const handleRemoveTag = (finding: Finding, tagToRemove: string) => {
    onUpdateFinding(finding.id, {
      labels: finding.labels.filter((l) => l !== tagToRemove),
    });
  };

  if (findings.length === 0) {
    return (
      <div className="flex-1 h-full flex items-center justify-center p-8 bg-[#F4EFE2]">
        <div className="relative max-w-md text-center space-y-4 bg-[#FCFBF7] rounded-xl border border-[#DFD7C5] shadow-[0_2px_10px_rgba(18,18,36,0.04)] p-8 overflow-hidden">
          <WildflowerAccents
            variant="corner"
            className="w-28 h-10 mx-auto opacity-85"
          />
          <div className="flex justify-center">
            <DotMatrixPenguin mode="outline" size={92} />
          </div>
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-[#5B5A6E]">
              <span>Empty Canvas</span>
            </div>
            <h3 className="text-base font-bold text-[#121224]">
              Project ini masih kosong
            </h3>
            <p className="text-[13px] text-[#5B5A6E] leading-relaxed">
              Mulai tarik data keluhan pengguna dari media sosial, jurnal OpenAlex, atau CSV untuk memulai triage &amp; qualitative coding.
            </p>
          </div>
          <Button
            variant="primary"
            size="lg"
            leadingIcon={<Plus className="w-4 h-4" />}
            onClick={onOpenIntakeModal}
          >
            Mulai Problem Farming
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full bg-[#F4EFE2]">
      {/* Row 1: Keyword Pill Filter Bar + Tambah Manual & Triage Cepat */}
      <div className="px-6 py-2.5 border-b border-[#DFD7C5] bg-[#EFE9DA]/80 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-[#5B5A6E] mr-1">
            Keyword:
          </span>
          <button
            type="button"
            onClick={() => onSelectKeywordId('All')}
            className={`px-2.5 py-1 rounded-md text-xs font-semibold border transition-colors cursor-pointer ${
              selectedKeywordId === 'All'
                ? 'bg-[#1D28F2] text-white border-[#1D28F2] shadow-xs'
                : 'bg-[#FCFBF7] text-[#4A4754] border-[#DFD7C5] hover:bg-[#F4EFE2] hover:text-[#121224]'
            }`}
          >
            Semua Keyword ({findings.length})
          </button>
          {versionKeywords.map((kw) => {
            const count = findings.filter((f) => f.keywordId === kw.id).length;
            const active = selectedKeywordId === kw.id;
            return (
              <button
                key={kw.id}
                type="button"
                onClick={() => onSelectKeywordId(kw.id)}
                className={`px-2.5 py-1 rounded-md text-xs font-medium border transition-colors cursor-pointer max-w-[240px] truncate ${
                  active
                    ? 'bg-[#1D28F2] text-white border-[#1D28F2] shadow-xs'
                    : 'bg-[#FCFBF7] text-[#4A4754] border-[#DFD7C5] hover:bg-[#F4EFE2] hover:text-[#121224]'
                }`}
                title={kw.query}
              >
                {kw.query} ({count})
              </button>
            );
          })}
          {statusFilter !== 'All' && onStatusFilterChange && (
            <button
              type="button"
              onClick={() => onStatusFilterChange('All')}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium bg-[#EFE9DA] text-[#121224] border border-[#DFD7C5] hover:bg-[#E7E0D0] transition-colors cursor-pointer"
            >
              <span>Filter: {statusFilter}</span>
              <X className="w-3 h-3" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <Button
            variant="secondary"
            size="sm"
            leadingIcon={<Plus className="w-3.5 h-3.5" />}
            onClick={() => setIsManualModalOpen(true)}
          >
            Tambah Manual
          </Button>
          {rawCount > 0 && (
            <Button
              variant="primary"
              size="sm"
              leadingIcon={<Zap className="w-3.5 h-3.5" />}
              onClick={() => setIsQuickTriageOpen(true)}
            >
              Triage Cepat ({rawCount} Raw)
            </Button>
          )}
        </div>
      </div>

      {/* Filter Bar + View Mode Toggle (Kartu | Daftar) */}
      <div className="px-6 py-2.5 border-b border-[#DFD7C5] flex flex-wrap items-center justify-between gap-3 bg-[#EFE9DA]/50">
        <div className="flex items-center gap-1 flex-wrap">
          {SOURCE_FILTERS.map((src) => {
            const active = sourceFilter === src;
            return (
              <button
                key={src}
                onClick={() => setSourceFilter(src)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#1D28F2] text-white shadow-xs'
                    : 'text-[#4A4754] hover:text-[#121224] hover:bg-[#F4EFE2]'
                }`}
              >
                {src !== 'All' && (
                  <SourceIcon source={src} className="w-3.5 h-3.5 shrink-0" />
                )}
                <span>{src}</span>
              </button>
            );
          })}
          {/* Mention & Priority Pill */}
          <button
            type="button"
            onClick={() => setMentionCollectionOnly((prev) => !prev)}
            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-semibold border transition-colors cursor-pointer ${
              mentionCollectionOnly
                ? 'bg-[#1D28F2] text-white border-[#1D28F2] shadow-xs'
                : 'bg-[#FCFBF7] text-[#4A4754] border-[#DFD7C5] hover:bg-[#F4EFE2] hover:text-[#121224]'
            }`}
          >
            <AtSign className="w-3.5 h-3.5" />
            <span>Prioritas &amp; Mention</span>
            <span
              className={`px-1.5 py-0.2 rounded-md text-[10px] font-bold tabular-nums ${
                mentionCollectionOnly
                  ? 'bg-[#FCFBF7]/20 text-white'
                  : 'bg-[#F4EFE2] text-[#121224]'
              }`}
            >
              {mentionCollectionCount}
            </span>
          </button>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {/* Sort Dropdown */}
          <div className="relative flex items-center">
            <ArrowUpDown className="w-3.5 h-3.5 text-[#5B5A6E] absolute left-2.5 pointer-events-none" />
            <select
              value={sortBy}
              onChange={(e) =>
                setSortBy(
                  e.target.value as 'newest' | 'score' | 'likes' | 'interactions'
                )
              }
              aria-label="Urutkan Temuan"
              className="bg-[#FCFBF7] border border-[#D5CCB8] rounded-lg pl-8 pr-6 py-1.5 text-xs text-[#121224] font-medium focus:outline-none focus:border-[#1D28F2] cursor-pointer"
            >
              <option value="newest">Urut: Terbaru</option>
              <option value="score">Urut: Skor Poin Tertinggi</option>
              <option value="likes">Urut: Likes Terbanyak</option>
              <option value="interactions">Urut: Total Interaksi Tertinggi</option>
            </select>
          </div>

          {/* Search Input */}
          <div className="relative w-48">
            <Search className="w-3.5 h-3.5 text-[#5B5A6E] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => onSearchQueryChange(e.target.value)}
              placeholder="Filter temuan..."
              className="w-full bg-[#FCFBF7] border border-[#D5CCB8] rounded-lg pl-8 pr-3 py-1.5 text-xs text-[#121224] placeholder:text-[#5B5A6E] focus:outline-none focus:border-[#1D28F2]"
            />
          </div>

          {/* Kartu | Daftar Toggle */}
          <div className="inline-flex items-center rounded-lg bg-[#EFE9DA] p-0.5 border border-[#DFD7C5]">
            <button
              type="button"
              onClick={() => setViewMode('cards')}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                viewMode === 'cards'
                  ? 'bg-[#EEF0FF] text-[#1D28F2] border border-[#CFD6FF]'
                  : 'text-[#4A4754] border border-transparent hover:bg-[#F4EFE2] hover:text-[#121224]'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              <span>Kartu</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('list')}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                viewMode === 'list'
                  ? 'bg-[#EEF0FF] text-[#1D28F2] border border-[#CFD6FF]'
                  : 'text-[#4A4754] border border-transparent hover:bg-[#F4EFE2] hover:text-[#121224]'
              }`}
            >
              <List className="w-3.5 h-3.5" />
              <span>Daftar</span>
            </button>
          </div>
        </div>
      </div>

      {/* Main Content: Cards (Default) OR List */}
      <div className="flex-1 overflow-y-auto p-5 space-y-5">
        {filteredFindings.length === 0 ? (
          <div className="py-12 text-center text-xs text-[#5B5A6E] italic bg-[#FCFBF7] rounded-xl border border-[#DFD7C5]">
            Tidak ada temuan yang cocok dengan filter saat ini.
          </div>
        ) : viewMode === 'cards' ? (
          /* B. Visual Signal Cards (2-Column Grid) */
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
            {filteredFindings.map((finding, idx) => {
              const scoreEval = calculateFindingScore(
                finding,
                thresholdConfig,
                monitoredHandles,
                authorFreqMap
              );
              const suggestions = allProjectLabels.filter(
                (lbl) => !finding.labels.includes(lbl)
              );

              return (
                <motion.div
                  key={`${finding.id}-${idx}`}
                  layout
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                  onClick={() => onSelectFinding(finding)}
                  className={`bg-[#FCFBF7] rounded-xl border border-[#DFD7C5] shadow-[0_2px_10px_rgba(18,18,36,0.04)] ${getStatusStripColor(
                    finding.status
                  )} p-4 hover:border-[#B9B6CC] transition-all duration-150 cursor-pointer flex flex-col justify-between gap-3.5 group ${
                    flashedFindingId === finding.id
                      ? 'ring-2 ring-[#18181B]/20'
                      : ''
                  }`}
                >
                  {/* Card Header: Brand Logo + ID + Status + 3D Score Badge */}
                  <div className="flex items-start justify-between gap-2">
                    <div
                      className="relative flex items-center gap-2 flex-wrap"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <SourceIcon source={finding.source} className="w-4 h-4 shrink-0" />
                      <span
                        onClick={() => onSelectFinding(finding)}
                        className="text-xs font-mono font-bold text-[#5B5A6E] hover:text-[#121224]"
                      >
                        {finding.id}
                      </span>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setStatusMenuForId(
                            statusMenuForId === finding.id ? null : finding.id
                          );
                        }}
                        title={`Status: ${finding.status}`}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#F4EFE2] border border-[#E2E2DF] text-[11px] font-semibold text-[#121224] hover:border-[#1A1AFF] cursor-pointer"
                      >
                        <StatusIcon status={finding.status} className="w-3.5 h-3.5" />
                        <span>{finding.status}</span>
                      </button>

                      {newFindingIds.has(finding.id) && (
                        <span className="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-[#1A1AFF] text-white">
                          Baru
                        </span>
                      )}

                      {statusMenuForId === finding.id && (
                        <div className="absolute left-0 top-7 z-30 w-48 bg-[#FCFBF7] border border-[#DFD7C5] rounded-xl shadow-[0_12px_28px_rgba(18,18,36,0.12)] py-1 text-xs">
                          {STATUS_GROUPS.map((st) => {
                            const isCurrent = finding.status === st;
                            return (
                              <button
                                key={st}
                                type="button"
                                onClick={() => {
                                  onUpdateFinding(finding.id, { status: st });
                                  setStatusMenuForId(null);
                                }}
                                className={`w-full px-3 py-1.5 flex items-center justify-between gap-2 text-left hover:bg-[#F4EFE2] cursor-pointer ${
                                  isCurrent
                                    ? 'text-[#121224] font-semibold bg-[#EAE5D6]'
                                    : 'text-[#121224]'
                                }`}
                              >
                                <span className="flex items-center gap-2 min-w-0">
                                  <StatusIcon status={st} className="w-3.5 h-3.5" />
                                  <span className="truncate">{st}</span>
                                </span>
                                {isCurrent && <Check className="w-3.5 h-3.5" />}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Card Body: Quote with Auto-Highlight Pastel Stabilo */}
                  <div className="space-y-1.5">
                    <p className="text-[13.5px] leading-relaxed text-[#121224]">
                      “
                      {autoHighlightKeywords ? (
                        <HighlightQuote text={finding.quote} keywords={keywords} />
                      ) : (
                        finding.quote
                      )}
                      ”
                    </p>
                    <p
                      className="text-[11px] text-[#5B5A6E] font-mono"
                      title={
                        scoreEval.breakdown
                          .map((b) => `${b.label} (+${b.points})`)
                          .join(', ') || 'Belum ada poin'
                      }
                    >
                      {finding.author} · {finding.createdAt} · Skor {scoreEval.totalScore} · {scoreEval.urgency}
                    </p>
                  </div>

                  {/* Card Footer: Metrics, Labels, Quadrant & Tactile Quick Actions */}
                  <div
                    className="pt-2.5 border-t border-[#E2E2DF]/70 space-y-2.5"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      {/* Interaction Metrics + Mention Badge + Labels */}
                      <div className="relative flex flex-wrap items-center gap-1.5">
                        <span
                          title="Likes"
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#5B5A6E] mr-1"
                        >
                          <Heart className="w-3 h-3 text-[#1A1AFF]" />
                          {(finding.likes ?? finding.interactions ?? 18).toLocaleString('id-ID')}
                        </span>
                        <span
                          title="Shares / Reposts"
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#5B5A6E] mr-1"
                        >
                          <Share2 className="w-3 h-3 text-[#E9B949]" />
                          {(finding.shares ?? Math.max(1, Math.round((finding.interactions ?? 18) * 0.1))).toLocaleString('id-ID')}
                        </span>
                        <span
                          title="Comments"
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#5B5A6E] mr-1.5"
                        >
                          <MessageCircle className="w-3 h-3 text-[#1A1AFF]" />
                          {(finding.comments ?? Math.max(2, Math.round((finding.interactions ?? 18) * 0.15))).toLocaleString('id-ID')}
                        </span>
                        {finding.mentionedAccount && (
                          <span className="inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-[10.5px] font-bold bg-[#F4EFE2] text-[#1A1AFF] border border-[#1A1AFF]">
                            <AtSign className="w-2.5 h-2.5" />
                            {finding.mentionedAccount.replace(/^@/, '')}
                          </span>
                        )}

                        {finding.labels.map((label) => (
                          <span
                            key={label}
                            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium border ${getLabelColorClass(
                              label
                            )}`}
                          >
                            <span>{label}</span>
                            <button
                              onClick={() => handleRemoveTag(finding, label)}
                              className="opacity-60 hover:opacity-100 cursor-pointer"
                            >
                              <X className="w-2.5 h-2.5" />
                            </button>
                          </span>
                        ))}

                        <button
                          onClick={() => {
                            setAddingTagForId(
                              addingTagForId === finding.id ? null : finding.id
                            );
                            setNewTagText('');
                          }}
                          title="Tambah label tema"
                          className="inline-flex items-center justify-center w-5 h-5 rounded-full text-[#5B5A6E] hover:text-[#1A1AFF] hover:bg-[#F4EFE2] border border-dashed border-[#E2E2DF] cursor-pointer"
                        >
                          <Plus className="w-3 h-3" />
                        </button>

                        {addingTagForId === finding.id && (
                          <div className="absolute left-0 top-7 z-30 w-52 bg-[#FCFBF7] border border-[#DFD7C5] rounded-xl shadow-[0_12px_28px_rgba(18,18,36,0.12)] p-2 space-y-2">
                            <form
                              onSubmit={(e) => {
                                e.preventDefault();
                                handleAddTag(finding);
                              }}
                              className="flex gap-1"
                            >
                              <input
                                type="text"
                                autoFocus
                                value={newTagText}
                                onChange={(e) => setNewTagText(e.target.value)}
                                placeholder="Ketik label..."
                                className="flex-1 min-w-0 px-2 py-1 text-[11px] bg-[#FCFBF7] border border-[#D5CCB8] rounded-lg focus:outline-none focus:border-[#1D28F2]"
                              />
                              <button
                                type="submit"
                                className="px-2 py-1 rounded-lg bg-[#1A1AFF] text-white text-[11px] font-semibold cursor-pointer"
                              >
                                Add
                              </button>
                            </form>
                            {suggestions.length > 0 && (
                              <div className="flex flex-wrap gap-1 pt-1 border-t border-[#E2E2DF]">
                                {suggestions.map((lbl) => (
                                  <button
                                    key={lbl}
                                    type="button"
                                    onClick={() => handleAddTag(finding, lbl)}
                                    className="px-1.5 py-0.5 rounded-full bg-[#F4EFE2] hover:bg-[#F4EFE2] text-[10.5px] text-[#121224] border border-[#E2E2DF] cursor-pointer"
                                  >
                                    + {lbl}
                                  </button>
                                ))}
                              </div>
                            )}
                          </div>
                        )}
                      </div>

                      {/* Quadrant Select (disabled for secondary academic literature when separateJournalFromEmpathy is true) */}
                      {separateJournalFromEmpathy &&
                      finding.source === 'Jurnal (OpenAlex)' ? (
                        <span
                          title="Literatur sekunder dipisahkan dari 4 kuadran suara pengguna"
                          className="inline-flex items-center px-2.5 py-1 rounded-none text-[11px] font-semibold bg-[#F4EFE2] text-[#1A1AFF] border border-[#1A1AFF]"
                        >
                          Validasi Akademik
                        </span>
                      ) : (
                        <select
                          value={finding.quadrant || ''}
                          onChange={(e) =>
                            onUpdateFinding(finding.id, {
                              quadrant: (e.target.value || undefined) as
                                | EmpathyQuadrant
                                | undefined,
                            })
                          }
                          className={`text-[11px] font-semibold rounded-none border px-2.5 py-1 focus:outline-none focus:border-[#E9B949] cursor-pointer ${
                            finding.quadrant
                              ? getQuadrantBadgeClass(finding.quadrant)
                              : 'bg-[#F4EFE2] text-[#5B5A6E] border-[#E2E2DF]'
                          }`}
                        >
                          <option value="">Pilih Kuadran</option>
                          {QUADRANTS.map((q) => (
                            <option key={q} value={q}>
                              {q}
                            </option>
                          ))}
                        </select>
                      )}
                    </div>

                    {/* Soft-Tinted 1-Click Triage Buttons */}
                    <div className="flex items-center gap-1.5">
                      <motion.button
                        whileTap={{ scale: 0.97 }}
                        type="button"
                        onClick={() =>
                          triggerTriageUpdate(
                            finding.id,
                            finding.status === 'Pain Point'
                              ? 'Raw / Perlu Triage'
                              : 'Pain Point'
                          )
                        }
                        className={`flex-1 inline-flex items-center justify-center gap-1 py-1.5 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer ${
                          finding.status === 'Pain Point'
                            ? 'bg-rose-600 text-white border-rose-600'
                            : 'bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100'
                        }`}
                      >
                        <AlertCircle className="w-3 h-3" />
                        <span>Pain</span>
                      </motion.button>

                      <motion.button
                        whileTap={{ scale: 0.97 }}
                        type="button"
                        onClick={() =>
                          triggerTriageUpdate(
                            finding.id,
                            finding.status === 'Workaround'
                              ? 'Raw / Perlu Triage'
                              : 'Workaround'
                          )
                        }
                        className={`flex-1 inline-flex items-center justify-center gap-1 py-1.5 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer ${
                          finding.status === 'Workaround'
                            ? 'bg-amber-600 text-white border-amber-600'
                            : 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100'
                        }`}
                      >
                        <Wrench className="w-3 h-3" />
                        <span>Workaround</span>
                      </motion.button>

                      <motion.button
                        whileTap={{ scale: 0.97 }}
                        type="button"
                        onClick={() =>
                          triggerTriageUpdate(
                            finding.id,
                            finding.status === 'Positif / Delighter'
                              ? 'Raw / Perlu Triage'
                              : 'Positif / Delighter'
                          )
                        }
                        className={`flex-1 inline-flex items-center justify-center gap-1 py-1.5 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer ${
                          finding.status === 'Positif / Delighter'
                            ? 'bg-emerald-600 text-white border-emerald-600'
                            : 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
                        }`}
                      >
                        <CheckCircle2 className="w-3 h-3" />
                        <span>Positif</span>
                      </motion.button>

                      <motion.button
                        whileTap={{ scale: 0.97 }}
                        type="button"
                        onClick={() =>
                          triggerTriageUpdate(
                            finding.id,
                            finding.status === 'Noise / Archived'
                              ? 'Raw / Perlu Triage'
                              : 'Noise / Archived'
                          )
                        }
                        title="Buang ke Noise / Archived"
                        className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer ${
                          finding.status === 'Noise / Archived'
                            ? 'bg-zinc-700 text-white border-zinc-700'
                            : 'bg-[#F4EFE2] text-[#5B5A6E] border-[#DFD7C5] hover:bg-[#EFE9DA]'
                        }`}
                      >
                        <Archive className="w-3 h-3" />
                      </motion.button>
                    </div>
                  </div>
                </motion.div>
              );
            })}
          </div>
        ) : (
          /* Compact Accordion List View */
          <div className="rounded-xl border border-[#DFD7C5] bg-[#FCFBF7] overflow-hidden divide-y divide-[#DFD7C5]">
            {STATUS_GROUPS.map((status) => {
              const groupItems = filteredFindings.filter(
                (f) => f.status === status
              );
              const isCollapsed = !!collapsedGroups[status];

              return (
                <div key={status}>
                  <button
                    onClick={() => toggleGroup(status)}
                    className="w-full px-5 py-2.5 flex items-center gap-2.5 bg-[#F4EFE2] hover:bg-[#F4EFE2] transition-colors text-left cursor-pointer"
                  >
                    {isCollapsed ? (
                      <ChevronRight className="w-4 h-4 text-[#5B5A6E]" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-[#5B5A6E]" />
                    )}
                    <StatusIcon status={status} className="w-4 h-4" />
                    <span className="text-[13px] font-bold text-[#121224]">
                      {status}
                    </span>
                    <span className="text-xs text-[#5B5A6E] font-semibold tabular-nums">
                      {groupItems.length}
                    </span>
                    {status === 'Workaround' && (
                      <span className="text-[11px] text-[#5B5A6E]">
                        · Akal-akalan pengguna (sinyal ide fitur)
                      </span>
                    )}
                  </button>

                  {!isCollapsed && (
                    <div className="divide-y divide-neutral-200">
                      {groupItems.length === 0 ? (
                        <div className="px-5 py-4 text-xs text-[#5B5A6E] italic">
                          Belum ada temuan pada status ini.
                        </div>
                      ) : (
                        groupItems.map((finding) => {
                          const scoreEval = calculateFindingScore(
                            finding,
                            thresholdConfig,
                            monitoredHandles,
                            authorFreqMap
                          );
                          return (
                            <div
                              key={finding.id}
                              onClick={() => onSelectFinding(finding)}
                              className="px-5 py-3 flex items-center justify-between gap-4 hover:bg-[#F4EFE2] cursor-pointer transition-colors"
                            >
                              <div className="flex items-center gap-3 min-w-0 flex-1">
                                <SourceIcon
                                  source={finding.source}
                                  className="w-4 h-4 shrink-0"
                                />
                                <span className="text-xs font-mono font-bold text-[#5B5A6E] shrink-0">
                                  {finding.id}
                                </span>
                                <p className="text-[13px] text-[#121224] truncate">
                                  <HighlightQuote
                                    text={finding.quote}
                                    keywords={keywords}
                                  />
                                </p>
                              </div>

                              <div className="flex items-center gap-2 shrink-0">
                                <span className="text-[11px] font-mono text-[#5B5A6E] tabular-nums">
                                  Skor {scoreEval.totalScore}
                                </span>
                                {finding.source === 'Jurnal (OpenAlex)' ? (
                                  <span
                                    title="Literatur sekunder dipisahkan dari 4 kuadran suara pengguna"
                                    className="px-2 py-0.5 rounded-full text-[10.5px] font-semibold bg-[#F4EFE2] text-[#1A1AFF] border border-[#1A1AFF]"
                                  >
                                    Validasi Akademik
                                  </span>
                                ) : (
                                  <span className="text-xs text-[#5B5A6E]">
                                    {finding.quadrant || '-'}
                                  </span>
                                )}
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* C. Mode Triage Cepat Modal */}
      <QuickTriageModal
        isOpen={isQuickTriageOpen}
        rawFindings={rawFindings}
        thresholdConfig={thresholdConfig}
        monitoredHandles={monitoredHandles}
        onClose={() => setIsQuickTriageOpen(false)}
        onTriageItem={(id, status) => onUpdateFinding(id, { status })}
        onBulkTriage={(ids, status) => {
          ids.forEach((id) => onUpdateFinding(id, { status }));
        }}
      />

      {/* D. Modal Tambah Temuan Manual */}
      <Dialog
        open={isManualModalOpen}
        onClose={() => setIsManualModalOpen(false)}
        title="Tambah Temuan Manual"
        maxWidthClass="max-w-md"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!manualQuote.trim()) return;
            const targetKw = versionKeywords.find(
              (k) => k.id === manualKeywordId
            );
            onAddManualFinding({
              id: `FND-${nextCodeStart}`,
              keywordId: targetKw?.id || 'kw-manual',
              keywordLabel: targetKw?.query || 'Input Manual',
              quote: manualQuote.trim(),
              author: manualAuthor.trim() || 'Responden UXR',
              source: manualSource,
              referenceUrl: 'local://manual-input',
              createdAt: new Date().toISOString().slice(0, 10),
              status: manualStatus,
              labels: manualLabel.trim() ? [manualLabel.trim()] : [],
              likes: 1,
              shares: 0,
              comments: 0,
              interactions: 1,
            });
            setManualQuote('');
            setManualLabel('');
            setIsManualModalOpen(false);
          }}
          className="space-y-4"
        >
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[#5B5A6E] mb-1">
                Keyword Terkait
              </label>
              <Select
                value={manualKeywordId}
                onChange={(e) => setManualKeywordId(e.target.value)}
                className="w-full"
              >
                {versionKeywords.map((kw) => (
                  <option key={kw.id} value={kw.id}>
                    {kw.query}
                  </option>
                ))}
                {versionKeywords.length === 0 && (
                  <option value="kw-manual">Input Manual</option>
                )}
              </Select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#5B5A6E] mb-1">
                Sumber
              </label>
              <Select
                value={manualSource}
                onChange={(e) =>
                  setManualSource(e.target.value as SourcePlatform)
                }
                className="w-full"
              >
                <option value="CSV / Manual">CSV / Manual</option>
                <option value="X / Twitter">X / Twitter</option>
                <option value="Instagram">Instagram</option>
                <option value="TikTok">TikTok</option>
                <option value="Threads">Threads</option>
                <option value="Play Store">Play Store</option>
                <option value="Jurnal (OpenAlex)">Jurnal (OpenAlex)</option>
              </Select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#5B5A6E] mb-1">
              Konten / Kutipan Temuan
            </label>
            <Textarea
              rows={3}
              required
              value={manualQuote}
              onChange={(e) => setManualQuote(e.target.value)}
              placeholder="Tempel kutipan user interview, chat CS, atau observasi langsung..."
            />
          </div>

          <div className="grid grid-cols-3 gap-2.5">
            <div>
              <label className="block text-xs font-semibold text-[#5B5A6E] mb-1">
                Responden
              </label>
              <Input
                type="text"
                value={manualAuthor}
                onChange={(e) => setManualAuthor(e.target.value)}
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#5B5A6E] mb-1">
                Status
              </label>
              <Select
                value={manualStatus}
                onChange={(e) =>
                  setManualStatus(e.target.value as FindingStatus)
                }
                className="w-full"
              >
                <option value="Raw / Perlu Triage">Raw</option>
                <option value="Pain Point">Pain Point</option>
                <option value="Workaround">Workaround</option>
                <option value="Positif / Delighter">Positif / Delighter</option>
              </Select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#5B5A6E] mb-1">
                Label
              </label>
              <Input
                type="text"
                value={manualLabel}
                onChange={(e) => setManualLabel(e.target.value)}
                placeholder="Misal: QRIS"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button
              variant="ghost"
              onClick={() => setIsManualModalOpen(false)}
            >
              Batal
            </Button>
            <Button type="submit" variant="primary">
              Simpan Temuan
            </Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}
