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
  Clock,
  Download,
  Heart,
  Info,
  Keyboard,
  LayoutGrid,
  List,
  Loader2,
  MessageCircle,
  Plus,
  RotateCcw,
  Search,
  Share2,
  Square,
  Upload,
  Wrench,
  X,
} from 'lucide-react';
import { Button, Dialog, InfoTooltip, Input, Select, Textarea } from '@/components/ui';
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
  AiBulkJobStateDto,
  buildAuthorFrequencyMap,
  buildFindingsCsv,
  calculateFindingScore,
  classifyFindingHeuristic,
  decodeHtmlEntities,
  extractContentMentions,
  fromSentimentLabelToStatus,
  getFindingDisplayStatusLabel,
  getFindingShortStatusLabel,
  getQuadrantDisplayLabel,
  hasContentMention,
  isFindingIncludedInAnalysis,
  isGenericNoiseFinding,
  toSentimentLabel,
} from '@signal/shared';
import { apiFetch, DATA_MODE } from '@/lib/apiClient';
import { AiJobProgressBanner } from './AiJobProgressBanner';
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
  projectName?: string;
  projectDescription?: string;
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
  onBulkUpdateFindingsAnalysis?: (
    findingIds: string[],
    isIncludedInAnalysis: boolean
  ) => Promise<void> | void;
  isReclustering?: boolean;
  activeAiJob?: AiBulkJobStateDto | null;
  recentlyAiUpdatedIds?: string[];
  cancellingAiJobId?: string | null;
  onCancelAiJob?: (job: AiBulkJobStateDto) => Promise<void> | void;
  onDismissAiJob?: (job: AiBulkJobStateDto) => void;
  onOpenSettings?: () => void;
  hasExternalAi?: boolean;
  onAutoTriageFindings?: (
    mode: 'apply_suggestions' | 'archive_generic_noise' | 'ai_classify'
  ) => Promise<void> | void;
  onImportSynthesisJson?: (file: File) => Promise<void>;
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

const SOCIAL_METRIC_SOURCES = new Set<SourcePlatform>([
  'TikTok',
  'Instagram',
  'X / Twitter',
  'Threads',
  'Facebook',
]);

function extractPlayStoreRating(finding: Finding): string | null {
  const candidates = [finding.author, ...finding.labels, finding.quote];
  for (const text of candidates) {
    if (!text) continue;
    const match =
      text.match(/\bRating\s+(\d+(?:[.,]\d+)?)\s*\/\s*5\b/i) ||
      text.match(/★\s*(\d+(?:[.,]\d+)?)/);
    if (match) {
      const parsed = parseFloat(match[1].replace(',', '.'));
      if (Number.isFinite(parsed) && parsed > 0 && parsed <= 5) {
        return parsed.toFixed(1);
      }
    }
  }
  return null;
}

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
  projectName,
  projectDescription,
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
  onBulkUpdateFindingsAnalysis,
  isReclustering = false,
  activeAiJob = null,
  recentlyAiUpdatedIds = [],
  cancellingAiJobId = null,
  onCancelAiJob,
  onDismissAiJob,
  onOpenSettings,
  hasExternalAi = false,
  onAutoTriageFindings,
  onImportSynthesisJson,
  onOpenIntakeModal,
  onGoToEmpathyMap,
}: FindingsTabProps) {
  const [viewMode, setViewMode] = useState<'cards' | 'list'>('cards');
  const [sourceFilter, setSourceFilter] = useState<'All' | SourcePlatform>('All');
  const [analysisOnlyFilter, setAnalysisOnlyFilter] = useState(false);
  const [sentimentFilter, setSentimentFilter] = useState<
    'All' | 'Pain Point' | 'Workaround' | 'Positif / Delighter'
  >('All');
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
  const [isExportingCsv, setIsExportingCsv] = useState(false);
  const [isImportingJson, setIsImportingJson] = useState(false);
  const importJsonInputRef = useRef<HTMLInputElement>(null);
  const [selectedFindingIds, setSelectedFindingIds] = useState<Set<string>>(
    new Set()
  );
  const [isActionsMenuOpen, setIsActionsMenuOpen] = useState(false);
  const [isBulkProcessing, setIsBulkProcessing] = useState(false);
  const actionsMenuRef = useRef<HTMLDivElement>(null);

  const triggerTriageUpdate = (id: string, status: FindingStatus) => {
    const sentimentLabel =
      status === 'Noise / Archived' ? undefined : toSentimentLabel(status);
    onUpdateFinding(id, {
      status,
      ...(status === 'Noise / Archived'
        ? { isIncludedInAnalysis: false }
        : { sentimentLabel }),
    });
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
  const archivedCount = findings.filter(
    (f) => f.status === 'Noise / Archived'
  ).length;
  const painCount = findings.filter((f) => f.status === 'Pain Point').length;
  const workaroundCount = findings.filter((f) => f.status === 'Workaround').length;
  const positiveCount = findings.filter(
    (f) => f.status === 'Positif / Delighter'
  ).length;
  const activeCount = findings.length - archivedCount;
  const labeledCount = painCount + workaroundCount + positiveCount;
  const analysisIncludedCount = findings.filter((f) =>
    isFindingIncludedInAnalysis(f)
  ).length;

  const activeSentimentFilter:
    | 'All'
    | 'Pain Point'
    | 'Workaround'
    | 'Positif / Delighter' =
    statusFilter === 'Pain Point' ||
    statusFilter === 'Workaround' ||
    statusFilter === 'Positif / Delighter'
      ? statusFilter
      : sentimentFilter;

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
      projectContext: {
        name: projectName,
        description: projectDescription,
      },
      isDirectTag: f.isDirectTag,
    });
  };

  const genericNoiseCount = useMemo(
    () =>
      rawFindings.filter((f) => {
        const s = getSuggestionForFinding(f);
        return (
          (s.suggestedStatus === 'Noise / Archived' && s.confidence >= 0.85) ||
          isGenericNoiseFinding(f, thresholdConfig.noiseKeywords)
        );
      }).length,
    [rawFindings, thresholdConfig.noiseKeywords, projectName, projectDescription]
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

  const { activeMentionCount, rawMentionCount, archivedMentionCount } = useMemo(() => {
    let active = 0;
    let raw = 0;
    let archived = 0;
    for (const f of findings) {
      if (!hasContentMention(f.quote)) continue;
      if (f.status === 'Noise / Archived') {
        archived += 1;
      } else {
        active += 1;
        if (f.status === 'Raw / Perlu Triage') {
          raw += 1;
        }
      }
    }
    return {
      activeMentionCount: active,
      rawMentionCount: raw,
      archivedMentionCount: archived,
    };
  }, [findings]);

  const displayedMentionCount =
    statusFilter === 'Raw / Perlu Triage'
      ? rawMentionCount
      : statusFilter === 'Noise / Archived'
        ? archivedMentionCount
        : activeMentionCount;

  const baseFindingsForChannels = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    return findings.filter((f) => {
      const matchesKeyword =
        selectedKeywordId === 'All' || f.keywordId === selectedKeywordId;
      const matchesStatus =
        statusFilter === 'Noise / Archived'
          ? f.status === 'Noise / Archived'
          : statusFilter === 'Raw / Perlu Triage'
            ? f.status === 'Raw / Perlu Triage'
            : f.status !== 'Noise / Archived';
      const matchesSentiment =
        statusFilter === 'Noise / Archived' ||
        statusFilter === 'Raw / Perlu Triage' ||
        activeSentimentFilter === 'All' ||
        f.status === activeSentimentFilter;
      const matchesAnalysis =
        !analysisOnlyFilter || isFindingIncludedInAnalysis(f);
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
        matchesSentiment &&
        matchesAnalysis &&
        matchesQuery
      );
    });
  }, [
    findings,
    selectedKeywordId,
    statusFilter,
    activeSentimentFilter,
    analysisOnlyFilter,
    searchQuery,
  ]);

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
      const matchesMention =
        !mentionCollectionOnly || hasContentMention(f.quote);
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

  useEffect(() => {
    setSelectedFindingIds(new Set());
  }, [
    statusFilter,
    activeSentimentFilter,
    sourceFilter,
    selectedKeywordId,
    mentionCollectionOnly,
    analysisOnlyFilter,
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
          onUpdateFinding(id, {
            status,
            ...(status === 'Noise / Archived'
              ? { isIncludedInAnalysis: false }
              : { sentimentLabel: toSentimentLabel(status) }),
          });
        }
      }
      setSelectedFindingIds(new Set());
    } finally {
      setIsBulkProcessing(false);
    }
  };

  // Selected raw findings whose local suggestion is confident enough to show a "Saran" badge.
  const selectedSuggestionGroups = (() => {
    const groups = new Map<FindingStatus, string[]>();
    for (const id of selectedFindingIds) {
      const finding = findings.find((f) => f.id === id);
      if (!finding || finding.status !== 'Raw / Perlu Triage') continue;
      const s = getSuggestionForFinding(finding);
      if (s.confidence < 0.72 || s.suggestedStatus === 'Raw / Perlu Triage') continue;
      groups.set(s.suggestedStatus, [...(groups.get(s.suggestedStatus) || []), id]);
    }
    return groups;
  })();
  const selectedSuggestionCount = Array.from(
    selectedSuggestionGroups.values()
  ).reduce((sum, ids) => sum + ids.length, 0);

  const handleBulkAcceptSuggestions = async () => {
    if (selectedSuggestionCount === 0 || isBulkProcessing) return;
    setIsBulkProcessing(true);
    try {
      for (const [status, ids] of selectedSuggestionGroups) {
        if (onBulkUpdateFindingsStatus) {
          await onBulkUpdateFindingsStatus(ids, status);
        } else {
          for (const id of ids) {
            onUpdateFinding(id, {
              status,
              ...(status === 'Noise / Archived'
                ? { isIncludedInAnalysis: false }
                : { sentimentLabel: toSentimentLabel(status) }),
            });
          }
        }
      }
      setSelectedFindingIds(new Set());
    } finally {
      setIsBulkProcessing(false);
    }
  };

  const handleBulkAnalysis = async (include: boolean) => {
    const ids = Array.from(selectedFindingIds);
    if (ids.length === 0 || isBulkProcessing) return;
    setIsBulkProcessing(true);
    try {
      if (onBulkUpdateFindingsAnalysis) {
        await onBulkUpdateFindingsAnalysis(ids, include);
      } else {
        for (const id of ids) {
          onUpdateFinding(id, { isIncludedInAnalysis: include });
        }
      }
      setSelectedFindingIds(new Set());
    } finally {
      setIsBulkProcessing(false);
    }
  };

  const isAiTriageRunning = Boolean(
    activeAiJob &&
      (activeAiJob.status === 'running' || activeAiJob.status === 'queued')
  );

  const handleAutoTriageAction = async (
    mode: 'apply_suggestions' | 'archive_generic_noise' | 'ai_classify'
  ) => {
    if (isBulkProcessing || isAiTriageRunning) return;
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
              onUpdateFinding(f.id, {
                status: 'Noise / Archived',
                suggestionReason: s.reason,
              });
            }
          } else if (
            s.suggestedStatus !== 'Raw / Perlu Triage' &&
            s.confidence >= 0.72
          ) {
            onUpdateFinding(f.id, {
              status: s.suggestedStatus,
              suggestionReason: s.reason,
            });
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
        if (selectedKeywordId !== 'All') params.set('keywordId', selectedKeywordId);
        const exportStatus =
          statusFilter !== 'All'
            ? statusFilter
            : activeSentimentFilter !== 'All'
              ? activeSentimentFilter
              : 'All';
        if (exportStatus !== 'All') params.set('status', exportStatus);
        if (sourceFilter !== 'All') params.set('source', sourceFilter);
        if (searchQuery.trim()) params.set('q', searchQuery.trim());
        if (
          mentionCollectionOnly ||
          analysisOnlyFilter ||
          statusFilter === 'All'
        ) {
          params.set('codes', filteredFindings.map((f) => f.id).join(','));
        }
        const res = await apiFetch<{ filename: string; csv: string }>(
          `/versions/${versionId}/findings/export?${params.toString()}`
        );
        csvText = res.csv;
        if (res.filename) filename = res.filename;
      } else {
        csvText = buildFindingsCsv(filteredFindings);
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

  const manualFindingDialog = (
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
              <option value="Raw / Perlu Triage">Perlu Label Sentimen</option>
              <option value="Pain Point">Pain Point</option>
              <option value="Workaround">Workaround</option>
              <option value="Positif / Delighter">Positif</option>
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
  );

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
          <div className="flex flex-wrap items-center justify-center gap-2">
            <Button
              variant="primary"
              size="lg"
              leadingIcon={<Plus className="w-4 h-4" />}
              onClick={onOpenIntakeModal}
            >
              Tambah Keyword
            </Button>
            <Button
              variant="secondary"
              size="lg"
              leadingIcon={<Plus className="w-4 h-4" />}
              onClick={() => setIsManualModalOpen(true)}
            >
              Tambah Manual
            </Button>
          </div>
        </div>
        {manualFindingDialog}
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full bg-[#F4EFE2]">
      {/* Baris 1: Search, Sumber, Keyword, Sort, View Toggle & Main Actions */}
      <div className="px-5 sm:px-6 py-2.5 border-b border-[#DFD7C5] bg-[#EFE9DA]/85 flex flex-wrap 2xl:flex-nowrap items-center justify-between gap-2">
        {/* Left: Search + Compact Dropdowns */}
        <div className="flex flex-wrap lg:flex-nowrap items-center gap-1.5 min-w-0">
          <div className="relative w-full sm:w-[155px] xl:w-[175px] shrink-0">
            <Search className="w-3.5 h-3.5 text-[#5B5A6E] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => onSearchQueryChange(e.target.value)}
              placeholder="Cari temuan..."
              className="w-full h-9 bg-[#FCFBF7] border border-[#D5CCB8] rounded-lg pl-8 pr-2.5 text-xs text-[#121224] placeholder:text-[#5B5A6E] focus:outline-none focus:border-[#1D28F2]"
            />
          </div>

          <div className="relative inline-flex items-center shrink-0">
            <select
              value={sourceFilter}
              onChange={(e) =>
                setSourceFilter(e.target.value as 'All' | SourcePlatform)
              }
              aria-label="Filter sumber"
              className="appearance-none h-9 bg-[#FCFBF7] border border-[#D5CCB8] hover:border-[#B9B6CC] rounded-lg pl-3 pr-8 text-xs font-semibold text-[#121224] focus:outline-none focus:border-[#1D28F2] cursor-pointer max-w-[210px] truncate transition-colors"
            >
              <option value="All">
                Semua Sumber ({baseFindingsForChannels.length})
              </option>
              {visibleChannelOptions.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.shortLabel} ({sourceCounts.get(opt.value) ?? 0})
                </option>
              ))}
            </select>
            <ChevronDown
              aria-hidden="true"
              className="w-3.5 h-3.5 pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[#5B5A6E]"
            />
          </div>

          <div className="relative inline-flex items-center shrink-0">
            <select
              value={selectedKeywordId}
              onChange={(e) => onSelectKeywordId(e.target.value)}
              aria-label="Filter keyword"
              className="appearance-none h-9 bg-[#FCFBF7] border border-[#D5CCB8] hover:border-[#B9B6CC] rounded-lg pl-3 pr-8 text-xs font-semibold text-[#121224] focus:outline-none focus:border-[#1D28F2] cursor-pointer max-w-[220px] truncate transition-colors"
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
              className="w-3.5 h-3.5 pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[#5B5A6E]"
            />
          </div>

          {/* Sort Dropdown */}
          <div className="relative inline-flex items-center shrink-0">
            <ArrowUpDown className="w-3.5 h-3.5 text-[#5B5A6E] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <select
              value={sortBy}
              onChange={(e) =>
                setSortBy(
                  e.target.value as 'newest' | 'score' | 'likes' | 'interactions'
                )
              }
              aria-label="Urutkan Temuan"
              className="appearance-none h-9 bg-[#FCFBF7] border border-[#D5CCB8] hover:border-[#B9B6CC] rounded-lg pl-8 pr-8 text-xs text-[#121224] font-medium focus:outline-none focus:border-[#1D28F2] cursor-pointer max-w-[180px] truncate transition-colors"
            >
              <option value="newest">Terbaru</option>
              <option value="score">Skor Tertinggi</option>
              <option value="likes">Likes Terbanyak</option>
              <option value="interactions">Interaksi Tertinggi</option>
            </select>
            <ChevronDown
              aria-hidden="true"
              className="w-3.5 h-3.5 pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[#5B5A6E]"
            />
          </div>
        </div>

        {/* Right: Reclustering badge + Kartu|Daftar + Aksi Lainnya Dropdown + Pilah Manual + Labeli Otomatis */}
        <div className="flex flex-wrap lg:flex-nowrap items-center gap-1.5 shrink-0">
          {isReclustering && (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#EEF0FF] border border-[#CFD6FF] text-[11px] font-semibold text-[#1D28F2]">
              <Loader2 className="w-3 h-3 animate-spin" />
              <span>Sinkron klaster...</span>
            </span>
          )}

          {/* Kartu | Daftar Toggle */}
          <div className="inline-flex items-center h-9 rounded-lg bg-[#F4EFE2] p-0.5 border border-[#D5CCB8]">
            <button
              type="button"
              onClick={() => setViewMode('cards')}
              className={`inline-flex items-center gap-1 h-full px-2 rounded-md text-xs font-semibold transition-all cursor-pointer ${
                viewMode === 'cards'
                  ? 'bg-[#EEF0FF] text-[#1D28F2] border border-[#CFD6FF]'
                  : 'text-[#4A4754] border border-transparent hover:text-[#121224]'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              <span>Kartu</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('list')}
              className={`inline-flex items-center gap-1 h-full px-2 rounded-md text-xs font-semibold transition-all cursor-pointer ${
                viewMode === 'list'
                  ? 'bg-[#EEF0FF] text-[#1D28F2] border border-[#CFD6FF]'
                  : 'text-[#4A4754] border border-transparent hover:text-[#121224]'
              }`}
            >
              <List className="w-3.5 h-3.5" />
              <span>Daftar</span>
            </button>
          </div>

          {/* Dropdown Aksi Lainnya + Pilah Manual + Labeli Otomatis */}
          <div data-tour="findings-primary-action" className="inline-flex items-center gap-1.5">
          <div className="relative" ref={actionsMenuRef}>
            <button
              type="button"
              aria-haspopup="menu"
              aria-expanded={isActionsMenuOpen}
              onClick={() => setIsActionsMenuOpen((prev) => !prev)}
              className="inline-flex items-center gap-1.5 h-9 px-2.5 rounded-lg border border-[#D5CCB8] bg-[#FCFBF7] hover:bg-[#F4EFE2] text-xs font-semibold text-[#121224] transition-colors cursor-pointer"
            >
              <span>Aksi Lainnya</span>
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
                  disabled={
                    isBulkProcessing || isAiTriageRunning || genericNoiseCount === 0
                  }
                  title="Saring otomatis balasan CS resmi, spam/scam WA palsu, promo/tutorial kreator, & pujian generik langsung di server tanpa kuota API"
                  onClick={() => {
                    setIsActionsMenuOpen(false);
                    void handleAutoTriageAction('archive_generic_noise');
                  }}
                  className="w-full px-2.5 py-2 rounded-lg text-left text-xs font-medium text-[#121224] hover:bg-[#F4EFE2] flex items-center justify-between gap-2 transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                >
                  <span className="inline-flex items-center gap-2 min-w-0">
                    <Archive className="w-3.5 h-3.5 text-[#5B5A6E] shrink-0" />
                    <span className="truncate">Saring Noise, CS &amp; Spam</span>
                  </span>
                  <span className="font-mono text-[11px] font-semibold text-[#5B5A6E] tabular-nums">
                    ({genericNoiseCount})
                  </span>
                </button>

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

                {onImportSynthesisJson && (
                  <button
                    type="button"
                    role="menuitem"
                    disabled={isImportingJson}
                    onClick={() => {
                      setIsActionsMenuOpen(false);
                      importJsonInputRef.current?.click();
                    }}
                    className="w-full px-2.5 py-2 rounded-lg text-left text-xs font-medium text-[#121224] hover:bg-[#F4EFE2] flex items-center justify-between gap-2 transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                  >
                    <span className="inline-flex items-center gap-2 min-w-0">
                      {isImportingJson ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-[#1D28F2] shrink-0" />
                      ) : (
                        <Upload className="w-3.5 h-3.5 text-[#5B5A6E] shrink-0" />
                      )}
                      <span className="truncate">
                        {isImportingJson
                          ? 'Mengimpor JSON...'
                          : 'Import Hasil Analisa (JSON)'}
                      </span>
                    </span>
                  </button>
                )}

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
            <>
              <Button
                variant="secondary"
                size="sm"
                className="h-9"
                leadingIcon={
                  <Keyboard
                    className="w-3.5 h-3.5 text-[#5B5A6E]"
                    aria-hidden="true"
                  />
                }
                title="Buka Mode Pilah Manual cepat memakai shortcut keyboard 1-4 (tanpa AI)"
                onClick={() => setIsQuickTriageOpen(true)}
              >
                Pilah Manual
              </Button>
              <Button
                variant="primary"
                size="sm"
                className="h-9"
                disabled={isBulkProcessing || isAiTriageRunning || !hasExternalAi}
                title={
                  !hasExternalAi
                    ? 'LLM Eksternal belum dikonfigurasi. Buka Pengaturan > Koneksi AI untuk mengisi API Key atau Endpoint'
                    : 'Jalankan Smart Pre-Filter noise/CS lalu labeli sisa temuan (@4/batch) dengan LLM Eksternal'
                }
                onClick={() => void handleAutoTriageAction('ai_classify')}
              >
                {isAiTriageRunning
                  ? 'Melabeli AI...'
                  : `Labeli Otomatis (${rawCount})`}
              </Button>
            </>
          )}
          </div>
        </div>
      </div>

      {/* Baris 2: Pilih Semua, 4 Tab Status Utama, Dropdown Sentimen & Chip @ Mention */}
      <div className="px-5 sm:px-6 py-2 border-b border-[#DFD7C5] bg-[#F4EFE2]/90 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 flex-wrap">
          {filteredFindings.length > 0 && (
            <label className="inline-flex items-center gap-1.5 h-8 px-2.5 mr-0.5 rounded-lg bg-[#FCFBF7] border border-[#D5CCB8] hover:border-[#1D28F2] text-xs font-semibold text-[#121224] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={allVisibleSelected}
                onChange={toggleSelectAllVisible}
                className="w-3.5 h-3.5 accent-[#1D28F2] cursor-pointer"
              />
              <span>Pilih Semua</span>
              {selectedFindingIds.size > 0 && (
                <span className="font-mono text-[10.5px] text-[#1D28F2] tabular-nums">
                  ({selectedFindingIds.size})
                </span>
              )}
            </label>
          )}

          <button
            type="button"
            onClick={() => {
              setAnalysisOnlyFilter(false);
              setSentimentFilter('All');
              onStatusFilterChange?.('All');
            }}
            title={`Semua temuan belum diarsipkan (${labeledCount} sudah berlabel, ${rawCount} belum berlabel)`}
            className={`inline-flex items-center h-8 px-2.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
              statusFilter !== 'Raw / Perlu Triage' &&
              statusFilter !== 'Noise / Archived' &&
              !analysisOnlyFilter
                ? 'bg-[#121224] text-white border-[#121224]'
                : 'bg-[#FCFBF7] text-[#4A4754] border-[#DFD7C5] hover:bg-[#EFE9DA]'
            }`}
          >
            Aktif ({activeCount})
          </button>

          <button
            type="button"
            onClick={() => {
              setAnalysisOnlyFilter(false);
              setSentimentFilter('All');
              onStatusFilterChange?.(
                statusFilter === 'Raw / Perlu Triage' ? 'All' : 'Raw / Perlu Triage'
              );
            }}
            title="Temuan aktif yang belum diberi label sentimen (Pain Point, Workaround, atau Positif)"
            className={`inline-flex items-center h-8 px-2.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
              statusFilter === 'Raw / Perlu Triage'
                ? 'bg-[#1D28F2] text-white border-[#1D28F2]'
                : 'bg-[#FCFBF7] text-[#4A4754] border-[#DFD7C5] hover:bg-[#EFE9DA]'
            }`}
          >
            Perlu Label ({rawCount})
          </button>

          {activeCount > 0 && (
            <span
              title={`${labeledCount} dari ${activeCount} temuan aktif sudah memiliki label sentimen (${painCount} Pain, ${workaroundCount} Workaround, ${positiveCount} Positif)`}
              className="inline-flex items-center h-8 px-2.5 rounded-lg bg-[#EFE9DA] border border-[#DFD7C5] text-[11px] font-medium text-[#5B5A6E] tabular-nums"
            >
              Berlabel: {labeledCount}/{activeCount}
            </span>
          )}

          <button
            type="button"
            onClick={() => {
              if (
                statusFilter === 'Raw / Perlu Triage' ||
                statusFilter === 'Noise / Archived'
              ) {
                onStatusFilterChange?.('All');
              }
              setAnalysisOnlyFilter((v) => !v);
            }}
            className={`inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
              analysisOnlyFilter &&
              statusFilter !== 'Raw / Perlu Triage' &&
              statusFilter !== 'Noise / Archived'
                ? 'bg-[#1D28F2] text-white border-[#1D28F2]'
                : 'bg-[#FCFBF7] text-[#1D28F2] border-[#CFD6FF] hover:bg-[#EEF0FF]'
            }`}
          >
            <CheckSquare className="w-3 h-3" />
            <span>Bahan Analisa ({analysisIncludedCount})</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setAnalysisOnlyFilter(false);
              setSentimentFilter('All');
              onStatusFilterChange?.(
                statusFilter === 'Noise / Archived' ? 'All' : 'Noise / Archived'
              );
            }}
            className={`inline-flex items-center gap-1 h-8 px-2.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
              statusFilter === 'Noise / Archived'
                ? 'bg-zinc-700 text-white border-zinc-700'
                : 'bg-[#FCFBF7] text-[#5B5A6E] border-[#DFD7C5] hover:bg-[#EFE9DA]'
            }`}
          >
            <Archive className="w-3 h-3" />
            <span>Diarsipkan ({archivedCount})</span>
          </button>
        </div>

        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          <div className="relative inline-flex items-center shrink-0">
            <select
              value={
                statusFilter === 'Raw / Perlu Triage' ||
                statusFilter === 'Noise / Archived'
                  ? 'All'
                  : activeSentimentFilter
              }
              onChange={(e) => {
                const nextVal = e.target.value as
                  | 'All'
                  | 'Pain Point'
                  | 'Workaround'
                  | 'Positif / Delighter';
                if (statusFilter !== 'All') {
                  onStatusFilterChange?.('All');
                }
                setSentimentFilter(nextVal);
              }}
              aria-label="Filter sentimen"
              className={`appearance-none h-8 bg-[#FCFBF7] border rounded-lg pl-3 pr-8 text-xs font-medium focus:outline-none focus:border-[#1D28F2] cursor-pointer transition-colors ${
                activeSentimentFilter !== 'All' &&
                statusFilter !== 'Raw / Perlu Triage' &&
                statusFilter !== 'Noise / Archived'
                  ? 'border-[#1D28F2] text-[#1D28F2] font-semibold bg-[#EEF0FF]'
                  : 'border-[#D5CCB8] hover:border-[#B9B6CC] text-[#121224]'
              }`}
            >
              <option value="All">Sentimen: Semua</option>
              <option value="Pain Point">Pain Point ({painCount})</option>
              <option value="Workaround">Workaround ({workaroundCount})</option>
              <option value="Positif / Delighter">Positif ({positiveCount})</option>
            </select>
            <ChevronDown
              aria-hidden="true"
              className="w-3.5 h-3.5 pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[#5B5A6E]"
            />
          </div>

          <button
            type="button"
            onClick={() => setMentionCollectionOnly((prev) => !prev)}
            aria-pressed={mentionCollectionOnly}
            title="Saring temuan yang memuat @username di dalam isi teks kutipan"
            className={`inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
              mentionCollectionOnly
                ? 'bg-[#1D28F2] text-white border-[#1D28F2] shadow-xs'
                : 'bg-[#FCFBF7] text-[#4A4754] border-[#DFD7C5] hover:bg-[#EFE9DA] hover:text-[#121224]'
            }`}
          >
            <span>@ Mention</span>
            <span
              className={`font-mono text-[10.5px] tabular-nums ${
                mentionCollectionOnly ? 'text-white/90' : 'text-[#5B5A6E]'
              }`}
            >
              {displayedMentionCount}
            </span>
          </button>
        </div>
      </div>

      {/* Main Content: Cards (Default) OR List */}
      <div className="flex-1 overflow-y-auto p-5 space-y-5">
        <AiJobProgressBanner
          job={activeAiJob}
          compact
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
              const contentMentionHandle =
                extractContentMentions(finding.quote)[0] ?? null;
              const decodedQuoteText = decodeHtmlEntities(finding.quote);
              const suggestions = allProjectLabels.filter(
                (lbl) => !finding.labels.includes(lbl)
              );
              const isQueuedForAi = Boolean(
                isAiTriageRunning &&
                  (activeAiJob?.queuedItemIds?.includes(finding.id) ||
                    (finding.dbId &&
                      activeAiJob?.queuedItemIds?.includes(finding.dbId)))
              );
              const isRecentlyAiUpdated = Boolean(
                recentlyAiUpdatedIds.includes(finding.id) ||
                  (finding.dbId && recentlyAiUpdatedIds.includes(finding.dbId))
              );

              return (
                <motion.div
                  key={`${finding.id}-${idx}`}
                  layout
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                  onClick={() => onSelectFinding(finding)}
                  className={`bg-[#FCFBF7] rounded-xl border ${
                    isRecentlyAiUpdated
                      ? 'border-emerald-400 ring-2 ring-emerald-400/40 bg-emerald-50/20'
                      : 'border-[#DFD7C5]'
                  } shadow-[0_2px_10px_rgba(18,18,36,0.04)] ${getStatusStripColor(
                    finding.status
                  )} p-3.5 hover:border-[#B9B6CC] transition-all duration-300 cursor-pointer flex flex-col justify-between gap-2.5 group ${
                    flashedFindingId === finding.id
                      ? 'ring-2 ring-[#18181B]/20'
                      : ''
                  }`}
                >
                  {/* Card Header: Checkbox + Brand Logo + ID + Status + Archive Icon */}
                  <div className="flex items-start justify-between gap-2">
                    <div
                      className="relative flex items-center gap-2 flex-wrap min-w-0"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={() => toggleSelectFinding(finding.id)}
                        aria-label={`Pilih ${finding.id}`}
                        className={`p-0.5 rounded cursor-pointer transition-colors ${
                          selectedFindingIds.has(finding.id)
                            ? 'text-[#1D28F2]'
                            : 'text-[#5B5A6E] hover:text-[#121224]'
                        }`}
                      >
                        {selectedFindingIds.has(finding.id) ? (
                          <CheckSquare className="w-4 h-4" />
                        ) : (
                          <Square className="w-4 h-4" />
                        )}
                      </button>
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
                        title={`Label: ${getFindingDisplayStatusLabel(finding.status)}`}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#F4EFE2] border border-[#E2E2DF] text-[11px] font-semibold text-[#121224] hover:border-[#1A1AFF] cursor-pointer"
                      >
                        <StatusIcon status={finding.status} className="w-3.5 h-3.5" />
                        <span>{getFindingDisplayStatusLabel(finding.status)}</span>
                      </button>

                      {isFindingIncludedInAnalysis(finding) && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#EEF0FF] border border-[#CFD6FF] text-[10.5px] font-semibold text-[#1D28F2]">
                          <Check className="w-2.5 h-2.5" />
                          <span>Bahan Analisa</span>
                        </span>
                      )}

                      {finding.status === 'Noise / Archived' &&
                        finding.suggestionReason
                          ?.toLowerCase()
                          .startsWith('tidak relevan') && (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200 text-[10px] font-semibold">
                            Tidak Relevan
                          </span>
                        )}

                      {finding.status === 'Raw / Perlu Triage' && (() => {
                        const s = getSuggestionForFinding(finding);
                        if (s.confidence < 0.72 || s.suggestedStatus === 'Raw / Perlu Triage') {
                          return null;
                        }
                        const isIrrelevantSuggestion =
                          s.suggestedStatus === 'Noise / Archived' &&
                          s.reason.toLowerCase().startsWith('tidak relevan');
                        const badgeCls =
                          s.suggestedStatus === 'Pain Point'
                            ? 'bg-rose-50 text-rose-700 border-rose-200'
                            : s.suggestedStatus === 'Workaround'
                            ? 'bg-amber-50 text-amber-800 border-amber-200'
                            : s.suggestedStatus === 'Positif / Delighter'
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : isIrrelevantSuggestion
                            ? 'bg-slate-100 text-slate-700 border-slate-200'
                            : 'bg-[#EFE9DA] text-[#5B5A6E] border-[#D5CCB8]';
                        return (
                          <button
                            type="button"
                            onClick={() =>
                              triggerTriageUpdate(finding.id, s.suggestedStatus)
                            }
                            title={`${s.reason}. Klik untuk terapkan (${Math.round(s.confidence * 100)}%)`}
                            className={`px-2 py-0.5 rounded-full border text-[10px] font-semibold cursor-pointer hover:opacity-85 ${badgeCls}`}
                          >
                            Saran:{' '}
                            {isIrrelevantSuggestion
                              ? 'Tidak Relevan'
                              : s.suggestedStatus === 'Noise / Archived'
                              ? 'Noise Generik'
                              : getFindingShortStatusLabel(s.suggestedStatus)}
                          </button>
                        );
                      })()}

                      {newFindingIds.has(finding.id) && (
                        <span className="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-[#1A1AFF] text-white">
                          Baru
                        </span>
                      )}

                      {isQueuedForAi && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#EEF0FF] border border-[#CFD6FF] text-[10px] font-medium text-[#1D28F2]">
                          <Clock className="w-3 h-3 text-[#1D28F2] shrink-0" aria-hidden="true" />
                          <span>Menunggu AI...</span>
                        </span>
                      )}

                      {isRecentlyAiUpdated && !isQueuedForAi && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-[10px] font-semibold text-emerald-800">
                          <span>Dilabeli AI</span>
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
                                  <span className="truncate">
                                    {getFindingDisplayStatusLabel(st)}
                                  </span>
                                </span>
                                {isCurrent && <Check className="w-3.5 h-3.5" />}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    <div
                      className="relative group/archive shrink-0"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          if (finding.status === 'Noise / Archived') {
                            triggerTriageUpdate(
                              finding.id,
                              fromSentimentLabelToStatus(finding.sentimentLabel)
                            );
                          } else {
                            triggerTriageUpdate(finding.id, 'Noise / Archived');
                          }
                        }}
                        aria-label={
                          finding.status === 'Noise / Archived'
                            ? 'Pulihkan temuan dari arsip'
                            : 'Arsipkan temuan'
                        }
                        className={`inline-flex items-center justify-center w-9 h-9 sm:w-7 sm:h-7 rounded-lg border transition-colors cursor-pointer ${
                          finding.status === 'Noise / Archived'
                            ? 'bg-[#EEF0FF] text-[#1D28F2] border-[#CFD6FF] hover:bg-[#DFE4FF]'
                            : 'bg-transparent text-[#6B645C] border-transparent hover:bg-[#EFE9DA] hover:border-[#DFD7C5] hover:text-[#121224]'
                        }`}
                      >
                        {finding.status === 'Noise / Archived' ? (
                          <RotateCcw className="w-3.5 h-3.5" />
                        ) : (
                          <Archive className="w-3.5 h-3.5" />
                        )}
                      </button>
                      <span
                        role="tooltip"
                        className="pointer-events-none opacity-0 group-hover/archive:opacity-100 group-focus-within/archive:opacity-100 transition-opacity duration-150 absolute right-0 top-full mt-1.5 z-30 whitespace-nowrap px-2 py-1 rounded-md bg-[#121224] text-[#FCFBF7] text-[10.5px] font-medium shadow-md"
                      >
                        {finding.status === 'Noise / Archived'
                          ? 'Pulihkan dari arsip'
                          : 'Arsipkan temuan'}
                      </span>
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
                    {finding.status !== 'Raw / Perlu Triage' &&
                      finding.suggestionReason && (
                        <div className="flex items-start gap-1.5 rounded-lg bg-[#F4EFE2]/80 border border-[#DFD7C5] px-2.5 py-1.5 text-[11.5px] leading-snug text-[#4A4754]">
                          <Info
                            className="w-3.5 h-3.5 text-[#5B5A6E] shrink-0 mt-0.5"
                            aria-hidden="true"
                          />
                          <span>{finding.suggestionReason}</span>
                        </div>
                      )}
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

                  {/* Card Footer: Metrics, Labels, Quadrant & 1-Row Quick Controls */}
                  <div
                    className="pt-2 border-t border-[#E2E2DF]/70 space-y-2"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      {/* Channel-Specific Metrics + Mention Badge + Labels */}
                      <div className="relative flex flex-wrap items-center gap-1.5">
                        {SOCIAL_METRIC_SOURCES.has(finding.source) ? (
                          <>
                            <span
                              title="Likes"
                              className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#5B5A6E] mr-1"
                            >
                              <Heart className="w-3 h-3 text-[#1A1AFF]" />
                              {(finding.likes ?? finding.interactions ?? 0).toLocaleString('id-ID')}
                            </span>
                            <span
                              title="Shares / Reposts"
                              className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#5B5A6E] mr-1"
                            >
                              <Share2 className="w-3 h-3 text-[#E9B949]" />
                              {(finding.shares ?? 0).toLocaleString('id-ID')}
                            </span>
                            <span
                              title="Comments"
                              className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#5B5A6E] mr-1.5"
                            >
                              <MessageCircle className="w-3 h-3 text-[#1A1AFF]" />
                              {(finding.comments ?? 0).toLocaleString('id-ID')}
                            </span>
                          </>
                        ) : finding.source === 'Jurnal (OpenAlex)' ? (
                          (() => {
                            const citationCount =
                              finding.likes || finding.interactions || 0;
                            if (citationCount <= 0) return null;
                            return (
                              <span
                                title="Jumlah sitasi publikasi"
                                className="inline-flex items-center px-2 py-0.5 rounded-md bg-[#F4EFE2] border border-[#DFD7C5] text-[10.5px] font-mono font-semibold text-[#5B5A6E] mr-1"
                              >
                                Sitasi: {citationCount.toLocaleString('id-ID')}
                              </span>
                            );
                          })()
                        ) : finding.source === 'Play Store' ? (
                          (() => {
                            const playRating = extractPlayStoreRating(finding);
                            if (!playRating) return null;
                            return (
                              <span
                                title="Rating ulasan Play Store"
                                className="inline-flex items-center px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-[10.5px] font-mono font-semibold text-amber-800 mr-1"
                              >
                                ★ {playRating}
                              </span>
                            );
                          })()
                        ) : null}
                        {contentMentionHandle && (
                          <span className="inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-[10.5px] font-bold bg-[#F4EFE2] text-[#1A1AFF] border border-[#1A1AFF]">
                            <AtSign className="w-2.5 h-2.5" />
                            {contentMentionHandle.replace(/^@/, '')}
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
                              {getQuadrantDisplayLabel(q)}
                            </option>
                          ))}
                        </select>
                      )}
                    </div>

                    {/* Bottom 1-Row Control: Sentiment Buttons (left) & Sertakan ke Analisa (right) */}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 flex-wrap">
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
                          className={`inline-flex items-center justify-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer ${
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
                          className={`inline-flex items-center justify-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer ${
                            finding.status === 'Workaround'
                              ? 'bg-amber-600 text-white border-amber-600'
                              : 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100'
                          }`}
                        >
                          <Wrench className="w-3 h-3" />
                          <span>Workaround</span>
                          <InfoTooltip
                            text="Cara pengguna mengakali kendala saat fitur utama bermasalah"
                            position="top"
                          />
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
                          className={`inline-flex items-center justify-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer ${
                            finding.status === 'Positif / Delighter'
                              ? 'bg-emerald-600 text-white border-emerald-600'
                              : 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
                          }`}
                        >
                          <CheckCircle2 className="w-3 h-3" />
                          <span>Positif</span>
                        </motion.button>
                      </div>

                      {finding.status !== 'Noise / Archived' && (
                        <label
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-semibold cursor-pointer transition-colors shrink-0 ${
                            isFindingIncludedInAnalysis(finding)
                              ? 'bg-[#EEF0FF]/90 border-[#1D28F2]/40 text-[#1D28F2]'
                              : 'bg-[#F4EFE2]/70 border-[#DFD7C5] text-[#4A4754] hover:border-[#B5AD99]'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={isFindingIncludedInAnalysis(finding)}
                            onChange={(e) =>
                              onUpdateFinding(finding.id, {
                                isIncludedInAnalysis: e.target.checked,
                              })
                            }
                            className="w-3.5 h-3.5 accent-[#1D28F2] cursor-pointer"
                          />
                          <span>Sertakan ke Analisa</span>
                          {isFindingIncludedInAnalysis(finding) && isReclustering && (
                            <Loader2 className="w-3 h-3 animate-spin text-[#1D28F2]" />
                          )}
                        </label>
                      )}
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
                      {getFindingDisplayStatusLabel(status)}
                    </span>
                    <span className="text-xs text-[#5B5A6E] font-semibold tabular-nums">
                      {groupItems.length}
                    </span>
                    {status === 'Workaround' && (
                      <InfoTooltip
                        text="Cara pengguna mengakali kendala saat fitur utama bermasalah"
                        position="top"
                      />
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
                                      : 'text-[#5B5A6E] hover:text-[#121224]'
                                  }`}
                                >
                                  {selectedFindingIds.has(finding.id) ? (
                                    <CheckSquare className="w-4 h-4" />
                                  ) : (
                                    <Square className="w-4 h-4" />
                                  )}
                                </button>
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
                                    {finding.quadrant
                                      ? getQuadrantDisplayLabel(finding.quadrant)
                                      : '-'}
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
        authorFreqMap={authorFreqMap}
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
      {manualFindingDialog}

      {onImportSynthesisJson && (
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
      )}

      {/* Floating Bulk Action Bar */}
      {selectedFindingIds.size > 0 && (
        <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-40 max-w-[calc(100vw-24px)] px-4 py-2.5 rounded-2xl bg-[#EFE9DA] text-[#121224] border border-[#DFD7C5] shadow-[0_14px_34px_rgba(18,18,36,0.16)] flex flex-wrap items-center gap-2">
          <span className="text-xs font-bold px-2 py-0.5 rounded-md bg-[#FCFBF7] border border-[#DFD7C5] text-[#121224] tabular-nums">
            {selectedFindingIds.size} dipilih
          </span>
          {selectedSuggestionCount > 0 && (
            <button
              type="button"
              disabled={isBulkProcessing}
              onClick={() => void handleBulkAcceptSuggestions()}
              title="Terapkan label dari badge Saran (filter lokal, tanpa AI eksternal). Temuan tanpa saran tidak berubah."
              className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11.5px] font-semibold cursor-pointer disabled:opacity-50"
            >
              Terima Saran Label ({selectedSuggestionCount})
            </button>
          )}
          <button
            type="button"
            disabled={isBulkProcessing}
            onClick={() => void handleBulkAnalysis(true)}
            className="px-3 py-1.5 rounded-lg bg-[#1D28F2] hover:bg-[#1520D6] text-white text-[11.5px] font-semibold cursor-pointer disabled:opacity-50"
          >
            Sertakan ke Bahan Analisa ({selectedFindingIds.size})
          </button>
          <button
            type="button"
            disabled={isBulkProcessing}
            onClick={() => void handleBulkAnalysis(false)}
            className="px-3 py-1.5 rounded-lg bg-[#FCFBF7] hover:bg-[#F4EFE2] border border-[#D5CCB8] text-[#121224] text-[11.5px] font-semibold cursor-pointer disabled:opacity-50"
          >
            Keluarkan dari Analisa ({selectedFindingIds.size})
          </button>
          <button
            type="button"
            disabled={isBulkProcessing}
            onClick={() => void handleBulkStatus('Noise / Archived')}
            className="px-3 py-1.5 rounded-lg bg-[#E5DDD0] hover:bg-[#D8CEBE] text-[#121224] text-[11.5px] font-semibold cursor-pointer disabled:opacity-50"
          >
            Arsipkan ({selectedFindingIds.size})
          </button>
          <button
            type="button"
            disabled={isBulkProcessing}
            onClick={() => {
              setSelectedFindingIds(new Set());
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
