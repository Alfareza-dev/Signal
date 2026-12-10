'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AtSign,
  BadgeCheck,
  Check,
  ChevronDown,
  Globe,
  Link2,
  Loader2,
  MessageSquareQuote,
  Plus,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import {
  KeywordScopeTargetAccount,
  KeywordScopeType,
  MonitoredAccount,
  MonitoredAccountSearchCandidate,
  SourcePlatform,
} from '@signal/shared';
import { API_BASE_URL, apiFetch, DATA_MODE } from '@/lib/apiClient';
import { SourceIcon } from './SourceBadge';

export interface KeywordScopeDraft {
  scopeType: KeywordScopeType;
  targetAccounts: KeywordScopeTargetAccount[];
  postUrls: string[];
  maxRating: number | null;
  dateRangeDays: 7 | 30 | 90 | null;
  excludeKeywords: string[];
}

export const INITIAL_KEYWORD_SCOPE_DRAFT: KeywordScopeDraft = {
  scopeType: 'global',
  targetAccounts: [],
  postUrls: [],
  maxRating: null,
  dateRangeDays: null,
  excludeKeywords: [],
};

const SOCIAL_ONLY_PLATFORMS: SourcePlatform[] = [
  'TikTok',
  'X / Twitter',
  'Instagram',
  'Threads',
  'Facebook',
];

const ACCOUNT_CONTENT_PLATFORMS: SourcePlatform[] = [
  'Play Store',
  'TikTok',
  'X / Twitter',
  'Instagram',
  'Threads',
  'Facebook',
];

type QuickSearchPlatform = 'Semua Medsos' | SourcePlatform;

const PLATFORM_SEARCH_KEY: Record<string, string> = {
  'Semua Medsos': 'all_social',
  'Play Store': 'playstore',
  TikTok: 'tiktok',
  'X / Twitter': 'twitter',
  Instagram: 'instagram',
  Threads: 'threads',
  Facebook: 'facebook',
};

const RESERVED_SOCIAL_SEGMENTS = new Set([
  'p',
  'reel',
  'reels',
  'stories',
  'story',
  'explore',
  'accounts',
  'direct',
  'search',
  'home',
  'i',
  'intent',
  'hashtag',
  'tag',
  'tags',
  'discover',
  'share',
  'video',
  'music',
  'login',
  'signup',
  'setting',
  'settings',
  'notifications',
  'messages',
  'web',
]);

const AVATAR_TONES = [
  'bg-[#EEF0FF] text-[#1D28F2] border-[#CFD6FF]',
  'bg-[#EFE9DA] text-[#5E4B27] border-[#DFD7C5]',
  'bg-[#E7F2EC] text-[#1E6B47] border-[#C6E0D1]',
  'bg-[#F7EFE0] text-[#8A5A00] border-[#E5D3B3]',
];

function getInitials(label: string): string {
  const clean = label.replace(/^@+/, '').trim();
  if (!clean) return '?';
  const parts = clean.split(/[\s._-]+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return clean.slice(0, 2).toUpperCase();
}

function getAvatarTone(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  }
  return AVATAR_TONES[Math.abs(hash) % AVATAR_TONES.length];
}

function resolveAvatarSrc(avatarUrl?: string): string | undefined {
  if (!avatarUrl) return undefined;
  if (avatarUrl.startsWith('/api/v1/config/avatar-proxy')) {
    return `${API_BASE_URL}${avatarUrl.slice('/api/v1'.length)}`;
  }
  if (avatarUrl.startsWith('/config/avatar-proxy')) {
    return `${API_BASE_URL}${avatarUrl}`;
  }
  return avatarUrl;
}

function isValidPlayStorePackageId(value: string): boolean {
  return /^[a-zA-Z0-9_]+(\.[a-zA-Z0-9_]+)+$/.test(value.trim());
}

function extractPlayStoreIdClient(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/play\.google\.com/i.test(trimmed) || /[?&]id=/i.test(trimmed)) {
    try {
      const url = new URL(
        /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`
      );
      const id = url.searchParams.get('id')?.trim();
      if (id && isValidPlayStorePackageId(id)) {
        return id;
      }
    } catch {
      const m = trimmed.match(
        /[?&]id=([a-zA-Z0-9_]+(?:\.[a-zA-Z0-9_]+)+)/
      );
      if (m?.[1]) return m[1];
    }
  }
  return null;
}

function normalizeSocialHandleClient(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';

  const looksLikeUrl =
    /^https?:\/\//i.test(trimmed) ||
    /^(?:www\.|m\.)?(?:instagram\.com|tiktok\.com|x\.com|twitter\.com|threads\.net|threads\.com|facebook\.com|fb\.com|fb\.watch)\//i.test(
      trimmed
    );

  if (looksLikeUrl) {
    try {
      const url = new URL(
        /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`
      );
      const segments = url.pathname
        .split('/')
        .map((s) => s.trim())
        .filter(Boolean);
      for (const seg of segments) {
        const clean = seg.replace(/^@+/, '').replace(/[^a-zA-Z0-9._-]/g, '');
        if (!clean || RESERVED_SOCIAL_SEGMENTS.has(clean.toLowerCase())) {
          continue;
        }
        return `@${clean}`;
      }
    } catch {
      // Fall through
    }
  }

  const stripped = trimmed
    .replace(/^@+/, '')
    .replace(/\s+/g, '')
    .replace(/[^a-zA-Z0-9._-]/g, '');
  return stripped ? `@${stripped}` : '';
}

function normalizeIdentifierForPlatform(
  raw: string,
  platform: SourcePlatform
): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';

  if (platform === 'Play Store') {
    const extracted = extractPlayStoreIdClient(trimmed);
    if (extracted) return extracted;
    return trimmed.replace(/^@+/, '');
  }

  return normalizeSocialHandleClient(trimmed);
}

function inferPlatformFromInput(
  raw: string,
  fallbackPlatform: SourcePlatform
): SourcePlatform {
  const lower = raw.trim().toLowerCase();
  if (
    lower.includes('play.google.com') ||
    isValidPlayStorePackageId(raw.trim())
  ) {
    return 'Play Store';
  }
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
  return fallbackPlatform;
}

function parseUrlLines(raw: string): string[] {
  return raw
    .split(/[\n,]+/)
    .map((s) => s.trim())
    .filter((s) => /^https?:\/\//i.test(s));
}

function parseCommaWords(raw: string): string[] {
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

interface KeywordScopeSelectorProps {
  value: KeywordScopeDraft;
  onChange: (next: KeywordScopeDraft) => void;
  onEnsureChannelSelected?: (platform: SourcePlatform) => void;
  monitoredAccounts?: MonitoredAccount[];
  selectedSources?: SourcePlatform[];
  disabled?: boolean;
}

function TargetChipAvatar({
  avatarUrl,
  label,
}: {
  avatarUrl?: string;
  label: string;
}) {
  const [imgError, setImgError] = useState(false);
  const src = resolveAvatarSrc(avatarUrl);
  useEffect(() => {
    setImgError(false);
  }, [src]);

  if (src && !imgError) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={src}
        alt={label}
        referrerPolicy="no-referrer"
        onError={() => setImgError(true)}
        className="w-4 h-4 rounded-full object-cover shrink-0 border border-[#DFD7C5]"
      />
    );
  }
  return null;
}

function CandidateAvatar({
  avatarUrl,
  label,
  isSocial,
  platformBadge,
}: {
  avatarUrl?: string;
  label: string;
  isSocial: boolean;
  platformBadge?: SourcePlatform;
}) {
  const [failed, setFailed] = useState(false);
  const resolvedSrc = resolveAvatarSrc(avatarUrl);

  useEffect(() => {
    setFailed(false);
  }, [resolvedSrc]);

  const shapeCls = isSocial ? 'rounded-full' : 'rounded-lg';

  return (
    <div className="relative w-8 h-8 shrink-0">
      {resolvedSrc && !failed ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={resolvedSrc}
          alt={label}
          width={32}
          height={32}
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className={`w-8 h-8 object-cover border border-[#DFD7C5] bg-[#F4EFE2] ${shapeCls}`}
        />
      ) : (
        <div
          className={`w-8 h-8 border flex items-center justify-center text-[11px] font-bold ${shapeCls} ${getAvatarTone(
            label
          )}`}
        >
          {getInitials(label)}
        </div>
      )}
      {platformBadge && (
        <span
          title={platformBadge}
          className="absolute -bottom-1 -right-1 w-4 h-4 rounded-full bg-[#FCFBF7] border border-[#DFD7C5] shadow-xs flex items-center justify-center"
        >
          <SourceIcon source={platformBadge} className="w-2.5 h-2.5" />
        </span>
      )}
    </div>
  );
}

export function KeywordScopeSelector({
  value,
  onChange,
  onEnsureChannelSelected,
  monitoredAccounts = [],
  selectedSources = [],
  disabled = false,
}: KeywordScopeSelectorProps) {
  const [quickPlatform, setQuickPlatform] =
    useState<QuickSearchPlatform>('Semua Medsos');
  const [quickInput, setQuickInput] = useState('');
  const [quickError, setQuickError] = useState<string | null>(null);

  const [candidates, setCandidates] = useState<MonitoredAccountSearchCandidate[]>(
    []
  );
  const [verifiedOnly, setVerifiedOnly] = useState(false);
  const [isSearching, setIsSearching] = useState(false);
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(-1);

  const comboboxRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const skipNextSearchRef = useRef(false);
  const searchAbortRef = useRef<AbortController | null>(null);

  const platformChoices: QuickSearchPlatform[] =
    value.scopeType === 'account_mentions'
      ? ['Semua Medsos', ...SOCIAL_ONLY_PLATFORMS]
      : ['Semua Medsos', ...ACCOUNT_CONTENT_PLATFORMS];

  const activeQuickPlatform: QuickSearchPlatform = platformChoices.includes(
    quickPlatform
  )
    ? quickPlatform
    : 'Semua Medsos';
  const isAllSocial = activeQuickPlatform === 'Semua Medsos';
  const isPlayStore = activeQuickPlatform === 'Play Store';
  const isSocial = !isPlayStore;

  const visibleCandidates = useMemo(() => {
    const filtered =
      isSocial && verifiedOnly
        ? candidates.filter((c) => Boolean(c.verified))
        : candidates;
    return filtered.slice(0, 8);
  }, [candidates, isSocial, verifiedOnly]);

  const multiPlatformBatchGroup = useMemo(() => {
    if (!isAllSocial || visibleCandidates.length < 2) return null;
    const grouped = new Map<
      string,
      Array<{
        platform: SourcePlatform;
        identifier: string;
        displayName?: string;
        avatarUrl?: string;
      }>
    >();
    for (const cand of visibleCandidates) {
      const plat = cand.platform;
      if (!plat || !SOCIAL_ONLY_PLATFORMS.includes(plat)) continue;
      const key = cand.identifier.toLowerCase();
      const arr = grouped.get(key) || [];
      if (!arr.some((x) => x.platform === plat)) {
        const trimmedDisplay = cand.displayName?.trim() || '';
        const hasDistinctDisplay =
          Boolean(trimmedDisplay) &&
          trimmedDisplay.toLowerCase() !== cand.identifier.trim().toLowerCase();
        arr.push({
          platform: plat,
          identifier: cand.identifier,
          displayName: hasDistinctDisplay ? trimmedDisplay : undefined,
          avatarUrl: cand.avatarUrl,
        });
      }
      grouped.set(key, arr);
    }

    let best: Array<{
      platform: SourcePlatform;
      identifier: string;
      displayName?: string;
      avatarUrl?: string;
    }> | null = null;
    for (const arr of grouped.values()) {
      if (arr.length >= 2 && (!best || arr.length > best.length)) {
        best = arr;
      }
    }
    if (!best) return null;
    const missing = best.filter(
      (item) =>
        !value.targetAccounts.some(
          (t) =>
            t.platform === item.platform &&
            t.identifier.toLowerCase() === item.identifier.toLowerCase()
        )
    );
    return missing.length >= 2 ? missing : null;
  }, [isAllSocial, value.targetAccounts, visibleCandidates]);

  const directSocialPreview = useMemo(() => {
    if (!isSocial) return '';
    return normalizeSocialHandleClient(quickInput);
  }, [quickInput, isSocial]);

  const showManualSocialOption = Boolean(
    isSocial &&
      directSocialPreview &&
      directSocialPreview.length >= 3 &&
      !candidates.some(
        (c) => c.identifier.toLowerCase() === directSocialPreview.toLowerCase()
      )
  );

  const totalDropdownOptions =
    visibleCandidates.length + (showManualSocialOption ? 1 : 0);

  useEffect(() => {
    const onPointerDown = (event: MouseEvent) => {
      if (
        comboboxRef.current &&
        !comboboxRef.current.contains(event.target as Node)
      ) {
        setIsDropdownOpen(false);
        setHighlightedIndex(-1);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, []);

  useEffect(() => {
    if (value.scopeType === 'global') {
      searchAbortRef.current?.abort();
      setCandidates([]);
      setIsSearching(false);
      setHasSearched(false);
      setIsDropdownOpen(false);
      setHighlightedIndex(-1);
      return;
    }

    if (skipNextSearchRef.current) {
      skipNextSearchRef.current = false;
      return;
    }

    const trimmed = quickInput.trim();
    const effectiveLength = isSocial
      ? normalizeSocialHandleClient(trimmed).replace(/^@/, '').length
      : (extractPlayStoreIdClient(trimmed) || trimmed).length;

    if (effectiveLength < 2) {
      searchAbortRef.current?.abort();
      setCandidates([]);
      setIsSearching(false);
      setHasSearched(false);
      setIsDropdownOpen(false);
      setHighlightedIndex(-1);
      return;
    }

    const timer = setTimeout(async () => {
      searchAbortRef.current?.abort();
      const controller = new AbortController();
      searchAbortRef.current = controller;

      setIsSearching(true);
      setIsDropdownOpen(true);
      setHighlightedIndex(-1);

      try {
        if (DATA_MODE === 'api') {
          const platformKey =
            PLATFORM_SEARCH_KEY[activeQuickPlatform] || activeQuickPlatform;
          const res = await apiFetch<MonitoredAccountSearchCandidate[]>(
            `/config/monitored-accounts/search?platform=${encodeURIComponent(
              platformKey
            )}&q=${encodeURIComponent(trimmed)}`,
            { signal: controller.signal }
          );
          if (!controller.signal.aborted) {
            setCandidates(Array.isArray(res) ? res : []);
            setHasSearched(true);
          }
        } else {
          if (!controller.signal.aborted) {
            setCandidates([]);
            setHasSearched(true);
          }
        }
      } catch {
        if (!controller.signal.aborted) {
          setCandidates([]);
          setHasSearched(true);
        }
      } finally {
        if (!controller.signal.aborted) {
          setIsSearching(false);
        }
      }
    }, 350);

    return () => {
      clearTimeout(timer);
    };
  }, [activeQuickPlatform, isSocial, quickInput, value.scopeType]);

  useEffect(() => {
    return () => {
      searchAbortRef.current?.abort();
    };
  }, []);

  const availableMonitored = useMemo(() => {
    return monitoredAccounts.filter((acc) => {
      if (!acc.active) return false;
      if (value.scopeType === 'account_mentions') {
        return SOCIAL_ONLY_PLATFORMS.includes(acc.platform);
      }
      return ACCOUNT_CONTENT_PLATFORMS.includes(acc.platform);
    });
  }, [monitoredAccounts, value.scopeType]);

  const isTargetSelected = (platform: SourcePlatform, identifier: string) =>
    value.targetAccounts.some(
      (t) =>
        t.platform === platform &&
        t.identifier.toLowerCase() === identifier.toLowerCase()
    );

  const handleScopeChange = (nextScope: KeywordScopeType) => {
    if (disabled || nextScope === value.scopeType) return;
    setQuickError(null);
    setIsDropdownOpen(false);
    setHighlightedIndex(-1);
    const filteredTargets =
      nextScope === 'account_mentions'
        ? value.targetAccounts.filter((t) =>
            SOCIAL_ONLY_PLATFORMS.includes(t.platform)
          )
        : value.targetAccounts;
    onChange({
      ...value,
      scopeType: nextScope,
      targetAccounts: filteredTargets,
      maxRating: nextScope === 'account_mentions' ? null : value.maxRating,
    });
  };

  const toggleMonitoredAccount = (acc: MonitoredAccount) => {
    if (disabled) return;
    setQuickError(null);
    const normalizedId = normalizeIdentifierForPlatform(acc.handle, acc.platform);
    if (!normalizedId) return;
    if (isTargetSelected(acc.platform, normalizedId)) {
      onChange({
        ...value,
        targetAccounts: value.targetAccounts.filter(
          (t) =>
            !(
              t.platform === acc.platform &&
              t.identifier.toLowerCase() === normalizedId.toLowerCase()
            )
        ),
      });
    } else {
      const trimmedDisplay = acc.displayName?.trim();
      const hasDistinctDisplay =
        Boolean(trimmedDisplay) &&
        trimmedDisplay!.toLowerCase() !== normalizedId.toLowerCase();
      onChange({
        ...value,
        targetAccounts: [
          ...value.targetAccounts,
          {
            platform: acc.platform,
            identifier: normalizedId,
            ...(hasDistinctDisplay ? { displayName: trimmedDisplay } : {}),
            ...(acc.avatarUrl ? { avatarUrl: acc.avatarUrl } : {}),
          },
        ],
      });
      onEnsureChannelSelected?.(acc.platform);
    }
  };

  const handleAddTargetItemsBatch = (
    items: Array<{
      platform: SourcePlatform;
      identifier: string;
      displayName?: string;
      avatarUrl?: string;
    }>
  ) => {
    if (disabled || items.length === 0) return;
    const additions: KeywordScopeTargetAccount[] = [];
    for (const candidate of items) {
      const normalizedId = normalizeIdentifierForPlatform(
        candidate.identifier,
        candidate.platform
      );
      if (!normalizedId) continue;
      const alreadyExists =
        isTargetSelected(candidate.platform, normalizedId) ||
        additions.some(
          (a) =>
            a.platform === candidate.platform &&
            a.identifier.toLowerCase() === normalizedId.toLowerCase()
        );
      if (alreadyExists) continue;
      const trimmedDisplay = candidate.displayName?.trim();
      const hasDistinctDisplay =
        Boolean(trimmedDisplay) &&
        trimmedDisplay!.toLowerCase() !== normalizedId.toLowerCase();
      additions.push({
        platform: candidate.platform,
        identifier: normalizedId,
        ...(hasDistinctDisplay ? { displayName: trimmedDisplay } : {}),
        ...(candidate.avatarUrl ? { avatarUrl: candidate.avatarUrl } : {}),
      });
    }

    if (additions.length === 0) {
      setQuickError('Semua target tersebut sudah masuk daftar.');
      setIsDropdownOpen(false);
      setHighlightedIndex(-1);
      return;
    }

    skipNextSearchRef.current = true;
    searchAbortRef.current?.abort();
    setQuickError(null);
    setQuickInput('');
    setCandidates([]);
    setHasSearched(false);
    setIsSearching(false);
    setIsDropdownOpen(false);
    setHighlightedIndex(-1);

    onChange({
      ...value,
      targetAccounts: [...value.targetAccounts, ...additions],
    });
    for (const added of additions) {
      onEnsureChannelSelected?.(added.platform);
    }
  };

  const handleAddTargetItem = (candidate: {
    platform: SourcePlatform;
    identifier: string;
    displayName?: string;
    avatarUrl?: string;
  }) => {
    if (disabled) return;
    const normalizedId = normalizeIdentifierForPlatform(
      candidate.identifier,
      candidate.platform
    );
    if (!normalizedId) return;

    if (isTargetSelected(candidate.platform, normalizedId)) {
      setQuickError(
        `${normalizedId} pada ${candidate.platform} sudah masuk daftar target.`
      );
      setIsDropdownOpen(false);
      setHighlightedIndex(-1);
      return;
    }

    const trimmedDisplay = candidate.displayName?.trim();
    const hasDistinctDisplay =
      Boolean(trimmedDisplay) &&
      trimmedDisplay!.toLowerCase() !== normalizedId.toLowerCase();

    skipNextSearchRef.current = true;
    searchAbortRef.current?.abort();
    setQuickError(null);
    setQuickInput('');
    setCandidates([]);
    setHasSearched(false);
    setIsSearching(false);
    setIsDropdownOpen(false);
    setHighlightedIndex(-1);

    onChange({
      ...value,
      targetAccounts: [
        ...value.targetAccounts,
        {
          platform: candidate.platform,
          identifier: normalizedId,
          ...(hasDistinctDisplay ? { displayName: trimmedDisplay } : {}),
          ...(candidate.avatarUrl ? { avatarUrl: candidate.avatarUrl } : {}),
        },
      ],
    });
    onEnsureChannelSelected?.(candidate.platform);
  };

  const handleAddInlineTarget = () => {
    if (disabled || !quickInput.trim()) return;
    const detectedPlatform = inferPlatformFromInput(
      quickInput,
      isAllSocial ? 'TikTok' : (activeQuickPlatform as SourcePlatform)
    );
    const hasExplicitUrlOrPkg =
      isAllSocial &&
      inferPlatformFromInput(quickInput, 'Play Store') !== 'Play Store'
        ? true
        : isValidPlayStorePackageId(quickInput.trim()) ||
          /play\.google\.com/i.test(quickInput);

    if (isAllSocial && !hasExplicitUrlOrPkg) {
      const normalized = normalizeSocialHandleClient(quickInput);
      if (!normalized) return;
      if (multiPlatformBatchGroup && multiPlatformBatchGroup.length >= 2) {
        handleAddTargetItemsBatch(multiPlatformBatchGroup);
        return;
      }
      handleAddTargetItemsBatch(
        SOCIAL_ONLY_PLATFORMS.map((sp) => ({
          platform: sp,
          identifier: normalized,
        }))
      );
      return;
    }

    const targetPlatform =
      value.scopeType === 'account_mentions' &&
      !SOCIAL_ONLY_PLATFORMS.includes(detectedPlatform)
        ? 'TikTok'
        : detectedPlatform;

    const identifier = normalizeIdentifierForPlatform(quickInput, targetPlatform);
    if (!identifier) return;

    if (
      targetPlatform === 'Play Store' &&
      !isValidPlayStorePackageId(identifier)
    ) {
      setQuickError(
        'Pilih aplikasi dari daftar hasil pencarian atau masukkan Package ID lengkap (contoh: com.gojek.app).'
      );
      inputRef.current?.focus();
      return;
    }

    handleAddTargetItem({
      platform: targetPlatform,
      identifier,
    });
  };

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' && totalDropdownOptions > 0) {
      e.preventDefault();
      if (!isDropdownOpen) {
        setIsDropdownOpen(true);
        setHighlightedIndex(0);
      } else {
        setHighlightedIndex((prev) => (prev + 1) % totalDropdownOptions);
      }
      return;
    }

    if (e.key === 'ArrowUp' && totalDropdownOptions > 0 && isDropdownOpen) {
      e.preventDefault();
      setHighlightedIndex((prev) =>
        prev <= 0 ? totalDropdownOptions - 1 : prev - 1
      );
      return;
    }

    if (e.key === 'Escape' && isDropdownOpen) {
      e.preventDefault();
      e.stopPropagation();
      setIsDropdownOpen(false);
      setHighlightedIndex(-1);
      return;
    }

    if (e.key === 'Enter') {
      e.preventDefault();
      if (isDropdownOpen && highlightedIndex >= 0) {
        if (highlightedIndex < visibleCandidates.length) {
          const picked = visibleCandidates[highlightedIndex];
          const pickedPlatform: SourcePlatform =
            picked.platform ||
            (isAllSocial ? 'TikTok' : (activeQuickPlatform as SourcePlatform));
          handleAddTargetItem({
            platform: pickedPlatform,
            identifier: picked.identifier,
            displayName: picked.displayName,
            avatarUrl: picked.avatarUrl,
          });
          return;
        }
        if (showManualSocialOption && directSocialPreview) {
          if (isAllSocial) {
            handleAddTargetItemsBatch(
              SOCIAL_ONLY_PLATFORMS.map((sp) => ({
                platform: sp,
                identifier: directSocialPreview,
              }))
            );
          } else {
            handleAddTargetItem({
              platform: activeQuickPlatform as SourcePlatform,
              identifier: directSocialPreview,
            });
          }
          return;
        }
      }
      handleAddInlineTarget();
    }
  };

  const handleRemoveTarget = (target: KeywordScopeTargetAccount) => {
    if (disabled) return;
    onChange({
      ...value,
      targetAccounts: value.targetAccounts.filter(
        (t) =>
          !(
            t.platform === target.platform &&
            t.identifier.toLowerCase() === target.identifier.toLowerCase()
          )
      ),
    });
  };

  return (
    <div className="space-y-3">
      {/* 3-option scope segmented pill */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold text-[#121224]">
            Cakupan Penarikan
          </span>
          <span className="text-[11px] text-[#6B645C]">
            {value.scopeType === 'global'
              ? 'Cari postingan & ulasan publik berdasarkan kata kunci'
              : value.scopeType === 'account_content'
                ? 'Tarik ulasan aplikasi Play Store atau komentar pada postingan akun resmi'
                : 'Tarik postingan publik pengguna lain yang menyebut atau menandai @akun'}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-1 rounded-xl border border-[#DFD7C5] bg-[#EFE9DA] p-1">
          {(
            [
              {
                id: 'global',
                label: 'Keyword Publik',
                icon: Globe,
              },
              {
                id: 'account_content',
                label: 'Akun & Aplikasi Target',
                icon: MessageSquareQuote,
              },
              {
                id: 'account_mentions',
                label: 'Mention / Tag (@akun)',
                icon: AtSign,
              },
            ] as const
          ).map((opt) => {
            const active = value.scopeType === opt.id;
            const Icon = opt.icon;
            return (
              <button
                key={opt.id}
                type="button"
                disabled={disabled}
                onClick={() => handleScopeChange(opt.id)}
                className={`inline-flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-[9px] text-[11.5px] font-semibold transition-colors cursor-pointer disabled:opacity-50 ${
                  active
                    ? 'bg-[#1D28F2] text-white shadow-xs'
                    : 'text-[#4A463F] hover:text-[#121224] hover:bg-[#FCFBF7]/70'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span className="truncate">{opt.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Target Account / App Picker when scope != global */}
      {value.scopeType !== 'global' && (
        <div className="rounded-xl border border-[#DFD7C5] bg-[#FCFBF7] p-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[#121224]">
              {value.scopeType === 'account_mentions'
                ? 'Akun Target yang Disebut / Ditandai'
                : 'Akun atau Aplikasi Target'}
            </span>
            <span className="text-[11px] font-mono text-[#6B645C]">
              {value.targetAccounts.length} dipilih
            </span>
          </div>

          {availableMonitored.length > 0 && (
            <div className="space-y-1.5">
              <span className="block text-[11px] text-[#6B645C]">
                Pilih cepat dari Deteksi Mention:
              </span>
              <div className="flex flex-wrap gap-1.5">
                {availableMonitored.map((acc) => {
                  const normalizedId = normalizeIdentifierForPlatform(
                    acc.handle,
                    acc.platform
                  );
                  const selected = isTargetSelected(acc.platform, normalizedId);
                  const trimmedDisplay = acc.displayName?.trim() || '';
                  const hasDistinctDisplay =
                    Boolean(trimmedDisplay) &&
                    trimmedDisplay.toLowerCase() !== normalizedId.toLowerCase();
                  return (
                    <button
                      key={acc.id}
                      type="button"
                      disabled={disabled}
                      onClick={() => toggleMonitoredAccount(acc)}
                      title={`${hasDistinctDisplay ? `${trimmedDisplay} (${normalizedId})` : normalizedId} · ${acc.platform}`}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11.5px] font-medium transition-colors cursor-pointer disabled:opacity-50 ${
                        selected
                          ? 'border-[#1D28F2] bg-[#EEF0FF] text-[#1D28F2]'
                          : 'border-[#DFD7C5] bg-[#F4EFE2]/70 text-[#121224] hover:border-[#BDB29E]'
                      }`}
                    >
                      <span
                        title={acc.platform}
                        className="inline-flex items-center shrink-0"
                      >
                        <SourceIcon
                          source={acc.platform}
                          className="w-3.5 h-3.5 shrink-0"
                        />
                      </span>
                      {acc.avatarUrl && (
                        <TargetChipAvatar
                          avatarUrl={acc.avatarUrl}
                          label={hasDistinctDisplay ? trimmedDisplay : normalizedId}
                        />
                      )}
                      <span className="truncate max-w-[200px]">
                        {hasDistinctDisplay ? trimmedDisplay : normalizedId} · {acc.platform}
                      </span>
                      {selected && (
                        <Check className="w-3 h-3 shrink-0" aria-hidden="true" />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Inline add @username or packageId with live autocomplete */}
          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            <div className="relative shrink-0">
              <select
                value={activeQuickPlatform}
                disabled={disabled}
                onChange={(e) => {
                  searchAbortRef.current?.abort();
                  setQuickError(null);
                  setQuickPlatform(e.target.value as QuickSearchPlatform);
                  setCandidates([]);
                  setVerifiedOnly(false);
                  setHasSearched(false);
                  setIsSearching(false);
                  setIsDropdownOpen(false);
                  setHighlightedIndex(-1);
                }}
                aria-label="Platform target"
                className="appearance-none h-9 pl-2.5 pr-7 rounded-lg border border-[#D5CCB8] bg-[#FCFBF7] text-[11.5px] font-medium text-[#121224] focus:border-[#1D28F2] focus:outline-none cursor-pointer"
              >
                {platformChoices.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
              <ChevronDown
                className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-[#6B645C]"
                aria-hidden="true"
              />
            </div>

            <div className="relative flex-1 min-w-[180px]" ref={comboboxRef}>
              <input
                ref={inputRef}
                type="text"
                role="combobox"
                aria-expanded={isDropdownOpen}
                aria-autocomplete="list"
                aria-controls="scope-target-candidate-listbox"
                value={quickInput}
                disabled={disabled}
                onFocus={() => {
                  if (
                    candidates.length > 0 ||
                    showManualSocialOption ||
                    isSearching
                  ) {
                    setIsDropdownOpen(true);
                  }
                }}
                onChange={(e) => {
                  skipNextSearchRef.current = false;
                  setQuickError(null);
                  setQuickInput(e.target.value);
                }}
                onKeyDown={handleInputKeyDown}
                placeholder={
                  isPlayStore
                    ? 'Ketik nama aplikasi atau com.gojek.app...'
                    : 'Ketik @username atau tempel link profil...'
                }
                className="w-full h-9 rounded-lg border border-[#D5CCB8] bg-[#FCFBF7] pl-3 pr-8 text-xs text-[#121224] placeholder:text-[#6B645C] focus:border-[#1D28F2] focus:outline-none"
              />
              {isSearching && (
                <Loader2
                  aria-hidden="true"
                  className="w-3.5 h-3.5 animate-spin text-[#1D28F2] absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                />
              )}

              {isDropdownOpen &&
                (isSearching ||
                  candidates.length > 0 ||
                  showManualSocialOption ||
                  hasSearched) && (
                  <div
                    id="scope-target-candidate-listbox"
                    role="listbox"
                    className="absolute left-0 top-full z-30 w-full mt-1.5 rounded-xl border border-[#D5CBB8] bg-[#FCFBF7] shadow-lg overflow-hidden"
                  >
                    {isSearching &&
                      candidates.length === 0 &&
                      !showManualSocialOption && (
                        <div className="px-3.5 py-3 flex items-center gap-2 text-xs text-[#6B645C]">
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-[#1D28F2]" />
                          <span>
                            {isPlayStore
                              ? 'Mencari aplikasi di Play Store...'
                              : `Mencari profil ${activeQuickPlatform}...`}
                          </span>
                        </div>
                      )}

                    {isSocial && candidates.length > 0 && (
                      <div className="px-3.5 py-2 bg-[#EFE9DA]/85 border-b border-[#DFD7C5] flex items-center justify-between gap-2">
                        <span className="text-[11px] font-medium text-[#5B5A6E]">
                          {visibleCandidates.length} hasil
                        </span>
                        <button
                          type="button"
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => {
                            setVerifiedOnly((v) => !v);
                            setHighlightedIndex(-1);
                          }}
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[11px] font-semibold transition-colors cursor-pointer ${
                            verifiedOnly
                              ? 'bg-[#1D28F2] text-white border-[#1D28F2]'
                              : 'bg-[#FCFBF7] text-[#4A463F] border-[#D5CBB8] hover:border-[#1D28F2] hover:text-[#1D28F2]'
                          }`}
                        >
                          <BadgeCheck className="w-3 h-3" aria-hidden="true" />
                          <span>Hanya Terverifikasi</span>
                        </button>
                      </div>
                    )}

                    {multiPlatformBatchGroup && (
                      <button
                        type="button"
                        disabled={disabled}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() =>
                          handleAddTargetItemsBatch(multiPlatformBatchGroup)
                        }
                        className="w-full px-3.5 py-2 bg-[#EEF0FF] hover:bg-[#E1E5FF] border-b border-[#CFD6FF] flex items-center justify-between gap-2 text-left text-xs font-semibold text-[#1D28F2] transition-colors cursor-pointer disabled:opacity-60"
                      >
                        <span className="inline-flex items-center gap-1.5 min-w-0 truncate">
                          <Plus className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          <span className="truncate">
                            Tambah di Semua Medsos ({multiPlatformBatchGroup.length} platform)
                          </span>
                        </span>
                        <span className="inline-flex items-center gap-1 shrink-0">
                          {multiPlatformBatchGroup.map((item) => (
                            <SourceIcon
                              key={item.platform}
                              source={item.platform}
                              className="w-3.5 h-3.5"
                            />
                          ))}
                        </span>
                      </button>
                    )}

                    {isSocial &&
                      candidates.length > 0 &&
                      visibleCandidates.length === 0 && (
                        <div className="px-3.5 py-3 flex flex-wrap items-center justify-between gap-2 text-xs text-[#6B645C]">
                          <span>
                            Tidak ada akun terverifikasi ditemukan untuk kueri ini.
                          </span>
                          <button
                            type="button"
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => setVerifiedOnly(false)}
                            className="text-[11px] font-semibold text-[#1D28F2] hover:underline cursor-pointer"
                          >
                            Matikan filter
                          </button>
                        </div>
                      )}

                    {visibleCandidates.length > 0 && (
                      <div className="max-h-64 overflow-y-auto divide-y divide-[#EFE9DA]">
                        {visibleCandidates.map((cand, idx) => {
                          const highlighted = highlightedIndex === idx;
                          const candPlatform: SourcePlatform =
                            cand.platform ||
                            (isAllSocial
                              ? 'TikTok'
                              : (activeQuickPlatform as SourcePlatform));
                          const trimmedDisplay = cand.displayName?.trim() || '';
                          const hasDistinctDisplay =
                            Boolean(trimmedDisplay) &&
                            trimmedDisplay.toLowerCase() !==
                              cand.identifier.trim().toLowerCase();
                          const primaryName = hasDistinctDisplay
                            ? trimmedDisplay
                            : cand.identifier;

                          return (
                            <button
                              key={`${candPlatform}:${cand.identifier}-${idx}`}
                              type="button"
                              role="option"
                              aria-selected={highlighted}
                              disabled={disabled}
                              onMouseEnter={() => setHighlightedIndex(idx)}
                              onClick={() =>
                                handleAddTargetItem({
                                  platform: candPlatform,
                                  identifier: cand.identifier,
                                  displayName: hasDistinctDisplay
                                    ? trimmedDisplay
                                    : undefined,
                                  avatarUrl: cand.avatarUrl,
                                })
                              }
                              className={`w-full px-3.5 py-2.5 flex items-center gap-3 text-left transition-colors cursor-pointer disabled:opacity-60 ${
                                highlighted
                                  ? 'bg-[#EEF0FF]/80'
                                  : 'hover:bg-[#F4EFE2]/70'
                              }`}
                            >
                              <CandidateAvatar
                                avatarUrl={cand.avatarUrl}
                                label={primaryName}
                                isSocial={isSocial}
                                platformBadge={isAllSocial ? candPlatform : undefined}
                              />
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-1.5 min-w-0">
                                  <span className="font-semibold text-xs text-[#121224] truncate">
                                    {primaryName}
                                  </span>
                                  {cand.verified && (
                                    <BadgeCheck
                                      aria-hidden="true"
                                      className="w-3.5 h-3.5 text-[#1D28F2] shrink-0"
                                    />
                                  )}
                                  {isAllSocial && (
                                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#EFE9DA] border border-[#DFD7C5] text-[10px] font-medium text-[#4A463F] shrink-0">
                                      <SourceIcon
                                        source={candPlatform}
                                        className="w-2.5 h-2.5"
                                      />
                                      <span>{candPlatform}</span>
                                    </span>
                                  )}
                                </div>
                                <p className="text-[11px] text-[#6B645C] truncate">
                                  <span className="font-mono">
                                    {cand.identifier}
                                  </span>
                                  {cand.subtitle
                                    ? ` · ${cand.subtitle}`
                                    : ` · ${candPlatform}`}
                                </p>
                              </div>
                              <span className="text-xs font-semibold text-[#1D28F2] shrink-0">
                                + Tambah
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {!isSearching &&
                      hasSearched &&
                      candidates.length === 0 &&
                      isPlayStore && (
                        <div className="px-3.5 py-2.5 text-xs text-[#6B645C]">
                          Aplikasi tidak ditemukan di hasil pencarian. Ketik Package ID lengkap (contoh: com.gojek.app).
                        </div>
                      )}

                    {showManualSocialOption && (
                      <button
                        type="button"
                        role="option"
                        aria-selected={
                          highlightedIndex === visibleCandidates.length
                        }
                        disabled={disabled}
                        onMouseEnter={() =>
                          setHighlightedIndex(visibleCandidates.length)
                        }
                        onClick={() => {
                          if (isAllSocial) {
                            handleAddTargetItemsBatch(
                              SOCIAL_ONLY_PLATFORMS.map((sp) => ({
                                platform: sp,
                                identifier: directSocialPreview,
                              }))
                            );
                          } else {
                            handleAddTargetItem({
                              platform: activeQuickPlatform as SourcePlatform,
                              identifier: directSocialPreview,
                            });
                          }
                        }}
                        className={`w-full px-3.5 py-2.5 flex items-center justify-between gap-2.5 text-left text-xs transition-colors cursor-pointer disabled:opacity-60 ${
                          visibleCandidates.length > 0 || verifiedOnly
                            ? 'border-t border-[#DFD7C5]'
                            : ''
                        } ${
                          highlightedIndex === visibleCandidates.length
                            ? 'bg-[#EEF0FF]/80'
                            : 'bg-[#EFE9DA]/45 hover:bg-[#EFE9DA]/80'
                        }`}
                      >
                        <span className="inline-flex items-center gap-2 min-w-0 text-[#1D28F2] font-semibold">
                          <Plus className="w-3.5 h-3.5 shrink-0" />
                          <span className="truncate">
                            Tambahkan{' '}
                            <span className="font-mono">
                              &quot;{directSocialPreview}&quot;
                            </span>
                            {isAllSocial ? ' ke semua medsos' : ''}
                          </span>
                        </span>
                      </button>
                    )}
                  </div>
                )}
            </div>

            <button
              type="button"
              disabled={disabled || !quickInput.trim()}
              onClick={handleAddInlineTarget}
              className="h-9 px-3 rounded-lg border border-[#D5CCB8] bg-[#FCFBF7] hover:border-[#1D28F2] hover:text-[#1D28F2] text-xs font-semibold text-[#121224] inline-flex items-center gap-1 transition-colors cursor-pointer disabled:opacity-50 shrink-0"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Tambah Target</span>
            </button>
          </div>

          {quickError && (
            <p className="text-[11px] font-medium text-rose-700">{quickError}</p>
          )}

          {value.targetAccounts.length > 0 && (
            <div className="flex flex-wrap gap-1.5 pt-1 border-t border-[#EFE9DA]">
              {value.targetAccounts.map((t) => {
                const trimmedDisplay = t.displayName?.trim() || '';
                const hasDistinctDisplay =
                  Boolean(trimmedDisplay) &&
                  trimmedDisplay.toLowerCase() !== t.identifier.toLowerCase();
                return (
                  <span
                    key={`${t.platform}:${t.identifier}`}
                    title={`${hasDistinctDisplay ? `${trimmedDisplay} (${t.identifier})` : t.identifier} · ${t.platform}`}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#EEF0FF] border border-[#CFD6FF] text-[11.5px] font-medium text-[#121224]"
                  >
                    <span
                      title={t.platform}
                      className="inline-flex items-center shrink-0"
                    >
                      <SourceIcon
                        source={t.platform}
                        className="w-3.5 h-3.5 shrink-0"
                      />
                    </span>
                    {t.avatarUrl && (
                      <TargetChipAvatar
                        avatarUrl={t.avatarUrl}
                        label={hasDistinctDisplay ? trimmedDisplay : t.identifier}
                      />
                    )}
                    <span className="truncate max-w-[220px]">
                      {hasDistinctDisplay ? trimmedDisplay : t.identifier} · {t.platform}
                    </span>
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={() => handleRemoveTarget(t)}
                      aria-label={`Hapus target ${t.identifier} pada ${t.platform}`}
                      className="text-[#5B5A6E] hover:text-rose-600 cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

interface KeywordAdvancedFiltersProps {
  value: KeywordScopeDraft;
  onChange: (next: KeywordScopeDraft) => void;
  selectedSources?: SourcePlatform[];
  disabled?: boolean;
}

export function KeywordAdvancedFilters({
  value,
  onChange,
  selectedSources = [],
  disabled = false,
}: KeywordAdvancedFiltersProps) {
  const [excludeInput, setExcludeInput] = useState('');
  const [urlInput, setUrlInput] = useState('');

  const showPlayStoreRating =
    value.scopeType !== 'account_mentions' &&
    (selectedSources.length === 0 || selectedSources.includes('Play Store'));

  const activeFilterCount =
    (value.maxRating != null ? 1 : 0) +
    (value.dateRangeDays != null ? 1 : 0) +
    (value.excludeKeywords.length > 0 ? 1 : 0) +
    (value.postUrls.length > 0 ? 1 : 0);

  const handleAddExclude = () => {
    const words = parseCommaWords(excludeInput);
    if (words.length === 0) return;
    const seen = new Set(value.excludeKeywords.map((w) => w.toLowerCase()));
    const next = [...value.excludeKeywords];
    for (const w of words) {
      if (!seen.has(w.toLowerCase())) {
        seen.add(w.toLowerCase());
        next.push(w);
      }
    }
    onChange({ ...value, excludeKeywords: next });
    setExcludeInput('');
  };

  const handleAddUrls = () => {
    const urls = parseUrlLines(urlInput);
    if (urls.length === 0) return;
    const seen = new Set(value.postUrls.map((u) => u.toLowerCase()));
    const next = [...value.postUrls];
    for (const u of urls) {
      if (!seen.has(u.toLowerCase())) {
        seen.add(u.toLowerCase());
        next.push(u);
      }
    }
    onChange({ ...value, postUrls: next });
    setUrlInput('');
  };

  return (
    <details className="group rounded-xl border border-[#DFD7C5] bg-[#FCFBF7] px-3.5 py-2.5">
      <summary className="flex items-center justify-between gap-2 text-xs font-semibold text-[#121224] cursor-pointer list-none select-none">
        <span className="inline-flex items-center gap-2">
          <SlidersHorizontal
            className="w-3.5 h-3.5 text-[#5B5A6E]"
            aria-hidden="true"
          />
          <span>Filter Lanjutan (Opsional)</span>
          {activeFilterCount > 0 && (
            <span className="px-1.5 py-0.5 rounded-full bg-[#EEF0FF] text-[#1D28F2] border border-[#CFD6FF] font-mono text-[10px] font-semibold">
              {activeFilterCount} aktif
            </span>
          )}
        </span>
        <ChevronDown
          className="w-4 h-4 text-[#6B645C] transition-transform group-open:rotate-180"
          aria-hidden="true"
        />
      </summary>

      <div className="pt-3 mt-2.5 border-t border-[#EFE9DA] space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {/* Play Store rating filter */}
          {showPlayStoreRating && (
            <div className="space-y-1.5">
              <span className="block text-[11px] font-semibold text-[#121224]">
                Rating Ulasan Play Store
              </span>
              <div className="inline-flex w-full rounded-xl border border-[#DFD7C5] bg-[#F4EFE2] p-0.5">
                {[
                  { label: 'Semua Rating', val: null },
                  { label: 'Kritis (★1–3)', val: 3 },
                ].map((opt) => {
                  const active = value.maxRating === opt.val;
                  return (
                    <button
                      key={opt.label}
                      type="button"
                      disabled={disabled}
                      onClick={() => onChange({ ...value, maxRating: opt.val })}
                      className={`flex-1 px-2.5 py-1.5 rounded-[9px] text-[11px] font-semibold transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#1D28F2] text-white shadow-xs'
                          : 'text-[#5B5A6E] hover:text-[#121224]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Date range */}
          <div className="space-y-1.5">
            <span className="block text-[11px] font-semibold text-[#121224]">
              Rentang Waktu
            </span>
            <div className="inline-flex w-full rounded-xl border border-[#DFD7C5] bg-[#F4EFE2] p-0.5">
              {(
                [
                  { label: 'Semua', val: null },
                  { label: '7 Hr', val: 7 },
                  { label: '30 Hr', val: 30 },
                  { label: '90 Hr', val: 90 },
                ] as const
              ).map((opt) => {
                const active = value.dateRangeDays === opt.val;
                return (
                  <button
                    key={opt.label}
                    type="button"
                    disabled={disabled}
                    onClick={() => onChange({ ...value, dateRangeDays: opt.val })}
                    className={`flex-1 px-2 py-1.5 rounded-[9px] text-[11px] font-semibold transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#1D28F2] text-white shadow-xs'
                        : 'text-[#5B5A6E] hover:text-[#121224]'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Exclude keywords */}
        <div className="space-y-1.5">
          <label className="block text-[11px] font-semibold text-[#121224]">
            Kecualikan Kata (Anti-Spam / Promosi)
          </label>
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={excludeInput}
              disabled={disabled}
              onChange={(e) => setExcludeInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && excludeInput.trim()) {
                  e.preventDefault();
                  handleAddExclude();
                }
              }}
              placeholder="Misal: promo, giveaway, gacor (pisahkan koma)"
              className="flex-1 min-w-0 h-8.5 rounded-lg border border-[#D5CCB8] bg-[#FCFBF7] px-3 text-xs text-[#121224] placeholder:text-[#6B645C] focus:border-[#1D28F2] focus:outline-none"
            />
            <button
              type="button"
              disabled={disabled || !excludeInput.trim()}
              onClick={handleAddExclude}
              className="h-8.5 px-2.5 rounded-lg border border-[#D5CCB8] bg-[#FCFBF7] hover:border-[#1D28F2] text-[11px] font-semibold text-[#121224] cursor-pointer disabled:opacity-50"
            >
              Tambah
            </button>
          </div>
          {value.excludeKeywords.length > 0 && (
            <div className="flex flex-wrap gap-1.5 pt-1">
              {value.excludeKeywords.map((word) => (
                <span
                  key={word}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#EFE9DA] border border-[#D5CCB8] text-[11px] text-[#121224]"
                >
                  <span>-{word}</span>
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() =>
                      onChange({
                        ...value,
                        excludeKeywords: value.excludeKeywords.filter(
                          (w) => w !== word
                        ),
                      })
                    }
                    className="text-[#6B645C] hover:text-rose-600 cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              ))}
            </div>
          )}
        </div>

        {/* Specific Post / Video / App URLs */}
        <div className="space-y-1.5">
          <label className="flex items-center gap-1.5 text-[11px] font-semibold text-[#121224]">
            <Link2 className="w-3.5 h-3.5 text-[#5B5A6E]" aria-hidden="true" />
            <span>Link Postingan atau Aplikasi Spesifik</span>
          </label>
          <div className="flex items-center gap-2">
            <input
              type="url"
              value={urlInput}
              disabled={disabled}
              onChange={(e) => setUrlInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && urlInput.trim()) {
                  e.preventDefault();
                  handleAddUrls();
                }
              }}
              placeholder="https://www.tiktok.com/@akun/video/... atau URL postingan"
              className="flex-1 min-w-0 h-8.5 rounded-lg border border-[#D5CCB8] bg-[#FCFBF7] px-3 text-xs text-[#121224] placeholder:text-[#6B645C] focus:border-[#1D28F2] focus:outline-none"
            />
            <button
              type="button"
              disabled={disabled || !/^https?:\/\//i.test(urlInput.trim())}
              onClick={handleAddUrls}
              className="h-8.5 px-2.5 rounded-lg border border-[#D5CCB8] bg-[#FCFBF7] hover:border-[#1D28F2] text-[11px] font-semibold text-[#121224] cursor-pointer disabled:opacity-50"
            >
              Tambah
            </button>
          </div>
          {value.postUrls.length > 0 && (
            <div className="flex flex-wrap gap-1.5 pt-1">
              {value.postUrls.map((u) => (
                <span
                  key={u}
                  title={u}
                  className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#F4EFE2] border border-[#DFD7C5] text-[11px] text-[#121224] max-w-full"
                >
                  <span className="truncate max-w-[260px]">{u}</span>
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() =>
                      onChange({
                        ...value,
                        postUrls: value.postUrls.filter((x) => x !== u),
                      })
                    }
                    className="text-[#6B645C] hover:text-rose-600 cursor-pointer shrink-0"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              ))}
            </div>
          )}
        </div>
      </div>
    </details>
  );
}

/**
 * Resolves effective scopeType & merged inline URLs/excludes when submitting from modals.
 */
export function resolveScopeSubmission(
  scope: KeywordScopeDraft,
  hasKeywords: boolean
): {
  scopeType: KeywordScopeType;
  targetAccounts: KeywordScopeTargetAccount[];
  postUrls: string[];
  maxRating: number | null;
  dateRangeDays: 7 | 30 | 90 | null;
  excludeKeywords: string[];
} {
  let effectiveScope: KeywordScopeType = scope.scopeType;
  if (
    effectiveScope === 'global' &&
    scope.postUrls.length > 0 &&
    !hasKeywords &&
    scope.targetAccounts.length === 0
  ) {
    effectiveScope = 'post_urls';
  } else if (
    effectiveScope === 'account_content' &&
    scope.targetAccounts.length === 0 &&
    scope.postUrls.length > 0
  ) {
    effectiveScope = 'post_urls';
  }

  return {
    scopeType: effectiveScope,
    targetAccounts:
      effectiveScope === 'account_content' ||
      effectiveScope === 'account_mentions'
        ? scope.targetAccounts
        : [],
    postUrls: scope.postUrls,
    maxRating: scope.maxRating,
    dateRangeDays: scope.dateRangeDays,
    excludeKeywords: scope.excludeKeywords,
  };
}
