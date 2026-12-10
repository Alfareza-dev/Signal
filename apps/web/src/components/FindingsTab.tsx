'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Archive,
  AlertCircle,
  ArrowUpDown,
  AtSign,
  Check,
  CheckCircle2,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  Download,
  EyeOff,
  Heart,
  LayoutGrid,
  List,
  MessageCircle,
  Plus,
  Search,
  Share2,
  Square,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import { Button, Dialog, Input, Select, Textarea } from '@/components/ui';
import { useNotifications } from './NotificationProvider';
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
  buildFindingsCsv,
  calculateFindingScore,
  classifyFindingHeuristic,
  decodeHtmlEntities,
  findVerifiedMentionHandle,
  isGenericNoiseFinding,
} from '@signal/shared';
import { apiFetch, DATA_MODE } from '@/lib/apiClient';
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
  versionId?: string;
  versionLabel?: string;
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
  onBulkUpdateFindingsStatus?: (
    findingIds: string[],
    status: FindingStatus
  ) => Promise<void> | void;
  onAutoTriageFindings?: (
    mode: 'apply_suggestions' | 'archive_generic_noise'
  ) => Promise<void> | void;
  onOpenIntakeModal: () => void;
  onGoToEmpathyMap: () => void;
}

const SOURCE_CHANNEL_OPTIONS: Array<{
  value: SourcePlatform;
  shortLabel: string;
}> = [
  { value: 'Play Store', shortLabel: 'Play Store' },
  { value: 'TikTok', shortLabel: 'TikTok' },
  { value: 'Instagram', shortLabel: 'Instagram' },
  { value: 'X / Twitter', shortLabel: 'X' },
  { value: 'Threads', shortLabel: 'Threads' },
  { value: 'Facebook', shortLabel: 'Facebook' },
  { value: 'Jurnal (OpenAlex)', shortLabel: 'OpenAlex' },
  { value: 'CSV / Manual', shortLabel: 'Manual' },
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
  versionId,
  versionLabel,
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
  onBulkUpdateFindingsStatus,
  onAutoTriageFindings,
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
  const { notify } = useNotifications();
  const [manualKeywordId, setManualKeywordId] = useState<string>(
    versionKeywords[0]?.id || 'kw-manual'
  );

  useEffect(() => {
    if (
      manualKeywordId &&
      versionKeywords.some((k) => k.id === manualKeywordId)
    ) {
      return;
    }
    setManualKeywordId(versionKeywords[0]?.id || 'kw-manual');
  }, [versionKeywords, manualKeywordId]);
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
  const [anonymizeExport, setAnonymizeExport] = useState(false);
  const [isExportingCsv, setIsExportingCsv] = useState(false);
  const [selectedFindingIds, setSelectedFindingIds] = useState<Set<string>>(
    new Set()
  );
  const [isSelectionMode, setIsSelectionMode] = useState(false);
  const [isActionsMenuOpen, setIsActionsMenuOpen] = useState(false);
  const [isBulkProcessing, setIsBulkProcessing] = useState(false);
  const actionsMenuRef = useRef<HTMLDivElement>(null);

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

  useEffect(() => {
    if (!isActionsMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (
        actionsMenuRef.current &&
        !actionsMenuRef.current.contains(e.target as Node)
      ) {
        setIsActionsMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsActionsMenuOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [isActionsMenuOpen]);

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

  const getSuggestionForFinding = (f: Finding) => {
    if (f.suggestedStatus && (f.suggestionConfidence ?? 0) > 0) {
      return {
        suggestedStatus: f.suggestedStatus,
        confidence: f.suggestionConfidence ?? 0.85,
        reason: f.suggestionReason || 'Saran AI lokal',
      };
    }
    return classifyFindingHeuristic({
      quote: f.quote,
      author: f.author,
      source: f.source,
      noiseKeywords: thresholdConfig.noiseKeywords,
    });
  };

  const highConfidenceSuggestionCount = useMemo(
    () =>
      rawFindings.filter((f) => {
        const s = getSuggestionForFinding(f);
        return s.suggestedStatus !== 'Raw / Perlu Triage' && s.confidence >= 0.72;
      }).length,
    [rawFindings, thresholdConfig.noiseKeywords]
  );

  const genericNoiseCount = useMemo(
    () =>
      rawFindings.filter((f) => {
        const s = getSuggestionForFinding(f);
        return (
          (s.suggestedStatus === 'Noise / Archived' && s.confidence >= 0.85) ||
          isGenericNoiseFinding(f, thresholdConfig.noiseKeywords)
        );
      }).length,
    [rawFindings, thresholdConfig.noiseKeywords]
  );

  const monitoredHandles = useMemo(
    () =>
      Array.from(
        new Set(
          [
            ...monitoredAccounts.flatMap((a) => [a.handle, a.displayName || '']),
            ...versionKeywords.flatMap((kw) =>
              (kw.targetAccounts || []).flatMap((t) => [
                t.identifier || '',
                t.displayName || '',
              ])
            ),
          ]
            .map((s) => s.trim())
            .filter(Boolean)
        )
      ),
    [monitoredAccounts, versionKeywords]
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

  const baseFindingsForChannels = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    return findings.filter((f) => {
      const matchesKeyword =
        selectedKeywordId === 'All' || f.keywordId === selectedKeywordId;
      const matchesStatus =
        statusFilter === 'All' || f.status === statusFilter;
      const matchesQuery =
        !q ||
        f.quote.toLowerCase().includes(q) ||
        f.id.toLowerCase().includes(q) ||
        f.author.toLowerCase().includes(q) ||
        (f.mentionedAccount && f.mentionedAccount.toLowerCase().includes(q)) ||
        f.labels.some((l) => l.toLowerCase().includes(q));
      return matchesKeyword && matchesStatus && matchesQuery;
    });
  }, [findings, selectedKeywordId, statusFilter, searchQuery]);

  const sourceCounts = useMemo(() => {
    const counts = new Map<SourcePlatform, number>();
    for (const f of baseFindingsForChannels) {
      counts.set(f.source, (counts.get(f.source) ?? 0) + 1);
    }
    return counts;
  }, [baseFindingsForChannels]);

  const activeKeywordSources = useMemo(() => {
    const set = new Set<SourcePlatform>();
    const targetKws =
      selectedKeywordId === 'All'
        ? versionKeywords
        : versionKeywords.filter((k) => k.id === selectedKeywordId);
    for (const kw of targetKws) {
      for (const src of kw.sources || []) {
        set.add(src as SourcePlatform);
      }
    }
    return set;
  }, [versionKeywords, selectedKeywordId]);

  const visibleChannelOptions = useMemo(
    () =>
      SOURCE_CHANNEL_OPTIONS.filter(
        (opt) =>
          (sourceCounts.get(opt.value) ?? 0) > 0 ||
          activeKeywordSources.has(opt.value) ||
          sourceFilter === opt.value
      ),
    [sourceCounts, activeKeywordSources, sourceFilter]
  );

  const filteredFindings = useMemo(() => {
    const base = baseFindingsForChannels.filter((f) => {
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
      return matchesSource && matchesMention;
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
    baseFindingsForChannels,
    sourceFilter,
    thresholdConfig,
    monitoredHandles,
    authorFreqMap,
    mentionCollectionOnly,
    sortBy,
  ]);

  const toggleSelectFinding = (id: string) => {
    setSelectedFindingIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const allVisibleSelected =
    filteredFindings.length > 0 &&
    filteredFindings.every((f) => selectedFindingIds.has(f.id));

  const toggleSelectAllVisible = () => {
    if (allVisibleSelected) {
      setSelectedFindingIds(new Set());
      return;
    }
    setSelectedFindingIds(new Set(filteredFindings.map((f) => f.id)));
  };

  const handleBulkStatus = async (status: FindingStatus) => {
    const ids = Array.from(selectedFindingIds);
    if (ids.length === 0 || isBulkProcessing) return;
    setIsBulkProcessing(true);
    try {
      if (onBulkUpdateFindingsStatus) {
        await onBulkUpdateFindingsStatus(ids, status);
      } else {
        for (const id of ids) {
          onUpdateFinding(id, { status });
        }
      }
      setSelectedFindingIds(new Set());
    } finally {
      setIsBulkProcessing(false);
    }
  };

  const handleAutoTriageAction = async (
    mode: 'apply_suggestions' | 'archive_generic_noise'
  ) => {
    if (isBulkProcessing) return;
    setIsBulkProcessing(true);
    try {
      if (onAutoTriageFindings) {
        await onAutoTriageFindings(mode);
      } else {
        for (const f of rawFindings) {
          const s = getSuggestionForFinding(f);
          if (mode === 'archive_generic_noise') {
            if (
              (s.suggestedStatus === 'Noise / Archived' &&
                s.confidence >= 0.85) ||
              isGenericNoiseFinding(f)
            ) {
              onUpdateFinding(f.id, { status: 'Noise / Archived' });
            }
          } else if (
            s.suggestedStatus !== 'Raw / Perlu Triage' &&
            s.confidence >= 0.72
          ) {
            onUpdateFinding(f.id, { status: s.suggestedStatus });
          }
        }
      }
    } finally {
      setIsBulkProcessing(false);
    }
  };

  const handleAddTag = (finding: Finding, tagValue?: string) => {
    const trimmed = (tagValue ?? newTagText).trim();
    if (trimmed && !finding.labels.includes(trimmed)) {
      onUpdateFinding(finding.id, { labels: [...finding.labels, trimmed] });
    }
    setNewTagText('');
    setAddingTagForId(null);
  };

  const handleExportCsv = async () => {
    if (isExportingCsv || filteredFindings.length === 0) return;
    setIsExportingCsv(true);
    try {
      let csvText = '';
      const today = new Date().toISOString().slice(0, 10);
      const slug = (versionLabel || 'riset')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '');
      let filename = `signal-temuan-${slug || 'riset'}-${today}.csv`;

      if (DATA_MODE === 'api' && versionId) {
        const params = new URLSearchParams();
        if (anonymizeExport) params.set('anonymize', '1');
        if (selectedKeywordId !== 'All') params.set('keywordId', selectedKeywordId);
        if (statusFilter !== 'All') params.set('status', statusFilter);
        if (sourceFilter !== 'All') params.set('source', sourceFilter);
        if (searchQuery.trim()) params.set('q', searchQuery.trim());
        if (mentionCollectionOnly) {
          params.set('codes', filteredFindings.map((f) => f.id).join(','));
        }
        const res = await apiFetch<{ filename: string; csv: string }>(
          `/versions/${versionId}/findings/export?${params.toString()}`
        );
        csvText = res.csv;
        if (res.filename) filename = res.filename;
      } else {
        csvText = buildFindingsCsv(filteredFindings, {
          anonymizeAuthors: anonymizeExport,
        });
      }

      const blob = new Blob([csvText], {
        type: 'text/csv;charset=utf-8;',
      });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = filename;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      notify({
        type: 'error',
        title: 'Export CSV Gagal',
        source: 'Hasil Temuan',
        message:
          err instanceof Error
            ? err.message
            : 'Gagal export data temuan ke CSV.',
      });
    } finally {
      setIsExportingCsv(false);
    }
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
            <h3 className="text-base font-bold text-[#121224]">
              Belum ada temuan di versi ini
            </h3>
            <p className="text-[13px] text-[#5B5A6E] leading-relaxed">
              Tarik data dari media sosial, jurnal OpenAlex, atau impor CSV untuk mulai memilah temuan.
            </p>
          </div>
          <Button
            variant="primary"
            size="lg"
            leadingIcon={<Plus className="w-4 h-4" />}
            onClick={onOpenIntakeModal}
          >
            Tambah Keyword
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full bg-[#F4EFE2]">
      {/* Row 1: Search, Keyword Select & Main Actions */}
      <div className="px-6 py-2.5 border-b border-[#DFD7C5] bg-[#EFE9DA]/85 flex flex-wrap items-center justify-between gap-2.5">
        {/* Left: Search + Compact Keyword Select */}
        <div className="flex flex-wrap items-center gap-2 min-w-0 flex-1">
          <div className="relative w-full sm:w-64">
            <Search className="w-3.5 h-3.5 text-[#5B5A6E] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => onSearchQueryChange(e.target.value)}
              placeholder="Cari temuan atau penulis..."
              className="w-full h-9 bg-[#FCFBF7] border border-[#D5CCB8] rounded-lg pl-8 pr-3 text-xs text-[#121224] placeholder:text-[#5B5A6E] focus:outline-none focus:border-[#1D28F2]"
            />
          </div>

          <div className="relative shrink-0">
            <select
              value={selectedKeywordId}
              onChange={(e) => onSelectKeywordId(e.target.value)}
              aria-label="Filter keyword"
              className="appearance-none h-9 bg-[#FCFBF7] border border-[#D5CCB8] rounded-lg pl-3 pr-8 text-xs font-semibold text-[#121224] focus:outline-none focus:border-[#1D28F2] cursor-pointer max-w-[230px] truncate"
            >
              <option value="All">Semua Keyword ({findings.length})</option>
              {versionKeywords.map((kw) => {
                const count = findings.filter((f) => f.keywordId === kw.id).length;
                return (
                  <option key={kw.id} value={kw.id}>
                    {kw.query} ({count})
                  </option>
                );
              })}
            </select>
            <ChevronDown
              aria-hidden="true"
              className="w-3.5 h-3.5 pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[#6B645C]"
            />
          </div>

          {statusFilter !== 'All' && onStatusFilterChange && (
            <button
              type="button"
              onClick={() => onStatusFilterChange('All')}
              className="inline-flex items-center gap-1 h-9 px-2.5 rounded-lg text-xs font-medium bg-[#FCFBF7] text-[#121224] border border-[#DFD7C5] hover:bg-[#F4EFE2] transition-colors cursor-pointer"
            >
              <span>Filter: {statusFilter}</span>
              <X className="w-3 h-3" />
            </button>
          )}
        </div>

        {/* Right: Pilih + Aksi & AI Dropdown + Triage Cepat CTA */}
        <div className="flex items-center gap-2 shrink-0">
          {filteredFindings.length > 0 && (
            <button
              type="button"
              onClick={() => {
                if (isSelectionMode || selectedFindingIds.size > 0) {
                  setIsSelectionMode(false);
                  setSelectedFindingIds(new Set());
                } else {
                  setIsSelectionMode(true);
                }
              }}
              className={`inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border text-xs font-semibold cursor-pointer transition-colors ${
                isSelectionMode || selectedFindingIds.size > 0
                  ? 'bg-[#EEF0FF] border-[#1D28F2] text-[#1D28F2]'
                  : 'bg-[#FCFBF7] border-[#D5CCB8] text-[#4A4754] hover:bg-[#F4EFE2] hover:text-[#121224]'
              }`}
            >
              {isSelectionMode || selectedFindingIds.size > 0 ? (
                <CheckSquare className="w-3.5 h-3.5" aria-hidden="true" />
              ) : (
                <Square className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span>Pilih</span>
            </button>
          )}

          {/* Dropdown Aksi & AI */}
          <div className="relative" ref={actionsMenuRef}>
            <button
              type="button"
              aria-haspopup="menu"
              aria-expanded={isActionsMenuOpen}
              onClick={() => setIsActionsMenuOpen((prev) => !prev)}
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-[#D5CCB8] bg-[#FCFBF7] hover:bg-[#F4EFE2] text-xs font-semibold text-[#121224] transition-colors cursor-pointer"
            >
              <span>Aksi &amp; AI</span>
              <ChevronDown
                aria-hidden="true"
                className={`w-3.5 h-3.5 text-[#5B5A6E] transition-transform ${
                  isActionsMenuOpen ? 'rotate-180' : ''
                }`}
              />
            </button>

            {isActionsMenuOpen && (
              <div
                role="menu"
                className="absolute right-0 top-full mt-1.5 z-40 w-64 rounded-xl border border-[#DFD7C5] bg-[#FCFBF7] shadow-[0_14px_34px_rgba(18,18,36,0.16)] p-1.5 space-y-0.5"
              >
                <button
                  type="button"
                  role="menuitem"
                  disabled={isBulkProcessing || highConfidenceSuggestionCount === 0}
                  onClick={() => {
                    setIsActionsMenuOpen(false);
                    void handleAutoTriageAction('apply_suggestions');
                  }}
                  className="w-full px-2.5 py-2 rounded-lg text-left text-xs font-medium text-[#121224] hover:bg-[#F4EFE2] flex items-center justify-between gap-2 transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                >
                  <span className="inline-flex items-center gap-2 min-w-0">
                    <Check className="w-3.5 h-3.5 text-[#1D28F2] shrink-0" />
                    <span className="truncate">Terapkan Saran AI Lokal</span>
                  </span>
                  <span className="font-mono text-[11px] font-semibold text-[#5B5A6E] tabular-nums">
                    ({highConfidenceSuggestionCount})
                  </span>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  disabled={isBulkProcessing || genericNoiseCount === 0}
                  onClick={() => {
                    setIsActionsMenuOpen(false);
                    void handleAutoTriageAction('archive_generic_noise');
                  }}
                  className="w-full px-2.5 py-2 rounded-lg text-left text-xs font-medium text-[#121224] hover:bg-[#F4EFE2] flex items-center justify-between gap-2 transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                >
                  <span className="inline-flex items-center gap-2 min-w-0">
                    <Archive className="w-3.5 h-3.5 text-[#5B5A6E] shrink-0" />
                    <span className="truncate">Arsipkan Noise Generik</span>
                  </span>
                  <span className="font-mono text-[11px] font-semibold text-[#5B5A6E] tabular-nums">
                    ({genericNoiseCount})
                  </span>
                </button>

                <div className="my-1 border-t border-[#EFE9DA]" />

                <label
                  role="menuitemcheckbox"
                  aria-checked={anonymizeExport}
                  className="w-full px-2.5 py-2 rounded-lg text-xs font-medium text-[#121224] hover:bg-[#F4EFE2] flex items-center justify-between gap-2 cursor-pointer"
                  title="Ganti username/penulis dengan alias HMAC konsisten di file CSV"
                >
                  <span className="inline-flex items-center gap-2 min-w-0">
                    <EyeOff className="w-3.5 h-3.5 text-[#5B5A6E] shrink-0" />
                    <span>Samarkan Penulis</span>
                  </span>
                  <input
                    type="checkbox"
                    checked={anonymizeExport}
                    onChange={(e) => setAnonymizeExport(e.target.checked)}
                    className="accent-[#1D28F2] cursor-pointer"
                  />
                </label>

                <button
                  type="button"
                  role="menuitem"
                  disabled={isExportingCsv || filteredFindings.length === 0}
                  onClick={() => {
                    setIsActionsMenuOpen(false);
                    void handleExportCsv();
                  }}
                  className="w-full px-2.5 py-2 rounded-lg text-left text-xs font-medium text-[#121224] hover:bg-[#F4EFE2] flex items-center justify-between gap-2 transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                >
                  <span className="inline-flex items-center gap-2 min-w-0">
                    <Download className="w-3.5 h-3.5 text-[#5B5A6E] shrink-0" />
                    <span>{isExportingCsv ? 'Menyiapkan...' : 'Export CSV'}</span>
                  </span>
                  <span className="font-mono text-[11px] text-[#5B5A6E] tabular-nums">
                    ({filteredFindings.length})
                  </span>
                </button>

                <div className="my-1 border-t border-[#EFE9DA]" />

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setIsActionsMenuOpen(false);
                    setIsManualModalOpen(true);
                  }}
                  className="w-full px-2.5 py-2 rounded-lg text-left text-xs font-semibold text-[#1D28F2] hover:bg-[#EEF0FF] flex items-center gap-2 transition-colors cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5 shrink-0" />
                  <span>Tambah Manual</span>
                </button>
              </div>
            )}
          </div>

          {rawCount > 0 && (
            <Button
              variant="primary"
              size="sm"
              className="h-9"
              leadingIcon={<Zap className="w-3.5 h-3.5" />}
              onClick={() => setIsQuickTriageOpen(true)}
            >
              Triage Cepat ({rawCount} Raw)
            </Button>
          )}
        </div>
      </div>

      {/* Row 2: Channel Filter Pills with Counts + Sort & View Toggle */}
      <div className="px-6 py-2 border-b border-[#DFD7C5] flex flex-wrap items-center justify-between gap-2.5 bg-[#EFE9DA]/50">
        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            type="button"
            onClick={() => setSourceFilter('All')}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
              sourceFilter === 'All'
                ? 'bg-[#1D28F2] text-white shadow-xs'
                : 'bg-[#FCFBF7] text-[#4A4754] border border-[#DFD7C5] hover:text-[#121224] hover:bg-[#F4EFE2]'
            }`}
          >
            <span>Semua</span>
            <span
              className={`font-mono text-[10.5px] tabular-nums ${
                sourceFilter === 'All' ? 'text-white/90' : 'text-[#5B5A6E]'
              }`}
            >
              {baseFindingsForChannels.length}
            </span>
          </button>

          {visibleChannelOptions.map((opt) => {
            const active = sourceFilter === opt.value;
            const count = sourceCounts.get(opt.value) ?? 0;
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => setSourceFilter(opt.value)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#1D28F2] text-white shadow-xs'
                    : 'bg-[#FCFBF7] text-[#4A4754] border border-[#DFD7C5] hover:text-[#121224] hover:bg-[#F4EFE2]'
                }`}
              >
                <SourceIcon source={opt.value} className="w-3.5 h-3.5 shrink-0" />
                <span>{opt.shortLabel}</span>
                <span
                  className={`font-mono text-[10.5px] tabular-nums ${
                    active ? 'text-white/90' : 'text-[#5B5A6E]'
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}

          {/* Mention & Priority Pill */}
          <button
            type="button"
            onClick={() => setMentionCollectionOnly((prev) => !prev)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
              mentionCollectionOnly
                ? 'bg-[#1D28F2] text-white border-[#1D28F2] shadow-xs'
                : 'bg-[#FCFBF7] text-[#4A4754] border-[#DFD7C5] hover:bg-[#F4EFE2] hover:text-[#121224]'
            }`}
          >
            <AtSign className="w-3.5 h-3.5" />
            <span>Prioritas &amp; Mention</span>
            <span
              className={`font-mono text-[10.5px] tabular-nums ${
                mentionCollectionOnly ? 'text-white/90' : 'text-[#5B5A6E]'
              }`}
            >
              {mentionCollectionCount}
            </span>
          </button>
        </div>

        <div className="flex items-center gap-2 shrink-0">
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
              className="appearance-none h-8 bg-[#FCFBF7] border border-[#D5CCB8] rounded-lg pl-8 pr-7 text-xs text-[#121224] font-medium focus:outline-none focus:border-[#1D28F2] cursor-pointer"
            >
              <option value="newest">Terbaru</option>
              <option value="score">Skor Tertinggi</option>
              <option value="likes">Likes Terbanyak</option>
              <option value="interactions">Interaksi Tertinggi</option>
            </select>
            <ChevronDown
              aria-hidden="true"
              className="w-3.5 h-3.5 pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-[#6B645C]"
            />
          </div>

          {/* Kartu | Daftar Toggle */}
          <div className="inline-flex items-center rounded-lg bg-[#EFE9DA] p-0.5 border border-[#DFD7C5]">
            <button
              type="button"
              onClick={() => setViewMode('cards')}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold transition-all cursor-pointer ${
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
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold transition-all cursor-pointer ${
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

      {/* Contextual Selection Helper Bar (only when Pilih mode is active or items selected) */}
      {(isSelectionMode || selectedFindingIds.size > 0) && (
        <div className="px-6 py-2 border-b border-[#DFD7C5] bg-[#EEF0FF]/70 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2.5">
            <span className="font-semibold text-[#121224] tabular-nums">
              {selectedFindingIds.size > 0
                ? `${selectedFindingIds.size} temuan dipilih`
                : 'Mode pilih aktif — klik kotak pada kartu atau daftar'}
            </span>
            {filteredFindings.length > 0 && (
              <button
                type="button"
                onClick={toggleSelectAllVisible}
                className="font-semibold text-[#1D28F2] hover:underline cursor-pointer"
              >
                {allVisibleSelected
                  ? 'Batal Pilih Semua'
                  : `Pilih Tampak (${filteredFindings.length})`}
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={() => {
              setSelectedFindingIds(new Set());
              setIsSelectionMode(false);
            }}
            className="text-xs font-medium text-[#5B5A6E] hover:text-[#121224] cursor-pointer"
          >
            Selesai
          </button>
        </div>
      )}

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
              const verifiedMentionHandle = findVerifiedMentionHandle(
                finding,
                monitoredHandles
              );
              const decodedQuoteText = decodeHtmlEntities(finding.quote);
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
                  {/* Card Header: Checkbox + Brand Logo + ID + Status */}
                  <div className="flex items-start justify-between gap-2">
                    <div
                      className="relative flex items-center gap-2 flex-wrap"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {(isSelectionMode || selectedFindingIds.size > 0) && (
                        <button
                          type="button"
                          onClick={() => toggleSelectFinding(finding.id)}
                          aria-label={`Pilih ${finding.id}`}
                          className={`p-0.5 rounded cursor-pointer transition-colors ${
                            selectedFindingIds.has(finding.id)
                              ? 'text-[#1D28F2]'
                              : 'text-[#8C8798] hover:text-[#121224]'
                          }`}
                        >
                          {selectedFindingIds.has(finding.id) ? (
                            <CheckSquare className="w-4 h-4" />
                          ) : (
                            <Square className="w-4 h-4" />
                          )}
                        </button>
                      )}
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

                      {finding.status === 'Raw / Perlu Triage' && (() => {
                        const s = getSuggestionForFinding(finding);
                        if (s.confidence < 0.72 || s.suggestedStatus === 'Raw / Perlu Triage') {
                          return null;
                        }
                        const badgeCls =
                          s.suggestedStatus === 'Pain Point'
                            ? 'bg-rose-50 text-rose-700 border-rose-200'
                            : s.suggestedStatus === 'Workaround'
                            ? 'bg-amber-50 text-amber-800 border-amber-200'
                            : s.suggestedStatus === 'Positif / Delighter'
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : 'bg-[#EFE9DA] text-[#5B5A6E] border-[#D5CCB8]';
                        return (
                          <button
                            type="button"
                            onClick={() =>
                              triggerTriageUpdate(finding.id, s.suggestedStatus)
                            }
                            title={`${s.reason} — klik untuk terapkan (${Math.round(s.confidence * 100)}%)`}
                            className={`px-2 py-0.5 rounded-full border text-[10px] font-semibold cursor-pointer hover:opacity-85 ${badgeCls}`}
                          >
                            Saran: {s.suggestedStatus === 'Noise / Archived' ? 'Noise Generik' : s.suggestedStatus}
                          </button>
                        );
                      })()}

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
                        <HighlightQuote text={decodedQuoteText} keywords={keywords} />
                      ) : (
                        decodedQuoteText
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
                        {verifiedMentionHandle && (
                          <span className="inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-[10.5px] font-bold bg-[#F4EFE2] text-[#1A1AFF] border border-[#1A1AFF]">
                            <AtSign className="w-2.5 h-2.5" />
                            {verifiedMentionHandle.replace(/^@/, '')}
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
                                Tambah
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
                                {(isSelectionMode || selectedFindingIds.size > 0) && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      toggleSelectFinding(finding.id);
                                    }}
                                    aria-label={`Pilih ${finding.id}`}
                                    className={`p-0.5 rounded cursor-pointer shrink-0 ${
                                      selectedFindingIds.has(finding.id)
                                        ? 'text-[#1D28F2]'
                                        : 'text-[#8C8798] hover:text-[#121224]'
                                    }`}
                                  >
                                    {selectedFindingIds.has(finding.id) ? (
                                      <CheckSquare className="w-4 h-4" />
                                    ) : (
                                      <Square className="w-4 h-4" />
                                    )}
                                  </button>
                                )}
                                <SourceIcon
                                  source={finding.source}
                                  className="w-4 h-4 shrink-0"
                                />
                                <span className="text-xs font-mono font-bold text-[#5B5A6E] shrink-0">
                                  {finding.id}
                                </span>
                                <p className="text-[13px] text-[#121224] truncate">
                                  <HighlightQuote
                                    text={decodeHtmlEntities(finding.quote)}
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
          if (onBulkUpdateFindingsStatus) {
            void onBulkUpdateFindingsStatus(ids, status);
          } else {
            ids.forEach((id) => onUpdateFinding(id, { status }));
          }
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
                <option value="Facebook">Facebook</option>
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

      {/* Floating Bulk Action Bar */}
      {selectedFindingIds.size > 0 && (
        <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-40 max-w-[calc(100vw-24px)] px-4 py-2.5 rounded-2xl bg-[#EFE9DA] text-[#121224] border border-[#DFD7C5] shadow-[0_14px_34px_rgba(18,18,36,0.16)] flex flex-wrap items-center gap-2">
          <span className="text-xs font-bold px-2 py-0.5 rounded-md bg-[#FCFBF7] border border-[#DFD7C5] text-[#121224] tabular-nums">
            {selectedFindingIds.size} dipilih
          </span>
          <button
            type="button"
            disabled={isBulkProcessing}
            onClick={() => void handleBulkStatus('Pain Point')}
            className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-semibold cursor-pointer disabled:opacity-50"
          >
            Tandai Pain Point
          </button>
          <button
            type="button"
            disabled={isBulkProcessing}
            onClick={() => void handleBulkStatus('Workaround')}
            className="px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-semibold cursor-pointer disabled:opacity-50"
          >
            Tandai Workaround
          </button>
          <button
            type="button"
            disabled={isBulkProcessing}
            onClick={() => void handleBulkStatus('Positif / Delighter')}
            className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold cursor-pointer disabled:opacity-50"
          >
            Tandai Positif
          </button>
          <button
            type="button"
            disabled={isBulkProcessing}
            onClick={() => void handleBulkStatus('Noise / Archived')}
            className="px-2.5 py-1 rounded-lg bg-[#E5DDD0] hover:bg-[#D8CEBE] text-[#121224] text-[11px] font-semibold cursor-pointer disabled:opacity-50"
          >
            Jadikan Noise
          </button>
          <button
            type="button"
            disabled={isBulkProcessing}
            onClick={() => {
              setSelectedFindingIds(new Set());
              setIsSelectionMode(false);
            }}
            className="px-2 py-1 rounded-lg text-[11px] font-medium text-[#5B5A6E] hover:text-[#121224] cursor-pointer"
          >
            Batal
          </button>
        </div>
      )}
    </div>
  );
}
