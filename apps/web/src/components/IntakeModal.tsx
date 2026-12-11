'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookmarkPlus,
  CalendarClock,
  CheckCircle2,
  Layers,
  Loader2,
  Plus,
  X,
} from 'lucide-react';
import {
  FarmingPreset,
  FarmingSchedule,
  Finding,
  SourcePlatform,
  WorkspaceSettings,
} from '@/types/problemhub';
import {
  getChannelReadiness,
  KeywordScopeTargetAccount,
  KeywordScopeType,
  MonitoredAccount,
  validateKeywordQuery,
} from '@signal/shared';
import { parseCsvFindings } from '@/lib/workspaceDefaults';
import { ChannelSelectorGuard, SCRAPABLE_CHANNELS } from './ChannelSelectorGuard';
import {
  INITIAL_KEYWORD_SCOPE_DRAFT,
  KeywordAdvancedFilters,
  KeywordScopeDraft,
  KeywordScopeSelector,
  resolveScopeSubmission,
} from './KeywordScopeControls';
import { SourceIcon } from './SourceBadge';

interface IntakeModalProps {
  isOpen: boolean;
  projectName: string;
  nextCodeStart: number;
  enabledSources: WorkspaceSettings['enabledSources'];
  settings?: WorkspaceSettings;
  monitoredAccounts?: MonitoredAccount[];
  maxItemsPerScrape?: number;
  farmingPresets: FarmingPreset[];
  onClose: () => void;
  onOpenSettings?: () => void;
  onAddFindings: (
    newFindings: Finding[],
    meta?: {
      keywordId: string;
      keywordQuery: string;
      operator: 'AND' | 'OR';
      sources: string[];
      schedule?: FarmingSchedule;
      targetPerChannel?: number;
      timeoutSeconds?: number;
    }
  ) => void;
  onExecuteLiveIntake?: (params: {
    sourceTab: 'all' | 'social' | 'openalex' | 'csv';
    query: string;
    operator: 'AND' | 'OR';
    sources: SourcePlatform[];
    schedule?: FarmingSchedule;
    targetPerChannel: number;
    timeoutSeconds: number;
    rawCsvText: string;
    scopeType?: KeywordScopeType;
    targetAccounts?: KeywordScopeTargetAccount[];
    postUrls?: string[];
    maxRating?: number | null;
    dateRangeDays?: 7 | 30 | 90 | null;
    excludeKeywords?: string[];
    keywordFilter?: string;
    onStep: (step: number) => void;
  }) => Promise<void>;
  onSavePreset: (preset: FarmingPreset) => void;
}

const TARGET_PRESETS = [10, 25, 50, 100] as const;
const TIMEOUT_PRESETS = [30, 60, 120, 180] as const;

function formatMaxEstimate(activeCount: number, timeoutSeconds: number): string {
  const totalSec = Math.max(1, activeCount) * timeoutSeconds;
  if (totalSec < 60) return `~${totalSec} detik`;
  return `~${Math.ceil(totalSec / 60)} menit`;
}

type IntakeSourceTab = 'all' | 'social' | 'openalex' | 'csv';

const ALL_SCRAPE_SOURCES: SourcePlatform[] = [
  'X / Twitter',
  'Instagram',
  'TikTok',
  'Threads',
  'Facebook',
  'Play Store',
  'Jurnal (OpenAlex)',
];

export function IntakeModal({
  isOpen,
  projectName,
  nextCodeStart,
  enabledSources,
  settings,
  monitoredAccounts = [],
  maxItemsPerScrape = 50,
  farmingPresets,
  onClose,
  onOpenSettings,
  onAddFindings,
  onExecuteLiveIntake,
  onSavePreset,
}: IntakeModalProps) {
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [sourceTab, setSourceTab] = useState<IntakeSourceTab>('all');
  const [scopeDraft, setScopeDraft] = useState<KeywordScopeDraft>(
    INITIAL_KEYWORD_SCOPE_DRAFT
  );
  const [selectedChannels, setSelectedChannels] = useState<SourcePlatform[]>([]);
  const [keywordInput, setKeywordInput] = useState('');
  const [keywordTerms, setKeywordTerms] = useState<string[]>([]);
  const [operator, setOperator] = useState<'AND' | 'OR'>('OR');
  const [secondaryTerms, setSecondaryTerms] = useState<string[]>([]);
  const [secondaryInput, setSecondaryInput] = useState('');

  const [rawCsvText, setRawCsvText] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [progressStep, setProgressStep] = useState(0);

  // Jadwal Otomatis: collapsed OFF by default
  const [scheduleEnabled, setScheduleEnabled] = useState(false);
  const [scheduleDate, setScheduleDate] = useState(
    new Date().toISOString().slice(0, 10)
  );
  const [scheduleTime, setScheduleTime] = useState('09:00');
  const [scheduleFreq, setScheduleFreq] =
    useState<FarmingSchedule['frequency']>('Harian');
  const [targetPerChannel, setTargetPerChannel] = useState<number>(25);
  const [timeoutSeconds, setTimeoutSeconds] = useState<number>(60);

  const [presetSavedToast, setPresetSavedToast] = useState(false);
  const [appliedPresetId, setAppliedPresetId] = useState<string | null>(null);

  const activeScrapeSources = ALL_SCRAPE_SOURCES.filter((src) => {
    if (src === 'X / Twitter') return enabledSources.twitter;
    if (src === 'Instagram') return enabledSources.instagram;
    if (src === 'TikTok') return enabledSources.tiktok !== false;
    if (src === 'Threads') return enabledSources.threads !== false;
    if (src === 'Facebook') return enabledSources.facebook !== false;
    if (src === 'Play Store') return enabledSources.playStore;
    if (src === 'Jurnal (OpenAlex)') return enabledSources.openAlex;
    return false;
  });

  const effectiveSettings = useMemo<WorkspaceSettings>(
    () =>
      settings ||
      ({
        enabledSources,
        sessionCookies: {},
      } as WorkspaceSettings),
    [settings, enabledSources]
  );

  const prevOpenRef = useRef(false);
  const isOpenRef = useRef(isOpen);
  isOpenRef.current = isOpen;

  useEffect(() => {
    const wasOpen = prevOpenRef.current;
    prevOpenRef.current = isOpen;

    if (!isOpen) {
      setIsLoading(false);
      setProgressStep(0);
      setPresetSavedToast(false);
      setAppliedPresetId(null);
      return;
    }

    if (!wasOpen) {
      setSubmitError(null);
      setKeywordInput('');
      setKeywordTerms([]);
      setSecondaryInput('');
      setSecondaryTerms([]);
      setRawCsvText('');
      setScopeDraft(INITIAL_KEYWORD_SCOPE_DRAFT);
      setSelectedChannels(
        SCRAPABLE_CHANNELS.filter(
          (src) => getChannelReadiness(src, effectiveSettings).reason !== 'disabled'
        )
      );
      setTargetPerChannel(25);
      setTimeoutSeconds(60);
    }
  }, [isOpen, effectiveSettings]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  const builtQuery = useMemo(() => {
    const primaryList = [...keywordTerms];
    if (keywordInput.trim() && !primaryList.includes(keywordInput.trim())) {
      primaryList.push(keywordInput.trim());
    }
    const secList = [...secondaryTerms];
    if (secondaryInput.trim() && !secList.includes(secondaryInput.trim())) {
      secList.push(secondaryInput.trim());
    }

    if (primaryList.length === 0 && secList.length === 0) return '';

    const formatTerm = (t: string) =>
      /^".*"$/.test(t) || /\s+(?:AND|OR)\s+/i.test(t) || t.includes('"')
        ? t
        : `"${t}"`;

    const formatGroup = (items: string[], op: 'AND' | 'OR') => {
      if (items.length === 0) return '';
      if (items.length === 1) return formatTerm(items[0]);
      return `(${items.map((t) => formatTerm(t)).join(` ${op} `)})`;
    };

    const g1 = formatGroup(primaryList, operator);
    const g2 = formatGroup(secList, 'OR');

    if (g1 && g2) return `${g1} AND ${g2}`;
    return g1 || g2;
  }, [keywordTerms, keywordInput, operator, secondaryTerms, secondaryInput]);

  const keywordValidation = useMemo(
    () => validateKeywordQuery(builtQuery),
    [builtQuery]
  );

  const handleCleanStrayTokens = () => {
    const cleanField = (val: string) => {
      const res = validateKeywordQuery(val).cleanedQuery;
      return res.replace(/^"(.*)"$/, '$1').trim();
    };
    setKeywordTerms((prev) =>
      prev.map(cleanField).filter((t) => t.length >= 2)
    );
    setSecondaryTerms((prev) =>
      prev.map(cleanField).filter((t) => t.length >= 2)
    );
    setKeywordInput((prev) => cleanField(prev));
    setSecondaryInput((prev) => cleanField(prev));
  };

  const isMentionScope = scopeDraft.scopeType === 'account_mentions';
  const allowedScrapeSources = useMemo<SourcePlatform[] | undefined>(
    () =>
      isMentionScope
        ? ['X / Twitter', 'Instagram', 'TikTok', 'Threads', 'Facebook']
        : undefined,
    [isMentionScope]
  );
  const effectiveSelectedChannels = useMemo(
    () =>
      isMentionScope
        ? selectedChannels.filter(
            (s) => s !== 'Play Store' && s !== 'Jurnal (OpenAlex)'
          )
        : selectedChannels,
    [isMentionScope, selectedChannels]
  );

  const scopeSubmission = useMemo(
    () => resolveScopeSubmission(scopeDraft, Boolean(builtQuery.trim())),
    [scopeDraft, builtQuery]
  );
  const hasScopedTargets =
    scopeSubmission.targetAccounts.length > 0 ||
    scopeSubmission.postUrls.length > 0;
  const isScopedQueryReady =
    scopeSubmission.scopeType === 'global'
      ? keywordValidation.isValid
      : hasScopedTargets && (!builtQuery.trim() || keywordValidation.isValid);

  const effectiveSingleKeyword = useMemo(() => {
    if (keywordTerms.length > 0) return keywordTerms[0];
    return keywordInput.trim();
  }, [keywordTerms, keywordInput]);

  const primaryTermsCount = useMemo(() => {
    const extra =
      keywordInput.trim() && !keywordTerms.includes(keywordInput.trim()) ? 1 : 0;
    return keywordTerms.length + extra;
  }, [keywordTerms, keywordInput]);

  if (!isOpen) return null;

  const addPrimaryTerm = () => {
    const clean = keywordInput.trim();
    if (!clean) return;
    if (!keywordTerms.includes(clean)) {
      setKeywordTerms((prev) => [...prev, clean]);
    }
    setKeywordInput('');
  };

  const addSecondaryTerm = () => {
    const clean = secondaryInput.trim();
    if (!clean) return;
    if (!secondaryTerms.includes(clean)) {
      setSecondaryTerms((prev) => [...prev, clean]);
    }
    setSecondaryInput('');
  };

  const handleLoadPreset = (preset: FarmingPreset) => {
    if (sourceTab === 'csv') setSourceTab('all');
    setKeywordTerms(preset.keywords);
    setKeywordInput('');
    setSecondaryTerms([]);
    setSecondaryInput('');
    setOperator(preset.operator);
    setScheduleEnabled(preset.schedule.enabled);
    setScheduleDate(preset.schedule.date);
    setScheduleTime(preset.schedule.time);
    setScheduleFreq(preset.schedule.frequency);
    setAppliedPresetId(preset.id);
    setSubmitError(null);
  };

  const handleSaveToPreset = () => {
    const allTerms = [
      ...keywordTerms,
      ...(keywordInput.trim() ? [keywordInput.trim()] : []),
    ];
    if (allTerms.length === 0) return;

    const newPreset: FarmingPreset = {
      id: `preset-${Date.now()}`,
      name: allTerms.slice(0, 2).join(` ${operator} `),
      keywords: allTerms,
      operator,
      queryPreview: builtQuery || allTerms.join(` ${operator} `),
      savedAt: new Date().toISOString().slice(0, 10),
      schedule: {
        enabled: scheduleEnabled,
        date: scheduleDate,
        time: scheduleTime,
        frequency: scheduleFreq,
      },
    };
    onSavePreset(newPreset);
    setPresetSavedToast(true);
    setTimeout(() => setPresetSavedToast(false), 2200);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    if (
      (sourceTab === 'all' || sourceTab === 'social') &&
      effectiveSelectedChannels.length === 0
    ) {
      setSubmitError('Pilih minimal 1 sumber data sebelum menarik data.');
      return;
    }
    if (sourceTab !== 'csv') {
      if (scopeSubmission.scopeType === 'global') {
        if (!keywordValidation.isValid) {
          setSubmitError(
            keywordValidation.errorMessage ||
              'Kata kunci minimal 3 karakter agar hasil riset tetap relevan.'
          );
          return;
        }
      } else {
        if (!hasScopedTargets) {
          setSubmitError(
            scopeSubmission.scopeType === 'post_urls'
              ? 'Masukkan minimal 1 URL postingan spesifik di Filter Lanjutan.'
              : 'Pilih atau masukkan minimal 1 akun/aplikasi target.'
          );
          return;
        }
        if (builtQuery.trim() && !keywordValidation.isValid) {
          setSubmitError(
            keywordValidation.errorMessage ||
              'Filter kata kunci minimal 3 karakter agar relevan.'
          );
          return;
        }
      }
    }
    if (sourceTab === 'csv' && !rawCsvText.trim() && !effectiveSingleKeyword) {
      setSubmitError('Masukkan minimal 1 baris kutipan pada kolom CSV / Teks.');
      return;
    }

    const queryLabel =
      scopeSubmission.scopeType === 'global'
        ? builtQuery || effectiveSingleKeyword || 'aplikasi'
        : builtQuery.trim();
    const newKwId = `kw-${Date.now()}`;
    const usedSources: SourcePlatform[] =
      sourceTab === 'all' || sourceTab === 'social'
        ? effectiveSelectedChannels
        : sourceTab === 'openalex'
        ? ['Jurnal (OpenAlex)']
        : ['CSV / Manual'];
    const schedulePayload: FarmingSchedule | undefined = scheduleEnabled
      ? {
          enabled: true,
          date: scheduleDate,
          time: scheduleTime,
          frequency: scheduleFreq,
        }
      : undefined;

    setIsLoading(true);
    setProgressStep(1);

    if (onExecuteLiveIntake) {
      try {
        await onExecuteLiveIntake({
          sourceTab,
          query: queryLabel,
          operator,
          sources: usedSources,
          schedule: schedulePayload,
          targetPerChannel: Math.min(500, Math.max(1, Number(targetPerChannel) || 25)),
          timeoutSeconds: Math.min(300, Math.max(15, Number(timeoutSeconds) || 60)),
          rawCsvText,
          scopeType: scopeSubmission.scopeType,
          targetAccounts: scopeSubmission.targetAccounts,
          postUrls: scopeSubmission.postUrls,
          maxRating: scopeSubmission.maxRating,
          dateRangeDays: scopeSubmission.dateRangeDays,
          excludeKeywords: scopeSubmission.excludeKeywords,
          keywordFilter: builtQuery.trim(),
          onStep: (s) => setProgressStep(s),
        });
        setIsLoading(false);
        setProgressStep(0);
        setKeywordInput('');
        setKeywordTerms([]);
        setSecondaryInput('');
        setSecondaryTerms([]);
        setRawCsvText('');
        if (isOpenRef.current) {
          onClose();
        }
      } catch (err) {
        setIsLoading(false);
        setProgressStep(0);
        setSubmitError(
          err instanceof Error
            ? err.message
            : 'Gagal menjalankan penarikan data ke server. Periksa koneksi lalu coba lagi.'
        );
      }
      return;
    }

    if (sourceTab !== 'csv') {
      setIsLoading(false);
      setProgressStep(0);
      setSubmitError(
        'Penarikan data sumber eksternal memerlukan koneksi server API Signal. Gunakan tab Import CSV untuk mode luring.'
      );
      return;
    }

    const parsed = parseCsvFindings(
      rawCsvText,
      nextCodeStart,
      newKwId,
      queryLabel
    );
    onAddFindings(parsed, {
      keywordId: newKwId,
      keywordQuery: queryLabel,
      operator,
      sources: usedSources,
      schedule: schedulePayload,
      targetPerChannel,
      timeoutSeconds,
    });
    setIsLoading(false);
    setProgressStep(0);
    setKeywordInput('');
    setKeywordTerms([]);
    setSecondaryInput('');
    setSecondaryTerms([]);
    setRawCsvText('');
    onClose();
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#121224]/30 backdrop-blur-[2px] p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl max-h-[88vh] flex flex-col bg-[#F4EFE2] rounded-2xl border border-[#DFD7C5] shadow-[0_16px_40px_rgba(18,18,36,0.14)] overflow-hidden"
      >
        {/* Clean Header */}
        <div className="px-6 py-4 bg-[#EFE9DA] border-b border-[#DFD7C5] flex items-center justify-between shrink-0">
          <div>
            <h2 className="text-sm font-bold text-[#121224]">
              Tambah &amp; Tarik Keyword
            </h2>
            <p className="text-xs text-[#5B5A6E]">
              Target: <span className="font-semibold text-[#121224]">{projectName}</span>
            </p>
          </div>
          <button
            type="button"
            aria-label="Tutup dialog"
            onClick={onClose}
            className="p-1.5 rounded-lg border border-[#DFD7C5] bg-[#FCFBF7] hover:bg-[#F4EFE2] text-[#121224] cursor-pointer transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Underline Source Tabs */}
        <div className="px-6 border-b border-[#DFD7C5] flex gap-4 overflow-x-auto bg-[#EFE9DA]/80 shrink-0">
          {(
            [
              { id: 'all', label: 'Semua Sumber', icon: <Layers className="w-3.5 h-3.5" /> },
              { id: 'social', label: 'Media Sosial', icon: <SourceIcon source="X / Twitter" className="w-3.5 h-3.5" /> },
              { id: 'openalex', label: 'Jurnal OpenAlex', icon: <SourceIcon source="Jurnal (OpenAlex)" className="w-3.5 h-3.5" /> },
              { id: 'csv', label: 'Import CSV', icon: <SourceIcon source="CSV / Manual" className="w-3.5 h-3.5" /> },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              disabled={isLoading}
              onClick={() => {
                setSourceTab(t.id);
                if (t.id === 'social') {
                  setSelectedChannels([
                    'Play Store',
                    'X / Twitter',
                    'Instagram',
                    'TikTok',
                    'Threads',
                    'Facebook',
                  ]);
                } else if (t.id === 'all') {
                  setSelectedChannels(
                    SCRAPABLE_CHANNELS.filter(
                      (src) =>
                        getChannelReadiness(src, effectiveSettings).reason !==
                        'disabled'
                    )
                  );
                }
              }}
              className={`inline-flex items-center gap-1.5 py-2.5 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
                sourceTab === t.id
                  ? 'border-[#1D28F2] text-[#121224]'
                  : 'border-transparent text-[#5B5A6E] hover:text-[#121224]'
              }`}
            >
              {t.icon}
              <span>{t.label}</span>
            </button>
          ))}
        </div>

        {/* Scrollable Form Body */}
        <form id="intake-form" onSubmit={handleSubmit} className="p-6 pb-6 space-y-4 overflow-y-auto flex-1 bg-[#F4EFE2]">
          {submitError && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800">
              {submitError}
            </div>
          )}
          {sourceTab !== 'csv' && !isLoading && (
            <KeywordScopeSelector
              value={scopeDraft}
              onChange={(next) => {
                setSubmitError(null);
                if (
                  next.scopeType === 'account_content' &&
                  scopeDraft.scopeType !== 'account_content'
                ) {
                  setSelectedChannels((prev) =>
                    prev.filter((src) => src !== 'Jurnal (OpenAlex)')
                  );
                }
                setScopeDraft(next);
                if (next.scopeType === 'account_mentions' && sourceTab === 'openalex') {
                  setSourceTab('all');
                }
              }}
              onEnsureChannelSelected={(platform) => {
                if (
                  sourceTab === 'openalex' &&
                  platform !== 'Jurnal (OpenAlex)'
                ) {
                  setSourceTab('all');
                }
                setSelectedChannels((prev) =>
                  prev.includes(platform) ? prev : [...prev, platform]
                );
              }}
              monitoredAccounts={monitoredAccounts}
              selectedSources={effectiveSelectedChannels}
              disabled={isLoading}
            />
          )}

          {/* Compact Saved Presets + Active Sources Info */}
          {!isLoading && (farmingPresets.length > 0 || sourceTab === 'all') && (
            <div className="space-y-2 px-3.5 py-2.5 rounded-xl bg-[#FCFBF7] border border-[#DFD7C5] text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                {farmingPresets.length > 0 ? (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] font-semibold text-[#5B5A6E] inline-flex items-center gap-1 mr-1">
                      <Layers className="w-3 h-3" />
                      Preset Tersimpan:
                    </span>
                    {farmingPresets.map((preset) => {
                      const isApplied = appliedPresetId === preset.id;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => handleLoadPreset(preset)}
                          title={`Klik untuk menerapkan preset "${preset.queryPreview}"`}
                          className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md border text-[11px] font-semibold cursor-pointer transition-colors ${
                            isApplied
                              ? 'bg-[#1D28F2] text-white border-[#1D28F2]'
                              : 'bg-[#FCFBF7] hover:bg-[#EFE9DA] border-[#DFD7C5] text-[#121224]'
                          }`}
                        >
                          <span>{preset.name}</span>
                          {preset.schedule.enabled && (
                            <CalendarClock
                              className={`w-3 h-3 ${
                                isApplied ? 'text-amber-200' : 'text-amber-600'
                              }`}
                            />
                          )}
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <span className="text-[11px] text-[#5B5A6E]">
                    Sumber aktif ({activeScrapeSources.length}):
                  </span>
                )}

                {sourceTab === 'all' && (
                  <div className="flex items-center gap-2">
                    {activeScrapeSources.map((src) => (
                      <span key={src} title={src}>
                        <SourceIcon source={src} className="w-3.5 h-3.5" />
                      </span>
                    ))}
                  </div>
                )}
              </div>

              {appliedPresetId && (
                <p className="text-[11px] text-emerald-800 font-medium flex items-center gap-1">
                  <CheckCircle2 className="w-3 h-3 shrink-0" />
                  <span>
                    Preset diterapkan ke form kata kunci &amp; jadwal. Ubah seperlunya lalu klik Mulai Tarik Data.
                  </span>
                </p>
              )}
            </div>
          )}

          {/* AND / OR Keyword Builder */}
          {sourceTab !== 'csv' ? (
            <div className="p-4 rounded-xl bg-[#FCFBF7] border border-[#DFD7C5] space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <label className="text-xs font-semibold text-[#121224]">
                    {scopeDraft.scopeType === 'global'
                      ? 'Kombinasi Keyword (AND / OR)'
                      : 'Filter Kata Kunci (Opsional)'}
                  </label>
                  <p className="text-[11px] text-[#5B5A6E] mt-0.5">
                    {scopeDraft.scopeType !== 'global' && primaryTermsCount === 0
                      ? 'Kosongkan untuk menarik semua ulasan atau komentar dari target yang dipilih.'
                      : primaryTermsCount < 2
                      ? 'Untuk 1 keyword, pencarian mencari frasa persis. Tambahkan 2+ keyword agar AND / OR aktif.'
                      : operator === 'OR'
                      ? 'OR: mencari salah satu keyword di atas.'
                      : 'AND: semua keyword di atas wajib ada bersamaan.'}
                  </p>
                </div>
                <div className="inline-flex rounded-lg bg-[#F4EFE2] border border-[#CFC6B2] p-0.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => setOperator('OR')}
                    className={`px-2.5 py-0.5 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                      operator === 'OR'
                        ? 'bg-[#1D28F2] text-white'
                        : 'text-[#5B5A6E] hover:text-[#121224]'
                    }`}
                  >
                    OR
                  </button>
                  <button
                    type="button"
                    onClick={() => setOperator('AND')}
                    className={`px-2.5 py-0.5 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                      operator === 'AND'
                        ? 'bg-[#1D28F2] text-white'
                        : 'text-[#5B5A6E] hover:text-[#121224]'
                    }`}
                  >
                    AND
                  </button>
                </div>
              </div>

              <div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={keywordInput}
                    disabled={isLoading}
                    onChange={(e) => setKeywordInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && keywordInput.trim()) {
                        e.preventDefault();
                        addPrimaryTerm();
                      }
                    }}
                    placeholder="Ketik kata kunci (misal: biaya admin) lalu Enter"
                    className="flex-1 bg-[#FCFBF7] border border-[#D5CCB8] rounded-lg px-3 py-2 text-xs text-[#121224] placeholder:text-[#5B5A6E] focus:border-[#1D28F2] focus:ring-2 focus:ring-[#1D28F2]/15 focus:outline-none transition-all"
                  />
                  <button
                    type="button"
                    onClick={addPrimaryTerm}
                    disabled={!keywordInput.trim() || isLoading}
                    className="px-3 py-2 rounded-lg bg-[#FCFBF7] hover:bg-[#F4EFE2] border border-[#CFC6B2] text-xs font-semibold text-[#121224] disabled:opacity-40 cursor-pointer inline-flex items-center gap-1 transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Tambah
                  </button>
                </div>

                {keywordTerms.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 mt-2">
                    {keywordTerms.map((term, idx) => (
                      <React.Fragment key={term}>
                        {idx > 0 && (
                          <span className="font-mono text-[10px] font-bold text-[#5B5A6E] px-1">
                            {operator}
                          </span>
                        )}
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#F4EFE2] border border-[#DFD7C5] text-[11.5px] font-medium text-[#121224]">
                          {term}
                          <button
                            type="button"
                            onClick={() =>
                              setKeywordTerms((prev) =>
                                prev.filter((t) => t !== term)
                              )
                            }
                            className="text-[#5B5A6E] hover:text-rose-600 cursor-pointer"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </span>
                      </React.Fragment>
                    ))}
                  </div>
                )}
              </div>

              {/* Optional AND Context Group */}
              <div className="pt-2.5 border-t border-[#DFD7C5]">
                <div className="flex items-center gap-2 mb-1.5">
                  <span className="px-1.5 py-0.5 rounded-md bg-[#F4EFE2] border border-[#DFD7C5] text-[#121224] font-mono text-[10px] font-bold">
                    AND
                  </span>
                  <span className="text-[11px] text-[#5B5A6E]">
                    Konteks Fitur / Topik (Opsional)
                  </span>
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={secondaryInput}
                    disabled={isLoading}
                    onChange={(e) => setSecondaryInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && secondaryInput.trim()) {
                        e.preventDefault();
                        addSecondaryTerm();
                      }
                    }}
                    placeholder="Misal: qris, transfer, top up"
                    className="flex-1 bg-[#FCFBF7] border border-[#D5CCB8] rounded-lg px-3 py-1.5 text-xs text-[#121224] placeholder:text-[#5B5A6E] focus:border-[#1D28F2] focus:ring-2 focus:ring-[#1D28F2]/15 focus:outline-none transition-all"
                  />
                  <button
                    type="button"
                    onClick={addSecondaryTerm}
                    disabled={!secondaryInput.trim() || isLoading}
                    className="px-3 py-1.5 rounded-lg bg-[#FCFBF7] hover:bg-[#F4EFE2] border border-[#CFC6B2] text-xs font-semibold text-[#121224] disabled:opacity-40 cursor-pointer transition-colors"
                  >
                    + AND
                  </button>
                </div>
                {secondaryTerms.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 mt-2">
                    {secondaryTerms.map((term, idx) => (
                      <React.Fragment key={term}>
                        {idx > 0 && (
                          <span className="font-mono text-[10px] font-bold text-[#5B5A6E] px-1">
                            OR
                          </span>
                        )}
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#F4EFE2] border border-[#DFD7C5] text-[11.5px] font-medium text-[#121224]">
                          {term}
                          <button
                            type="button"
                            onClick={() =>
                              setSecondaryTerms((prev) =>
                                prev.filter((t) => t !== term)
                              )
                            }
                            className="text-[#5B5A6E] hover:text-rose-600 cursor-pointer"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </span>
                      </React.Fragment>
                    ))}
                  </div>
                )}
              </div>

              {builtQuery && (
                <div className="px-3 py-2 rounded-lg bg-[#F4EFE2] border border-[#DFD7C5]">
                  <span className="block text-[10px] font-semibold uppercase tracking-wider text-[#5B5A6E]">
                    Preview Query
                  </span>
                  <code className="text-[11.5px] text-[#121224] font-mono break-all">
                    {builtQuery}
                  </code>
                </div>
              )}

              {builtQuery && !keywordValidation.isValid && (
                <p className="text-[11.5px] text-rose-700 font-medium leading-snug">
                  {keywordValidation.errorMessage}
                </p>
              )}

              {keywordValidation.strayTokens.length > 0 &&
                keywordValidation.cleanedQuery.length > 0 && (
                  <div className="rounded-xl bg-[#FDF6E7] border border-[#E6C685] text-[#5C3B09] px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="flex items-start gap-1.5 leading-snug">
                      <AlertTriangle className="w-3.5 h-3.5 text-[#B47814] mt-0.5 shrink-0" />
                      <span>
                        Terdeteksi karakter tunggal{' '}
                        <strong>
                          {keywordValidation.strayTokens
                            .map((t) => `'${t}'`)
                            .join(', ')}
                        </strong>{' '}
                        yang dapat menarik hasil tidak relevan
                      </span>
                    </span>
                    <button
                      type="button"
                      disabled={isLoading}
                      onClick={handleCleanStrayTokens}
                      className="px-2.5 py-1 rounded-lg bg-[#FCFBF7] hover:bg-[#F4EFE2] border border-[#E6C685] text-[11px] font-semibold text-[#5C3B09] cursor-pointer transition-colors shrink-0 disabled:opacity-50"
                    >
                      Bersihkan{' '}
                      {keywordValidation.strayTokens
                        .map((t) => `'${t}'`)
                        .join(', ')}
                    </button>
                  </div>
                )}
            </div>
          ) : (
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-[#121224] mb-1.5">
                  Topik / Catatan Singkat
                </label>
                <input
                  type="text"
                  value={keywordInput}
                  disabled={isLoading}
                  onChange={(e) => setKeywordInput(e.target.value)}
                  placeholder="misal: Transkrip Interview / Keluhan CS"
                  className="w-full bg-[#FCFBF7] border border-[#D5CCB8] rounded-lg px-3 py-2 text-xs text-[#121224] placeholder:text-[#5B5A6E] focus:border-[#1D28F2] focus:ring-2 focus:ring-[#1D28F2]/15 focus:outline-none transition-all"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#121224] mb-1.5">
                  Tempel Baris Kutipan / CSV (1 baris = 1 temuan)
                </label>
                <textarea
                  rows={4}
                  value={rawCsvText}
                  disabled={isLoading}
                  onChange={(e) => setRawCsvText(e.target.value)}
                  placeholder={
                    'Top up saldo lewat minimarket sering antri lama.\nNotifikasi transfer masuk suka telat 5 menit.'
                  }
                  className="w-full bg-[#FCFBF7] border border-[#D5CCB8] rounded-lg px-3 py-2 text-xs text-[#121224] placeholder:text-[#5B5A6E] focus:border-[#1D28F2] focus:ring-2 focus:ring-[#1D28F2]/15 focus:outline-none transition-all"
                />
              </div>
            </div>
          )}

          {/* Pre-Flight Channel Guard */}
          {(sourceTab === 'all' || sourceTab === 'social') && !isLoading && (
            <div className="p-4 rounded-xl bg-[#FCFBF7] border border-[#DFD7C5] space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-semibold text-[#121224]">
                  Sumber Data Aktif ({effectiveSelectedChannels.length} dipilih)
                </label>
              </div>
              <ChannelSelectorGuard
                selectedSources={effectiveSelectedChannels}
                onChange={setSelectedChannels}
                settings={effectiveSettings}
                allowedSources={allowedScrapeSources}
                disabled={isLoading}
                onOpenSettings={
                  onOpenSettings
                    ? () => {
                        onOpenSettings();
                        onClose();
                      }
                    : undefined
                }
              />
            </div>
          )}

          {/* Filter Lanjutan (Closed by Default) */}
          {sourceTab !== 'csv' && !isLoading && (
            <KeywordAdvancedFilters
              value={scopeDraft}
              onChange={(next) => {
                setSubmitError(null);
                setScopeDraft(next);
              }}
              selectedSources={
                sourceTab === 'openalex'
                  ? ['Jurnal (OpenAlex)']
                  : effectiveSelectedChannels
              }
              disabled={isLoading}
            />
          )}

          {/* Target per Sumber & Batas Waktu */}
          {sourceTab !== 'csv' && !isLoading && (
            <div className="p-4 rounded-xl bg-[#FCFBF7] border border-[#DFD7C5] space-y-3">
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
              {(() => {
                const usedCount =
                  sourceTab === 'openalex'
                    ? 1
                    : Math.max(
                        1,
                        selectedChannels.filter(
                          (s) => getChannelReadiness(s, effectiveSettings).ready
                        ).length || selectedChannels.length
                      );
                return (
                  <p className="text-[11px] text-[#5B5A6E]">
                    Estimasi maksimal{' '}
                    <strong className="text-[#121224]">
                      {formatMaxEstimate(usedCount, timeoutSeconds)}
                    </strong>{' '}
                    untuk {usedCount} sumber aktif.
                  </p>
                );
              })()}
            </div>
          )}

          {/* Jadwal Otomatis (Collapsed OFF by default) */}
          {sourceTab !== 'csv' && !isLoading && (
            <div className="px-3.5 py-2.5 rounded-xl bg-[#FCFBF7] border border-[#DFD7C5] space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <CalendarClock className="w-4 h-4 text-[#5B5A6E]" />
                  <span className="text-xs font-semibold text-[#121224]">
                    Penarikan Terjadwal
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setScheduleEnabled((v) => !v)}
                  className={`w-10 h-5 rounded-full transition-colors p-0.5 cursor-pointer ${
                    scheduleEnabled ? 'bg-[#1D28F2]' : 'bg-[#CFC6B2]'
                  }`}
                >
                  <div
                    className={`w-4 h-4 rounded-full bg-white shadow transition-transform ${
                      scheduleEnabled ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>

              {scheduleEnabled && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-2 border-t border-[#DFD7C5]">
                  <div>
                    <label className="block text-[11px] font-medium text-[#5B5A6E] mb-1">
                      Tanggal Mulai
                    </label>
                    <input
                      type="date"
                      value={scheduleDate}
                      onChange={(e) => setScheduleDate(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-[#D5CCB8] bg-[#FCFBF7] text-xs text-[#121224] focus:border-[#1D28F2] focus:ring-2 focus:ring-[#1D28F2]/15 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-[#5B5A6E] mb-1">
                      Jam Eksekusi
                    </label>
                    <input
                      type="time"
                      value={scheduleTime}
                      onChange={(e) => setScheduleTime(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-[#D5CCB8] bg-[#FCFBF7] text-xs text-[#121224] focus:border-[#1D28F2] focus:ring-2 focus:ring-[#1D28F2]/15 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-[#5B5A6E] mb-1">
                      Frekuensi
                    </label>
                    <select
                      value={scheduleFreq}
                      onChange={(e) =>
                        setScheduleFreq(
                          e.target.value as FarmingSchedule['frequency']
                        )
                      }
                      className="w-full px-2.5 py-1.5 rounded-lg border border-[#D5CCB8] bg-[#FCFBF7] text-xs text-[#121224] focus:border-[#1D28F2] focus:ring-2 focus:ring-[#1D28F2]/15 focus:outline-none"
                    >
                      <option value="Per Jam">Setiap Jam</option>
                      <option value="Sekali">Sekali</option>
                      <option value="Harian">Harian</option>
                      <option value="Mingguan">Mingguan</option>
                    </select>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Progres Penarikan Data */}
          {isLoading && (sourceTab === 'all' || sourceTab === 'social') && (
            <div className="p-3.5 rounded-xl bg-[#F4EFE2] border border-[#DFD7C5] space-y-2">
              <p className="text-xs font-semibold text-[#121224]">
                Menarik data untuk “{builtQuery || effectiveSingleKeyword}”...
              </p>
              <div className="grid grid-cols-2 gap-2">
                {selectedChannels.map((src, idx) => {
                  const done = progressStep > idx + 1;
                  const active = progressStep === idx + 1;
                  return (
                    <div
                      key={src}
                      className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-[#FCFBF7] border border-[#DFD7C5] text-[11px]"
                    >
                      <span className="flex items-center gap-1.5 text-[#121224] font-medium">
                        <SourceIcon source={src} className="w-3.5 h-3.5" />
                        <span>{src}</span>
                      </span>
                      {done ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                      ) : active ? (
                        <Loader2 className="w-3.5 h-3.5 text-[#1D28F2] animate-spin" />
                      ) : (
                        <span className="w-2 h-2 rounded-full bg-[#DFD7C5]" />
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </form>

        {/* Sticky Footer */}
        <div className="px-6 py-3.5 border-t border-[#DFD7C5] bg-[#EFE9DA] flex flex-wrap items-center justify-between gap-2 shrink-0">
          {sourceTab !== 'csv' ? (
            <button
              type="button"
              onClick={handleSaveToPreset}
              disabled={
                (!builtQuery && !effectiveSingleKeyword) ||
                !keywordValidation.isValid ||
                isLoading
              }
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#FCFBF7] hover:bg-[#F4EFE2] border border-[#DFD7C5] text-xs font-medium text-[#121224] disabled:opacity-40 cursor-pointer transition-colors"
            >
              <BookmarkPlus className="w-3.5 h-3.5" />
              <span>{presetSavedToast ? 'Tersimpan!' : 'Simpan Preset'}</span>
            </button>
          ) : (
            <div />
          )}

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg border border-[#DFD7C5] bg-[#FCFBF7] text-xs font-medium text-[#121224] hover:bg-[#F4EFE2] cursor-pointer transition-colors"
            >
              {isLoading ? 'Tutup (Jalan di Latar)' : 'Batal'}
            </button>
            <button
              type="submit"
              form="intake-form"
              disabled={
                isLoading ||
                (sourceTab !== 'csv' && !isScopedQueryReady) ||
                ((sourceTab === 'all' || sourceTab === 'social') &&
                  effectiveSelectedChannels.length === 0)
              }
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#1D28F2] hover:bg-[#1520D6] text-white text-xs font-semibold disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer transition-colors"
            >
              {isLoading ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Menarik Data...</span>
                </>
              ) : (
                <span>Mulai Tarik Data</span>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
