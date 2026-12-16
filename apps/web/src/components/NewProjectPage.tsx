'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronRight,
  Plus,
  RotateCcw,
  X,
} from 'lucide-react';
import {
  getAllowedSourcesForScope,
  getChannelReadiness,
  getDefaultSelectedSources,
  KeywordScopeTargetAccount,
  KeywordScopeType,
  SocialPlatformKey,
} from '@signal/shared';
import { SourcePlatform, WorkspaceSettings } from '@/types/problemhub';
import {
  INITIAL_KEYWORD_SCOPE_DRAFT,
  KeywordAdvancedFilters,
  KeywordScopeDraft,
  KeywordScopeSelector,
  resolveScopeSubmission,
} from './KeywordScopeControls';
import { ConnectSocialAccountModal } from './ConnectSocialAccountModal';
import { SourceIcon } from './SourceBadge';

export interface CreateProjectWizardPayload {
  name: string;
  description: string;
  brandKeywords?: string;
  initialKeywords: string[];
  sources: SourcePlatform[];
  autoSync: boolean;
  targetPerChannel: number;
  scopeType?: KeywordScopeType;
  targetAccounts?: KeywordScopeTargetAccount[];
  postUrls?: string[];
  maxRating?: number | null;
  dateRangeDays?: 7 | 30 | 90 | null;
  excludeKeywords?: string[];
  keywordFilter?: string;
}

interface NewProjectPageProps {
  userId?: string;
  settings?: WorkspaceSettings;
  onBack: () => void;
  onCreateProject: (payload: CreateProjectWizardPayload) => void | Promise<void>;
  onRefreshConfig?: (
    platformKey: SocialPlatformKey,
    cookieMarker: string,
    updatedSettings?: WorkspaceSettings
  ) => void | Promise<void>;
}

const SOURCE_OPTIONS: Array<{ value: SourcePlatform; label: string }> = [
  { value: 'Play Store', label: 'Play Store' },
  { value: 'TikTok', label: 'TikTok' },
  { value: 'X / Twitter', label: 'X / Twitter' },
  { value: 'Instagram', label: 'Instagram' },
  { value: 'Threads', label: 'Threads' },
  { value: 'Facebook', label: 'Facebook' },
  { value: 'Jurnal (OpenAlex)', label: 'Jurnal (OpenAlex)' },
];

const SOURCE_TO_SOCIAL_KEY: Partial<Record<SourcePlatform, SocialPlatformKey>> =
  {
    TikTok: 'tiktok',
    Instagram: 'instagram',
    'X / Twitter': 'twitter',
    Threads: 'threads',
    Facebook: 'facebook',
  };

const SOCIAL_KEY_TO_SOURCE: Record<SocialPlatformKey, SourcePlatform> = {
  tiktok: 'TikTok',
  instagram: 'Instagram',
  twitter: 'X / Twitter',
  threads: 'Threads',
  facebook: 'Facebook',
};

const TARGET_PRESETS = [25, 50, 100] as const;
const NEW_PROJECT_DRAFT_STORAGE_PREFIX = 'signal_project_draft_';

interface StoredNewProjectDraft {
  step: 1 | 2;
  name: string;
  description: string;
  brandKeywords?: string;
  scopeConfig: KeywordScopeDraft;
  keywords: string[];
  keywordDraft?: string;
  scopedFilterKeywords?: string[];
  scopedFilterDraft?: string;
  selectedChannels: SourcePlatform[];
  autoSync: boolean;
  syncLimitMode: 'preset' | 'custom';
  targetPerChannel: number;
  customSyncLimit: string;
}

function inferPlatformFromUrl(rawUrl: string): SourcePlatform | null {
  const lower = rawUrl.trim().toLowerCase();
  if (lower.includes('play.google.com')) return 'Play Store';
  if (lower.includes('tiktok.com')) return 'TikTok';
  if (lower.includes('instagram.com')) return 'Instagram';
  if (lower.includes('threads.net') || lower.includes('threads.com')) {
    return 'Threads';
  }
  if (
    lower.includes('facebook.com') ||
    lower.includes('fb.com') ||
    lower.includes('fb.watch')
  ) {
    return 'Facebook';
  }
  if (lower.includes('x.com') || lower.includes('twitter.com')) {
    return 'X / Twitter';
  }
  return null;
}

function parseCommaKeywords(raw: string): string[] {
  return raw
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
}

function mergeUniqueKeywords(existing: string[], incoming: string[]): string[] {
  const result = [...existing];
  const seen = new Set(existing.map((k) => k.toLowerCase()));
  for (const item of incoming) {
    const clean = item.trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(clean);
  }
  return result;
}

export function NewProjectPage({
  userId,
  settings,
  onBack,
  onCreateProject,
  onRefreshConfig,
}: NewProjectPageProps) {
  const draftStorageKey = `${NEW_PROJECT_DRAFT_STORAGE_PREFIX}${userId || 'guest'}`;
  const defaultReadySources = useMemo<SourcePlatform[]>(
    () => getDefaultSelectedSources(settings, 'global'),
    [settings]
  );

  const [step, setStep] = useState<1 | 2>(1);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [brandKeywords, setBrandKeywords] = useState('');

  const [scopeDraft, setScopeDraft] = useState<KeywordScopeDraft>(
    INITIAL_KEYWORD_SCOPE_DRAFT
  );
  const [keywordDraft, setKeywordDraft] = useState('');
  const [initialKeywords, setInitialKeywords] = useState<string[]>([]);
  const [scopedFilterDraft, setScopedFilterDraft] = useState('');
  const [scopedFilterKeywords, setScopedFilterKeywords] = useState<string[]>([]);
  const [selectedSources, setSelectedSources] = useState<SourcePlatform[]>(
    defaultReadySources
  );
  const [autoSync, setAutoSync] = useState(true);
  const [targetPerChannel, setTargetPerChannel] = useState<number>(25);
  const [isCustomTarget, setIsCustomTarget] = useState(false);
  const [customTargetInput, setCustomTargetInput] = useState('75');

  const [hasSavedDraft, setHasSavedDraft] = useState(false);
  const [connectPlatform, setConnectPlatform] =
    useState<SocialPlatformKey | null>(null);
  const hasHydratedDraftRef = useRef(false);
  const hasUserTouchedSourcesRef = useRef(false);
  const restoredChannelsFromDraftRef = useRef(false);

  useEffect(() => {
    if (
      !hasHydratedDraftRef.current ||
      hasUserTouchedSourcesRef.current ||
      restoredChannelsFromDraftRef.current
    ) {
      return;
    }
    setSelectedSources(defaultReadySources);
  }, [defaultReadySources]);

  const clampCustomTarget = (raw: string): number => {
    const parsed = Number.parseInt(raw, 10);
    if (!Number.isFinite(parsed)) return targetPerChannel;
    return Math.min(500, Math.max(5, parsed));
  };

  const effectiveTargetPerChannel = isCustomTarget
    ? clampCustomTarget(customTargetInput)
    : targetPerChannel;

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const nameInputRef = useRef<HTMLInputElement>(null);
  const keywordInputRef = useRef<HTMLInputElement>(null);

  // Restore saved wizard draft whenever active user changes
  useEffect(() => {
    if (typeof window === 'undefined') return;
    hasHydratedDraftRef.current = false;
    try {
      const raw = localStorage.getItem(draftStorageKey);
      if (!raw) {
        setStep(1);
        setName('');
        setDescription('');
        setBrandKeywords('');
        setScopeDraft(INITIAL_KEYWORD_SCOPE_DRAFT);
        setInitialKeywords([]);
        setKeywordDraft('');
        setScopedFilterKeywords([]);
        setScopedFilterDraft('');
        setHasSavedDraft(false);
        return;
      }
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<StoredNewProjectDraft>;
        if (parsed && typeof parsed === 'object') {
          if (parsed.step === 1 || parsed.step === 2) setStep(parsed.step);
          if (typeof parsed.name === 'string') setName(parsed.name);
          if (typeof parsed.description === 'string') {
            setDescription(parsed.description);
          }
          if (typeof parsed.brandKeywords === 'string') {
            setBrandKeywords(parsed.brandKeywords);
          }
          if (parsed.scopeConfig && typeof parsed.scopeConfig === 'object') {
            setScopeDraft({
              scopeType: parsed.scopeConfig.scopeType || 'global',
              targetAccounts: Array.isArray(parsed.scopeConfig.targetAccounts)
                ? parsed.scopeConfig.targetAccounts
                : [],
              postUrls: Array.isArray(parsed.scopeConfig.postUrls)
                ? parsed.scopeConfig.postUrls
                : [],
              maxRating:
                typeof parsed.scopeConfig.maxRating === 'number'
                  ? parsed.scopeConfig.maxRating
                  : null,
              dateRangeDays:
                parsed.scopeConfig.dateRangeDays === 7 ||
                parsed.scopeConfig.dateRangeDays === 30 ||
                parsed.scopeConfig.dateRangeDays === 90
                  ? parsed.scopeConfig.dateRangeDays
                  : null,
              excludeKeywords: Array.isArray(parsed.scopeConfig.excludeKeywords)
                ? parsed.scopeConfig.excludeKeywords
                : [],
            });
          }
          if (Array.isArray(parsed.keywords)) {
            setInitialKeywords(
              parsed.keywords.filter((k): k is string => typeof k === 'string')
            );
          }
          if (typeof parsed.keywordDraft === 'string') {
            setKeywordDraft(parsed.keywordDraft);
          }
          if (Array.isArray(parsed.scopedFilterKeywords)) {
            setScopedFilterKeywords(
              parsed.scopedFilterKeywords.filter(
                (k): k is string => typeof k === 'string'
              )
            );
          }
          if (typeof parsed.scopedFilterDraft === 'string') {
            setScopedFilterDraft(parsed.scopedFilterDraft);
          }
          if (
            Array.isArray(parsed.selectedChannels) &&
            parsed.selectedChannels.length > 0
          ) {
            const cleanedReadyChannels = parsed.selectedChannels.filter((ch) =>
              getChannelReadiness(ch, settings).ready
            );
            setSelectedSources(
              cleanedReadyChannels.length > 0
                ? cleanedReadyChannels
                : defaultReadySources
            );
            restoredChannelsFromDraftRef.current = true;
          }
          if (typeof parsed.autoSync === 'boolean') {
            setAutoSync(parsed.autoSync);
          }
          if (parsed.syncLimitMode === 'custom') {
            setIsCustomTarget(true);
            const rawCustom =
              typeof parsed.customSyncLimit === 'string'
                ? parsed.customSyncLimit
                : String(parsed.targetPerChannel || 75);
            setCustomTargetInput(rawCustom);
            const num = Number.parseInt(rawCustom, 10);
            if (Number.isFinite(num)) {
              setTargetPerChannel(Math.min(500, Math.max(5, num)));
            }
          } else if (typeof parsed.targetPerChannel === 'number') {
            setIsCustomTarget(false);
            setTargetPerChannel(parsed.targetPerChannel);
          }
          setHasSavedDraft(true);
        }
      }
    } catch {
      // Ignore malformed draft
    } finally {
      hasHydratedDraftRef.current = true;
    }
  }, [draftStorageKey]);

  // Debounced auto-save draft (300ms)
  useEffect(() => {
    if (!hasHydratedDraftRef.current || typeof window === 'undefined') return;
    const isMeaningful =
      step === 2 ||
      name.trim().length > 0 ||
      description.trim().length > 0 ||
      brandKeywords.trim().length > 0 ||
      initialKeywords.length > 0 ||
      keywordDraft.trim().length > 0 ||
      scopedFilterKeywords.length > 0 ||
      scopedFilterDraft.trim().length > 0 ||
      scopeDraft.scopeType !== 'global' ||
      scopeDraft.targetAccounts.length > 0 ||
      scopeDraft.postUrls.length > 0 ||
      scopeDraft.excludeKeywords.length > 0 ||
      scopeDraft.maxRating !== null ||
      scopeDraft.dateRangeDays !== INITIAL_KEYWORD_SCOPE_DRAFT.dateRangeDays;

    const timer = window.setTimeout(() => {
      try {
        if (!isMeaningful) {
          localStorage.removeItem(draftStorageKey);
          setHasSavedDraft(false);
          return;
        }
        const payload: StoredNewProjectDraft = {
          step,
          name,
          description,
          brandKeywords,
          scopeConfig: scopeDraft,
          keywords: initialKeywords,
          keywordDraft,
          scopedFilterKeywords,
          scopedFilterDraft,
          selectedChannels: selectedSources,
          autoSync,
          syncLimitMode: isCustomTarget ? 'custom' : 'preset',
          targetPerChannel,
          customSyncLimit: customTargetInput,
        };
        localStorage.setItem(draftStorageKey, JSON.stringify(payload));
        setHasSavedDraft(true);
      } catch {
        // Ignore storage quota errors
      }
    }, 300);

    return () => window.clearTimeout(timer);
  }, [
    draftStorageKey,
    step,
    name,
    description,
    brandKeywords,
    scopeDraft,
    initialKeywords,
    keywordDraft,
    scopedFilterKeywords,
    scopedFilterDraft,
    selectedSources,
    autoSync,
    isCustomTarget,
    targetPerChannel,
    customTargetInput,
  ]);

  const handleResetDraft = () => {
    try {
      localStorage.removeItem(draftStorageKey);
    } catch {
      // ignore
    }
    setStep(1);
    setName('');
    setDescription('');
    setBrandKeywords('');
    setScopeDraft(INITIAL_KEYWORD_SCOPE_DRAFT);
    setInitialKeywords([]);
    setKeywordDraft('');
    setScopedFilterKeywords([]);
    setScopedFilterDraft('');
    hasUserTouchedSourcesRef.current = false;
    restoredChannelsFromDraftRef.current = false;
    setSelectedSources(defaultReadySources);
    setAutoSync(true);
    setIsCustomTarget(false);
    setTargetPerChannel(25);
    setCustomTargetInput('75');
    setSubmitError(null);
    setHasSavedDraft(false);
    window.setTimeout(() => nameInputRef.current?.focus(), 30);
  };

  useEffect(() => {
    const id = window.setTimeout(() => {
      if (step === 1) {
        nameInputRef.current?.focus();
      } else {
        keywordInputRef.current?.focus();
      }
    }, 30);
    return () => window.clearTimeout(id);
  }, [step]);

  const resolvedPublicKeywords = useMemo(
    () => mergeUniqueKeywords(initialKeywords, parseCommaKeywords(keywordDraft)),
    [initialKeywords, keywordDraft]
  );
  const resolvedScopedFilterKeywords = useMemo(
    () =>
      mergeUniqueKeywords(
        scopedFilterKeywords,
        parseCommaKeywords(scopedFilterDraft)
      ),
    [scopedFilterKeywords, scopedFilterDraft]
  );
  const isMentionScope = scopeDraft.scopeType === 'account_mentions';
  const isTargetScope = scopeDraft.scopeType !== 'global';
  const resolvedKeywords = isTargetScope
    ? resolvedScopedFilterKeywords
    : resolvedPublicKeywords;
  const activePostUrls = useMemo(
    () => (scopeDraft.scopeType === 'account_content' ? scopeDraft.postUrls : []),
    [scopeDraft.postUrls, scopeDraft.scopeType]
  );

  const visibleSourceOptions = useMemo(() => {
    const allowed = new Set(getAllowedSourcesForScope(scopeDraft.scopeType));
    return SOURCE_OPTIONS.filter((opt) => allowed.has(opt.value));
  }, [scopeDraft.scopeType]);
  const effectiveSelectedSources = useMemo(() => {
    const allowed = new Set(getAllowedSourcesForScope(scopeDraft.scopeType));
    return selectedSources.filter((s) => allowed.has(s));
  }, [scopeDraft.scopeType, selectedSources]);

  const hasTargetForPlatform = useMemo(() => {
    return (src: SourcePlatform): boolean => {
      if (scopeDraft.targetAccounts.some((t) => t.platform === src)) {
        return true;
      }
      if (scopeDraft.scopeType === 'account_content') {
        return activePostUrls.some((u) => inferPlatformFromUrl(u) === src);
      }
      return false;
    };
  }, [activePostUrls, scopeDraft.scopeType, scopeDraft.targetAccounts]);

  const runnableEstimationSources = useMemo(
    () =>
      effectiveSelectedSources.filter((src) => {
        if (!getChannelReadiness(src, settings).ready) return false;
        if (isTargetScope) {
          return hasTargetForPlatform(src);
        }
        return true;
      }),
    [effectiveSelectedSources, hasTargetForPlatform, isTargetScope, settings]
  );
  const estimationKeywordCount = isTargetScope
    ? Math.max(1, resolvedKeywords.length)
    : resolvedKeywords.length;
  const estimatedInitialTotal =
    runnableEstimationSources.length *
    estimationKeywordCount *
    effectiveTargetPerChannel;
  const hasScopeTarget =
    scopeDraft.targetAccounts.length > 0 || activePostUrls.length > 0;
  const hasAnyKeyword = resolvedKeywords.length > 0;
  const canConfigurePull =
    scopeDraft.scopeType === 'global'
      ? resolvedPublicKeywords.length > 0
      : hasScopeTarget;
  const willAutoSync = canConfigurePull && autoSync;

  const summaryScopeLabel = useMemo(() => {
    if (
      scopeDraft.scopeType === 'account_content' &&
      scopeDraft.targetAccounts.length === 0 &&
      activePostUrls.length > 0
    ) {
      return 'URL Postingan';
    }
    if (scopeDraft.scopeType === 'account_content') {
      return 'Akun & Aplikasi Target';
    }
    if (scopeDraft.scopeType === 'account_mentions') {
      return 'Mention / Tag (@akun)';
    }
    return 'Keyword Publik';
  }, [activePostUrls.length, scopeDraft.scopeType, scopeDraft.targetAccounts.length]);

  const activeDraftValue = isTargetScope ? scopedFilterDraft : keywordDraft;
  const activeKeywordChips = isTargetScope
    ? scopedFilterKeywords
    : initialKeywords;

  const setActiveDraftValue = (val: string) => {
    if (isTargetScope) {
      setScopedFilterDraft(val);
    } else {
      setKeywordDraft(val);
    }
  };

  const handleAddKeywordChip = () => {
    const parsed = parseCommaKeywords(activeDraftValue);
    if (parsed.length === 0) return;
    if (isTargetScope) {
      setScopedFilterKeywords((prev) => mergeUniqueKeywords(prev, parsed));
      setScopedFilterDraft('');
    } else {
      setInitialKeywords((prev) => mergeUniqueKeywords(prev, parsed));
      setKeywordDraft('');
    }
    setSubmitError(null);
    keywordInputRef.current?.focus();
  };

  const handleRemoveKeywordChip = (kw: string) => {
    if (isTargetScope) {
      setScopedFilterKeywords((prev) => prev.filter((item) => item !== kw));
    } else {
      setInitialKeywords((prev) => prev.filter((item) => item !== kw));
    }
  };

  const toggleSource = (src: SourcePlatform) => {
    hasUserTouchedSourcesRef.current = true;
    setSelectedSources((prev) =>
      prev.includes(src) ? prev.filter((item) => item !== src) : [...prev, src]
    );
    setSubmitError(null);
  };

  const handleGoStep2 = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setSubmitError('Nama project wajib diisi.');
      nameInputRef.current?.focus();
      return;
    }
    setSubmitError(null);
    setStep(2);
  };

  const executeSubmit = async (skipKeywords = false) => {
    const cleanName = name.trim();
    if (!cleanName) {
      setStep(1);
      setSubmitError('Nama project wajib diisi.');
      nameInputRef.current?.focus();
      return;
    }
    if (isSubmitting) return;

    const finalKeywords = skipKeywords ? [] : resolvedKeywords;
    const scopeSubmission = skipKeywords
      ? {
          scopeType: 'global' as const,
          targetAccounts: [],
          postUrls: [],
          maxRating: null,
          dateRangeDays: null,
          excludeKeywords: [],
        }
      : resolveScopeSubmission(scopeDraft, finalKeywords.length > 0);
    const hasScopedTargets =
      scopeSubmission.targetAccounts.length > 0 ||
      scopeSubmission.postUrls.length > 0;

    if (!skipKeywords && scopeSubmission.scopeType !== 'global' && !hasScopedTargets) {
      setSubmitError(
        scopeDraft.scopeType === 'account_content'
          ? 'Pilih minimal 1 akun/aplikasi target atau masukkan link postingan spesifik.'
          : 'Pilih atau masukkan minimal 1 akun yang disebut (@mention).'
      );
      return;
    }

    const shouldCreateKeyword =
      !skipKeywords &&
      (scopeSubmission.scopeType === 'global'
        ? finalKeywords.length > 0
        : hasScopedTargets);

    if (shouldCreateKeyword && effectiveSelectedSources.length === 0) {
      setSubmitError('Pilih minimal 1 sumber data penarikan.');
      return;
    }

    const keywordsToSubmit =
      shouldCreateKeyword && finalKeywords.length === 0 ? [''] : finalKeywords;

    setIsSubmitting(true);
    setSubmitError(null);
    try {
      await onCreateProject({
        name: cleanName,
        description: description.trim(),
        brandKeywords: brandKeywords.trim(),
        initialKeywords: keywordsToSubmit,
        sources: effectiveSelectedSources,
        autoSync: shouldCreateKeyword && autoSync,
        targetPerChannel: effectiveTargetPerChannel,
        scopeType: scopeSubmission.scopeType,
        targetAccounts: scopeSubmission.targetAccounts,
        postUrls: scopeSubmission.postUrls,
        maxRating: scopeSubmission.maxRating,
        dateRangeDays: scopeSubmission.dateRangeDays,
        excludeKeywords: scopeSubmission.excludeKeywords,
        keywordFilter:
          finalKeywords.length > 0 ? finalKeywords.join(', ') : '',
      });
      try {
        localStorage.removeItem(draftStorageKey);
      } catch {
        // ignore
      }
    } catch (err) {
      setSubmitError(
        err instanceof Error ? err.message : 'Gagal membuat project baru.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="h-full overflow-y-auto px-4 sm:px-6 lg:px-8 py-6">
      <div className="max-w-5xl mx-auto space-y-6 pb-8">
        {/* Page Header + Breadcrumb */}
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-1.5 text-xs text-[#5B5A6E]">
              <span>Projects</span>
              <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="font-semibold text-[#121224]">Project Baru</span>
            </div>
            <h1 className="disp text-2xl font-bold tracking-tight text-[#121224]">
              Buat Project Riset Baru
            </h1>
            <p className="text-xs text-[#5B5A6E] max-w-xl leading-relaxed">
              Siapkan identitas project, cakupan target, serta sumber data awal dalam dua langkah.
            </p>
          </div>

          <button
            type="button"
            disabled={isSubmitting}
            onClick={onBack}
            className="inline-flex items-center gap-1.5 px-3.5 h-9 rounded-xl border border-[#DFD7C5] bg-[#FCFBF7] hover:bg-[#EFE9DA] text-xs font-semibold text-[#121224] transition-colors cursor-pointer disabled:opacity-50 shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Kembali</span>
          </button>
        </div>

        {/* 2-Column Layout */}
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* Left Column: 2-Step Wizard Form */}
          <div className="xl:col-span-8 min-w-0 rounded-2xl bg-[#FCFBF7] border border-[#DFD7C5] shadow-[0_2px_10px_rgba(18,18,36,0.04)] overflow-hidden">
            {/* 2-Step Indicator + Auto-save draft status */}
            <div className="px-5 py-3 border-b border-[#DFD7C5] bg-[#EFE9DA] flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => {
                    if (step === 2) {
                      setSubmitError(null);
                      setStep(1);
                    }
                  }}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg font-semibold transition-colors ${
                    step === 1
                      ? 'bg-[#EEF0FF] text-[#1D28F2] border border-[#CFD6FF]'
                      : 'text-[#121224] hover:bg-[#EAE5D6] cursor-pointer'
                  }`}
                >
                  {step === 2 && (
                    <Check
                      className="w-3.5 h-3.5 text-emerald-700"
                      aria-hidden="true"
                    />
                  )}
                  <span>1. Identitas Project</span>
                </button>

                <ChevronRight
                  className="w-3.5 h-3.5 text-[#8C857B] shrink-0"
                  aria-hidden="true"
                />

                <button
                  type="button"
                  disabled={isSubmitting || step === 2}
                  onClick={() => {
                    if (!name.trim()) {
                      setSubmitError('Nama project wajib diisi.');
                      nameInputRef.current?.focus();
                      return;
                    }
                    setSubmitError(null);
                    setStep(2);
                  }}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg font-semibold transition-colors ${
                    step === 2
                      ? 'bg-[#EEF0FF] text-[#1D28F2] border border-[#CFD6FF]'
                      : 'text-[#6B645C] hover:text-[#121224] cursor-pointer'
                  }`}
                >
                  <span>2. Keyword &amp; Sumber Data</span>
                </button>
              </div>

              {hasSavedDraft && (
                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-medium text-[#5B5A6E]">
                    Draft tersimpan otomatis
                  </span>
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={handleResetDraft}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#D5CCB8] bg-[#FCFBF7] hover:bg-[#F4EFE2] text-[11px] font-semibold text-[#121224] transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <RotateCcw className="w-3 h-3" aria-hidden="true" />
                    <span>Reset Draft</span>
                  </button>
                </div>
              )}
            </div>

            {step === 1 ? (
              <form onSubmit={handleGoStep2} className="p-6 space-y-5">
                <div>
                  <label
                    htmlFor="new-project-name"
                    className="block text-xs font-semibold text-[#121224] mb-1.5"
                  >
                    Nama Project
                  </label>
                  <input
                    ref={nameInputRef}
                    id="new-project-name"
                    type="text"
                    autoFocus
                    required
                    value={name}
                    onChange={(e) => {
                      setSubmitError(null);
                      setName(e.target.value);
                    }}
                    placeholder="Contoh: Riset Pembayaran QRIS"
                    className="w-full h-10 bg-[#FCFBF7] border border-[#D5CCB8] rounded-xl px-3.5 text-xs text-[#121224] placeholder:text-[#6B645C] focus:border-[#1D28F2] focus:ring-2 focus:ring-[#1D28F2]/15 focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="new-project-brand"
                    className="block text-xs font-semibold text-[#121224] mb-1.5"
                  >
                    Produk / Brand yang Diriset
                  </label>
                  <input
                    id="new-project-brand"
                    type="text"
                    value={brandKeywords}
                    onChange={(e) => setBrandKeywords(e.target.value)}
                    placeholder="Contoh: DANA, @danawallet"
                    aria-describedby="new-project-brand-hint"
                    className="w-full h-10 bg-[#FCFBF7] border border-[#D5CCB8] rounded-xl px-3.5 text-xs text-[#121224] placeholder:text-[#6B645C] focus:border-[#1D28F2] focus:ring-2 focus:ring-[#1D28F2]/15 focus:outline-none"
                  />
                  <p
                    id="new-project-brand-hint"
                    className="mt-1.5 text-[11px] leading-relaxed text-[#6B645C]"
                  >
                    Postingan media sosial hanya disimpan kalau menyebut salah satu nama ini, dan
                    aplikasi Play Store dipilih yang cocok dengan nama ini. Pisahkan dengan koma.
                    Kosongkan untuk riset topik umum tanpa brand.
                  </p>
                </div>

                <div>
                  <label
                    htmlFor="new-project-desc"
                    className="block text-xs font-semibold text-[#121224] mb-1.5"
                  >
                    Deskripsi Singkat (Disarankan)
                  </label>
                  <textarea
                    id="new-project-desc"
                    rows={4}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Jelaskan fokus riset dan istilah domainnya, misal: keluhan top up saldo, transfer, dan QRIS di aplikasi e-wallet."
                    aria-describedby="new-project-desc-hint"
                    className="w-full bg-[#FCFBF7] border border-[#D5CCB8] rounded-xl px-3.5 py-2.5 text-xs text-[#121224] placeholder:text-[#6B645C] focus:border-[#1D28F2] focus:ring-2 focus:ring-[#1D28F2]/15 focus:outline-none resize-none leading-relaxed"
                  />
                  <p
                    id="new-project-desc-hint"
                    className="mt-1.5 text-[11px] leading-relaxed text-[#6B645C]"
                  >
                    Istilah di sini dipakai untuk menyaring konten di luar konteks riset.
                  </p>
                </div>

                {submitError && (
                  <p className="text-xs font-medium text-rose-700">{submitError}</p>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[#EFE9DA]">
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={() => void executeSubmit(true)}
                    className="text-xs font-medium text-[#5B5A6E] hover:text-[#1D28F2] hover:underline underline-offset-2 cursor-pointer disabled:opacity-50"
                  >
                    Lewati, buat project kosong
                  </button>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={isSubmitting}
                      onClick={onBack}
                      className="px-3.5 h-9.5 rounded-xl border border-[#DFD7C5] bg-[#FCFBF7] text-xs font-semibold text-[#121224] hover:bg-[#EFE9DA] transition-colors cursor-pointer disabled:opacity-50"
                    >
                      Batal
                    </button>
                    <button
                      type="submit"
                      disabled={isSubmitting}
                      className="inline-flex items-center gap-1.5 px-4 h-9.5 rounded-xl bg-[#1D28F2] hover:bg-[#1620C9] text-white text-xs font-semibold shadow-sm transition-colors cursor-pointer disabled:opacity-60"
                    >
                      <span>Lanjut: Atur Keyword</span>
                      <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              </form>
            ) : (
              <div className="p-6 space-y-5">
                {/* Mode-Specific Scope Controls & Inputs */}
                <div className="space-y-5">
                  <KeywordScopeSelector
                    value={scopeDraft}
                    onChange={(next) => {
                      setSubmitError(null);
                      setSelectedSources((prev) => {
                        let nextSources = prev;
                        if (next.scopeType !== 'global') {
                          for (const target of next.targetAccounts) {
                            if (
                              getChannelReadiness(target.platform, settings)
                                .ready &&
                              !nextSources.includes(target.platform)
                            ) {
                              nextSources = [...nextSources, target.platform];
                            }
                          }
                        }
                        return nextSources;
                      });
                      setScopeDraft(next);
                    }}
                    onEnsureChannelSelected={(platform) => {
                      if (!getChannelReadiness(platform, settings).ready) {
                        return;
                      }
                      setSelectedSources((prev) =>
                        prev.includes(platform) ? prev : [...prev, platform]
                      );
                    }}
                    selectedSources={effectiveSelectedSources}
                    disabled={isSubmitting}
                  />

                  {/* Input Keyword Pencarian Publik vs Filter Kata Kunci Target */}
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <label
                        htmlFor="wizard-keyword-input"
                        className="block text-xs font-semibold text-[#121224]"
                      >
                        {scopeDraft.scopeType === 'global'
                          ? 'Keyword Pencarian Publik'
                          : 'Filter Kata Kunci Target (Opsional)'}
                      </label>
                      <span className="text-[11px] text-[#6B645C]">
                        {scopeDraft.scopeType === 'global'
                          ? 'Mencari postingan & ulasan publik · pisahkan koma (,) sebagai OR'
                          : 'Pisahkan koma (,) untuk filter OR pada target · kosongkan untuk menarik semua'}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        ref={keywordInputRef}
                        id="wizard-keyword-input"
                        type="text"
                        value={activeDraftValue}
                        onChange={(e) => {
                          setSubmitError(null);
                          setActiveDraftValue(e.target.value);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleAddKeywordChip();
                          }
                        }}
                        placeholder={
                          scopeDraft.scopeType === 'global'
                            ? 'Misal: gagal bayar, otp lama, saldo terpotong...'
                            : 'Filter opsional, misal: gagal login, otp...'
                        }
                        className="flex-1 min-w-0 h-10 bg-[#FCFBF7] border border-[#D5CCB8] rounded-xl px-3.5 text-xs text-[#121224] placeholder:text-[#6B645C] focus:border-[#1D28F2] focus:ring-2 focus:ring-[#1D28F2]/15 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={handleAddKeywordChip}
                        disabled={!activeDraftValue.trim()}
                        className="h-10 px-3.5 rounded-xl border border-[#D5CCB8] bg-[#FCFBF7] hover:border-[#1D28F2] hover:text-[#1D28F2] text-xs font-semibold text-[#121224] inline-flex items-center gap-1 transition-colors cursor-pointer disabled:opacity-50 shrink-0"
                      >
                        <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Tambah</span>
                      </button>
                    </div>

                    {activeKeywordChips.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {activeKeywordChips.map((kw) => (
                          <span
                            key={kw}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#F4EFE2] border border-[#D5CCB8] text-xs font-medium text-[#121224]"
                          >
                            <span>{kw}</span>
                            <button
                              type="button"
                              onClick={() => handleRemoveKeywordChip(kw)}
                              aria-label={`Hapus keyword ${kw}`}
                              className="text-[#6B645C] hover:text-rose-600 cursor-pointer"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Grid 3 Kolom Sumber Data Penarikan */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[#121224]">
                        Sumber Data Penarikan
                      </span>
                      <span className="text-[11px] text-[#6B645C]">
                        {effectiveSelectedSources.length} dipilih
                      </span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5">
                      {visibleSourceOptions.map((opt) => {
                        const selected = effectiveSelectedSources.includes(
                          opt.value
                        );
                        const readiness = getChannelReadiness(
                          opt.value,
                          settings
                        );
                        const socialKey = SOURCE_TO_SOCIAL_KEY[opt.value];
                        const missingTargetHint =
                          isTargetScope &&
                          selected &&
                          !hasTargetForPlatform(opt.value);
                        return (
                          <div
                            key={opt.value}
                            role="button"
                            tabIndex={0}
                            aria-pressed={selected}
                            onClick={() => toggleSource(opt.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                toggleSource(opt.value);
                              }
                            }}
                            className={`w-full min-h-[58px] px-3.5 py-2.5 rounded-xl border text-left flex items-center justify-between gap-2.5 transition-colors cursor-pointer focus:outline-none focus:ring-2 focus:ring-[#1D28F2]/20 ${
                              selected
                                ? 'border-[#1D28F2] bg-[#EEF0FF] text-[#1D28F2] font-medium'
                                : 'border-[#DFD7C5] bg-[#F4EFE2]/45 text-[#4A463F] hover:border-[#BDB29E]'
                            }`}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <SourceIcon
                                source={opt.value}
                                className="w-4 h-4 shrink-0"
                              />
                              <div className="min-w-0">
                                <span className="block text-xs leading-tight">
                                  {opt.label}
                                </span>
                                {!readiness.ready && (
                                  <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                                    <span className="text-[10.5px] text-[#8A5A00] font-normal">
                                      {readiness.badgeLabel}
                                    </span>
                                    {socialKey && (
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          setConnectPlatform(socialKey);
                                        }}
                                        className="text-[10.5px] font-semibold text-[#1D28F2] hover:underline cursor-pointer"
                                      >
                                        Hubungkan
                                      </button>
                                    )}
                                  </div>
                                )}
                                {missingTargetHint && (
                                  <span className="block text-[10.5px] text-[#8A5A00] font-normal mt-0.5">
                                    Belum ada target akun
                                  </span>
                                )}
                              </div>
                            </div>

                            <span
                              aria-hidden="true"
                              className={`w-4 h-4 rounded-full flex items-center justify-center shrink-0 ${
                                selected
                                  ? 'bg-[#1D28F2] text-white'
                                  : 'border border-[#D5CBB8] bg-[#FCFBF7]'
                              }`}
                            >
                              {selected && <Check className="w-2.5 h-2.5" />}
                            </span>
                          </div>
                        );
                      })}
                    </div>

                    {(() => {
                      const selectedNeedsLogin = visibleSourceOptions.filter(
                        (opt) =>
                          effectiveSelectedSources.includes(opt.value) &&
                          Boolean(SOURCE_TO_SOCIAL_KEY[opt.value]) &&
                          !getChannelReadiness(opt.value, settings).ready
                      );
                      if (selectedNeedsLogin.length === 0) return null;
                      const firstSocialKey =
                        SOURCE_TO_SOCIAL_KEY[selectedNeedsLogin[0].value] ||
                        null;
                      return (
                        <div className="rounded-xl border border-[#E6C685] bg-[#FDF6E7] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-[#5C3B09]">
                          <span className="inline-flex items-center gap-2 min-w-0 flex-1">
                            <AlertTriangle
                              className="w-4 h-4 text-[#B47814] shrink-0"
                              aria-hidden="true"
                            />
                            <span>
                              Kanal bertanda Perlu Login akan dilewati saat penarikan otomatis kecuali dihubungkan terlebih dahulu.
                            </span>
                          </span>
                          {firstSocialKey && (
                            <button
                              type="button"
                              onClick={() => setConnectPlatform(firstSocialKey)}
                              className="px-2.5 py-1 rounded-lg bg-[#FCFBF7] border border-[#D5CBB8] hover:border-[#1D28F2] text-[11px] font-semibold text-[#1D28F2] transition-colors cursor-pointer shrink-0"
                            >
                              Hubungkan Sekarang
                            </button>
                          )}
                        </div>
                      );
                    })()}
                  </div>
                </div>

                {/* Shared Bottom Section (Rendered Once Across All Scope Modes) */}
                <div className="pt-5 border-t border-dashed border-[#D5CCB8] space-y-4">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-xs font-bold text-[#121224]">
                        Pengaturan Penarikan Global
                      </h3>
                      <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-[#F4EFE2] border border-[#D5CCB8] font-mono text-[10px] font-semibold text-[#5B5A6E]">
                        Berlaku untuk semua mode
                      </span>
                    </div>
                    <p className="text-[11px] text-[#6B645C] leading-relaxed">
                      Filter dan batas penarikan di bawah ini diterapkan lintas mode Keyword Publik, Akun &amp; Aplikasi Target, maupun Mention / Tag.
                    </p>
                  </div>

                  <KeywordAdvancedFilters
                    value={scopeDraft}
                    onChange={(next) => {
                      setSubmitError(null);
                      setScopeDraft(next);
                    }}
                    selectedSources={effectiveSelectedSources}
                    disabled={isSubmitting}
                    showGlobalBadge
                  />

                  <div
                    className={`rounded-xl bg-[#F4EFE2]/55 border border-[#DFD7C5] p-3.5 space-y-2.5 transition-opacity ${
                      !canConfigurePull ? 'opacity-50 pointer-events-none' : ''
                    }`}
                  >
                    <label className="flex items-start gap-2.5 cursor-pointer">
                      <input
                        type="checkbox"
                        disabled={!canConfigurePull}
                        checked={autoSync}
                        onChange={(e) => {
                          setSubmitError(null);
                          setAutoSync(e.target.checked);
                        }}
                        className="mt-0.5 w-4 h-4 rounded border-[#D5CCB8] accent-[#1D28F2] cursor-pointer"
                      />
                      <div className="space-y-0.5">
                        <span className="block text-xs font-semibold text-[#121224]">
                          Langsung tarik data setelah project dibuat
                        </span>
                        {!canConfigurePull && (
                          <span className="block text-[11px] text-[#6B645C]">
                            {scopeDraft.scopeType === 'global'
                              ? 'Isi minimal 1 keyword di atas untuk mengaktifkan penarikan otomatis.'
                              : scopeDraft.scopeType === 'account_content'
                              ? 'Pilih minimal 1 akun/aplikasi target atau link postingan untuk mengaktifkan penarikan otomatis.'
                              : 'Pilih minimal 1 akun target untuk mengaktifkan penarikan otomatis.'}
                          </span>
                        )}
                      </div>
                    </label>

                    {canConfigurePull && autoSync && (
                      <div className="flex flex-wrap items-center justify-between gap-2 pl-6 pt-2 border-t border-[#DFD7C5]">
                        <span className="text-[11px] text-[#5B5A6E]">
                          Target kutipan per sumber:
                        </span>
                        <div className="flex flex-wrap items-center gap-2">
                          <div className="inline-flex rounded-xl border border-[#DFD7C5] bg-[#FCFBF7] p-0.5">
                            {TARGET_PRESETS.map((val) => {
                              const active =
                                !isCustomTarget && targetPerChannel === val;
                              return (
                                <button
                                  key={val}
                                  type="button"
                                  onClick={() => {
                                    setIsCustomTarget(false);
                                    setTargetPerChannel(val);
                                  }}
                                  className={`px-3 py-1 rounded-[9px] font-mono text-[11px] font-semibold transition-colors cursor-pointer ${
                                    active
                                      ? 'bg-[#1D28F2] text-white shadow-xs'
                                      : 'text-[#5B5A6E] hover:text-[#121224]'
                                  }`}
                                >
                                  {val}
                                </button>
                              );
                            })}
                            <button
                              type="button"
                              onClick={() => {
                                setIsCustomTarget(true);
                                const seed = TARGET_PRESETS.includes(
                                  targetPerChannel as (typeof TARGET_PRESETS)[number]
                                )
                                  ? Number.parseInt(customTargetInput, 10) || 75
                                  : targetPerChannel;
                                const clamped = Math.min(500, Math.max(5, seed));
                                setCustomTargetInput(String(clamped));
                                setTargetPerChannel(clamped);
                              }}
                              className={`px-3 py-1 rounded-[9px] text-[11px] font-semibold transition-colors cursor-pointer ${
                                isCustomTarget
                                  ? 'bg-[#1D28F2] text-white shadow-xs'
                                  : 'text-[#5B5A6E] hover:text-[#121224]'
                              }`}
                            >
                              Custom
                            </button>
                          </div>
                          {isCustomTarget && (
                            <input
                              type="number"
                              min={5}
                              max={500}
                              aria-label="Jumlah kutipan kustom per sumber"
                              value={customTargetInput}
                              onChange={(e) => {
                                const nextRaw = e.target.value;
                                setCustomTargetInput(nextRaw);
                                const parsed = Number.parseInt(nextRaw, 10);
                                if (Number.isFinite(parsed)) {
                                  setTargetPerChannel(
                                    Math.min(500, Math.max(5, parsed))
                                  );
                                }
                              }}
                              onBlur={() => {
                                const clamped =
                                  clampCustomTarget(customTargetInput);
                                setCustomTargetInput(String(clamped));
                                setTargetPerChannel(clamped);
                              }}
                              className="w-20 h-8 px-2.5 rounded-lg border border-[#D5CCB8] bg-[#FCFBF7] font-mono text-xs font-semibold text-[#121224] focus:border-[#1D28F2] focus:outline-none"
                            />
                          )}
                        </div>
                      </div>
                    )}
                  </div>

                  {submitError && (
                    <p className="text-xs font-medium text-rose-700">
                      {submitError}
                    </p>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[#EFE9DA]">
                    <button
                      type="button"
                      disabled={isSubmitting}
                      onClick={() => {
                        setSubmitError(null);
                        setStep(1);
                      }}
                      className="inline-flex items-center gap-1.5 px-3 h-9.5 rounded-xl border border-[#DFD7C5] bg-[#FCFBF7] hover:bg-[#EFE9DA] text-xs font-semibold text-[#121224] transition-colors cursor-pointer disabled:opacity-50"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Kembali ke Identitas</span>
                    </button>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={isSubmitting}
                        onClick={onBack}
                        className="px-3.5 h-9.5 rounded-xl border border-[#DFD7C5] bg-[#FCFBF7] text-xs font-semibold text-[#121224] hover:bg-[#EFE9DA] transition-colors cursor-pointer disabled:opacity-50"
                      >
                        Batal
                      </button>
                      <button
                        type="button"
                        disabled={isSubmitting}
                        onClick={() => void executeSubmit(false)}
                        className="px-4 h-9.5 rounded-xl bg-[#1D28F2] hover:bg-[#1620C9] text-white text-xs font-semibold shadow-sm transition-colors cursor-pointer disabled:opacity-60"
                      >
                        {isSubmitting
                          ? 'Menyiapkan Project...'
                          : willAutoSync
                          ? 'Buat & Tarik Data'
                          : 'Buat Project'}
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Right Column: Live Project Summary */}
          <aside className="xl:col-span-4 min-w-0 xl:sticky xl:top-6 xl:max-h-[calc(100vh-7.5rem)] xl:overflow-y-auto rounded-2xl bg-[#FCFBF7] border border-[#DFD7C5] shadow-[0_2px_10px_rgba(18,18,36,0.04)] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#EFE9DA]">
              <h2 className="disp text-sm font-bold text-[#121224]">
                Ringkasan Project
              </h2>
              <span className="px-2 py-0.5 rounded-full bg-[#EFE9DA] border border-[#DFD7C5] font-mono text-[10.5px] font-semibold text-[#5B5A6E] shrink-0 whitespace-nowrap">
                Langkah {step}/2
              </span>
            </div>

            {/* Nama Project */}
            <div className="space-y-1">
              <span className="block font-mono text-[10px] font-semibold uppercase tracking-wider text-[#6B645C]">
                Nama Project
              </span>
              {name.trim() ? (
                <p className="text-sm font-semibold text-[#121224] break-words">
                  {name.trim()}
                </p>
              ) : (
                <p className="text-xs italic text-[#8C857B]">Belum diisi</p>
              )}
              {description.trim() && (
                <p className="text-[11px] text-[#5B5A6E] line-clamp-2 leading-relaxed">
                  {description.trim()}
                </p>
              )}
            </div>

            {/* Cakupan & Target */}
            <div className="space-y-1.5 pt-3 border-t border-[#EFE9DA]">
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[#6B645C]">
                  Cakupan Penarikan
                </span>
                <span
                  className={`px-2 py-0.5 rounded-md border text-[10.5px] font-semibold max-w-full break-words ${
                    scopeDraft.scopeType === 'global'
                      ? 'bg-[#F4EFE2] text-[#5B5A6E] border-[#DFD7C5]'
                      : 'bg-[#EEF0FF] text-[#1D28F2] border-[#CFD6FF]'
                  }`}
                >
                  {summaryScopeLabel}
                </span>
              </div>

              {isTargetScope && scopeDraft.targetAccounts.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {scopeDraft.targetAccounts.map((t) => {
                    const displayLabel =
                      t.displayName &&
                      t.displayName.toLowerCase() !== t.identifier.toLowerCase()
                        ? t.displayName
                        : t.identifier;
                    return (
                      <span
                        key={`${t.platform}:${t.identifier}`}
                        title={`${displayLabel} · ${t.platform}`}
                        className="inline-flex items-center gap-1 max-w-full px-2 py-0.5 rounded-full bg-[#EEF0FF] border border-[#CFD6FF] text-[11px] font-medium text-[#121224]"
                      >
                        <SourceIcon source={t.platform} className="w-3 h-3 shrink-0" />
                        <span className="truncate max-w-[180px]">
                          {displayLabel} · {t.platform}
                        </span>
                      </span>
                    );
                  })}
                </div>
              )}

              <div className="pt-1 space-y-1">
                <span className="block text-[10.5px] font-semibold text-[#5B5A6E]">
                  {scopeDraft.scopeType === 'global'
                    ? 'Keyword Pencarian Publik'
                    : 'Filter Kata Kunci Target'}
                </span>
                {scopeDraft.scopeType === 'global' ? (
                  resolvedPublicKeywords.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5">
                      {resolvedPublicKeywords.map((kw) => (
                        <span
                          key={kw}
                          className="inline-flex items-center max-w-full break-words px-2 py-0.5 rounded-md bg-[#F4EFE2] border border-[#DFD7C5] font-mono text-[11px] text-[#121224]"
                        >
                          {kw}
                        </span>
                      ))}
                    </div>
                  ) : (
                    <p className="text-[11px] text-[#6B645C]">
                      Belum ada keyword ditambahkan.
                    </p>
                  )
                ) : resolvedScopedFilterKeywords.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5">
                    {resolvedScopedFilterKeywords.map((kw) => (
                      <span
                        key={kw}
                        className="inline-flex items-center max-w-full break-words px-2 py-0.5 rounded-md bg-[#F4EFE2] border border-[#DFD7C5] font-mono text-[11px] text-[#121224]"
                      >
                        {kw}
                      </span>
                    ))}
                  </div>
                ) : (
                  <p className="text-[11px] text-[#6B645C]">
                    Tanpa filter kata kunci (tarik semua konten target).
                  </p>
                )}
              </div>

              {((!isMentionScope &&
                effectiveSelectedSources.includes('Play Store') &&
                scopeDraft.maxRating != null) ||
                scopeDraft.dateRangeDays != null ||
                scopeDraft.excludeKeywords.length > 0 ||
                activePostUrls.length > 0) && (
                <div className="flex flex-wrap gap-1 pt-1">
                  {!isMentionScope &&
                    effectiveSelectedSources.includes('Play Store') &&
                    scopeDraft.maxRating != null && (
                      <span className="px-1.5 py-0.5 rounded bg-[#EFE9DA] text-[#121224] font-mono text-[10px]">
                        ★1–{scopeDraft.maxRating}
                      </span>
                    )}
                  {scopeDraft.dateRangeDays != null && (
                    <span className="px-1.5 py-0.5 rounded bg-[#EFE9DA] text-[#5B5A6E] text-[10px]">
                      {scopeDraft.dateRangeDays} hari terakhir
                    </span>
                  )}
                  {scopeDraft.excludeKeywords.length > 0 && (
                    <span className="px-1.5 py-0.5 rounded bg-[#EFE9DA] text-[#5B5A6E] text-[10px]">
                      Exclude: {scopeDraft.excludeKeywords.length}
                    </span>
                  )}
                  {activePostUrls.length > 0 && (
                    <span className="px-1.5 py-0.5 rounded bg-[#EFE9DA] text-[#5B5A6E] text-[10px]">
                      {activePostUrls.length} URL spesifik
                    </span>
                  )}
                </div>
              )}
            </div>

            {/* Sumber Data Aktif */}
            <div className="space-y-1.5 pt-3 border-t border-[#EFE9DA]">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[#6B645C]">
                  Sumber Data Aktif
                </span>
                <span className="font-mono text-[10.5px] font-semibold text-[#121224]">
                  {effectiveSelectedSources.length}
                </span>
              </div>
              {effectiveSelectedSources.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {effectiveSelectedSources.map((src) => (
                    <span
                      key={src}
                      className="inline-flex items-center gap-1.5 px-2 py-1 rounded-lg bg-[#F4EFE2] border border-[#DFD7C5] text-[11px] font-medium text-[#121224]"
                    >
                      <SourceIcon source={src} className="w-3.5 h-3.5 shrink-0" />
                      <span>{src}</span>
                    </span>
                  ))}
                </div>
              ) : (
                <p className="text-[11px] text-[#8C857B]">
                  Belum ada sumber dipilih.
                </p>
              )}
            </div>

            {/* Estimasi Penarikan Awal */}
            <div className="space-y-1 pt-3 border-t border-[#EFE9DA]">
              <span className="block font-mono text-[10px] font-semibold uppercase tracking-wider text-[#6B645C]">
                Estimasi Penarikan Awal
              </span>
              {willAutoSync ? (
                runnableEstimationSources.length > 0 ? (
                  <p className="text-xs font-semibold text-[#1D28F2]">
                    {runnableEstimationSources.length} sumber × {estimationKeywordCount}{' '}
                    keyword × {effectiveTargetPerChannel} kutipan = maks.{' '}
                    {estimatedInitialTotal} data awal
                  </p>
                ) : (
                  <p className="text-xs text-[#8A5A00]">
                    Belum ada sumber siap tarik (lengkapi target atau koneksi akun)
                  </p>
                )
              ) : (
                <p className="text-xs text-[#5B5A6E]">
                  Manual setelah project dibuat
                </p>
              )}
            </div>
          </aside>
        </div>
      </div>

      <ConnectSocialAccountModal
        isOpen={connectPlatform !== null}
        platform={connectPlatform}
        onClose={() => setConnectPlatform(null)}
        onConnected={async (platformKey, cookieMarker, updatedSettings) => {
          await onRefreshConfig?.(platformKey, cookieMarker, updatedSettings);
          const mappedSource = SOCIAL_KEY_TO_SOURCE[platformKey];
          if (mappedSource) {
            setSelectedSources((prev) =>
              prev.includes(mappedSource) ? prev : [...prev, mappedSource]
            );
          }
          setConnectPlatform(null);
        }}
      />
    </div>
  );
}
