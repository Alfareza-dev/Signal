'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  AtSign,
  BadgeCheck,
  ChevronDown,
  Loader2,
  Plus,
  Radio,
  Search,
  Trash2,
} from 'lucide-react';
import { API_BASE_URL, apiFetch, DATA_MODE } from '@/lib/apiClient';
import {
  Finding,
  MonitoredAccount,
  MonitoredAccountSearchCandidate,
  SourcePlatform,
} from '@/types/problemhub';
import { SourceIcon } from './SourceBadge';

interface MonitoredAccountsViewProps {
  accounts: MonitoredAccount[];
  activeProjectName?: string;
  activeFindings?: Finding[];
  onInspectAccountFindings?: (filterText: string, mentionOnly?: boolean) => void;
  onUpdateAccounts: (accounts: MonitoredAccount[]) => void;
  onAddAccountApi?: (payload: {
    handle: string;
    platform: SourcePlatform;
    category: string;
    displayName?: string;
    avatarUrl?: string;
    verified?: boolean;
  }) => Promise<void>;
  onToggleAccountApi?: (id: string, active: boolean) => Promise<void>;
  onDeleteAccountApi?: (id: string) => Promise<void>;
}

type MentionSearchPlatform = 'Semua Medsos' | SourcePlatform;

const SOCIAL_PLATFORMS: SourcePlatform[] = [
  'TikTok',
  'X / Twitter',
  'Instagram',
  'Threads',
  'Facebook',
];

const PLATFORMS: MentionSearchPlatform[] = [
  'Semua Medsos',
  'Play Store',
  'TikTok',
  'X / Twitter',
  'Instagram',
  'Threads',
  'Facebook',
];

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
      if (id && /^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z0-9_]+)+$/.test(id)) {
        return id;
      }
    } catch {
      const m = trimmed.match(
        /[?&]id=([a-zA-Z][a-zA-Z0-9_]*(?:\.[a-zA-Z0-9_]+)+)/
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
      // fall through
    }
  }

  const stripped = trimmed
    .replace(/^@+/, '')
    .replace(/\s+/g, '')
    .replace(/[^a-zA-Z0-9._-]/g, '');
  return stripped ? `@${stripped}` : '';
}

function ProfileAvatar({
  avatarUrl,
  label,
  platform,
  isSocial,
  size = 'md',
  showPlatformCornerBadge = false,
}: {
  avatarUrl?: string;
  label: string;
  platform: SourcePlatform;
  isSocial: boolean;
  size?: 'sm' | 'md';
  showPlatformCornerBadge?: boolean;
}) {
  const [failed, setFailed] = useState(false);

  const resolvedSrc = useMemo(() => {
    if (!avatarUrl) return undefined;
    if (avatarUrl.startsWith('/api/v1/config/avatar-proxy')) {
      return `${API_BASE_URL}${avatarUrl.slice('/api/v1'.length)}`;
    }
    if (avatarUrl.startsWith('/config/avatar-proxy')) {
      return `${API_BASE_URL}${avatarUrl}`;
    }
    return avatarUrl;
  }, [avatarUrl]);

  useEffect(() => {
    setFailed(false);
  }, [resolvedSrc]);

  const shapeCls = isSocial ? 'rounded-full' : 'rounded-lg';
  const dimCls = size === 'sm' ? 'w-8 h-8' : 'w-9 h-9';
  const pxSize = size === 'sm' ? 32 : 36;

  return (
    <div className={`relative ${dimCls} shrink-0`}>
      {resolvedSrc && !failed ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={resolvedSrc}
          alt={label}
          width={pxSize}
          height={pxSize}
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className={`${dimCls} object-cover border border-[#DFD7C5] bg-[#F4EFE2] ${shapeCls}`}
        />
      ) : (
        <div
          className={`${dimCls} border flex items-center justify-center ${
            size === 'sm' ? 'text-[11px]' : 'text-xs'
          } font-bold ${shapeCls} ${getAvatarTone(label)}`}
        >
          {getInitials(label)}
        </div>
      )}

      {showPlatformCornerBadge && (
        <span className="absolute -bottom-1 -right-1 w-[18px] h-[18px] rounded-full bg-[#FCFBF7] border border-[#DFD7C5] shadow-xs flex items-center justify-center">
          <SourceIcon source={platform} className="w-2.5 h-2.5" />
        </span>
      )}
    </div>
  );
}

export function MonitoredAccountsView({
  accounts,
  activeProjectName,
  activeFindings = [],
  onInspectAccountFindings,
  onUpdateAccounts,
  onAddAccountApi,
  onToggleAccountApi,
  onDeleteAccountApi,
}: MonitoredAccountsViewProps) {
  const [handle, setHandle] = useState('');
  const [platform, setPlatform] =
    useState<MentionSearchPlatform>('Semua Medsos');
  const [selectedCandidate, setSelectedCandidate] = useState<{
    platform?: SourcePlatform;
    identifier: string;
    displayName?: string;
    avatarUrl?: string;
    verified?: boolean;
  } | null>(null);
  const [platformFilter, setPlatformFilter] = useState<string>('All');
  const [searchFilter, setSearchFilter] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [busyAccountId, setBusyAccountId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // Live autocomplete state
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
  const activeFindingsRef = useRef(activeFindings);
  activeFindingsRef.current = activeFindings;

  const isAllSocial = platform === 'Semua Medsos';
  const isPlayStore = platform === 'Play Store';
  const isSocial = !isPlayStore && platform !== 'Jurnal (OpenAlex)';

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
        verified?: boolean;
      }>
    >();
    for (const cand of visibleCandidates) {
      const plat = cand.platform;
      if (!plat || !SOCIAL_PLATFORMS.includes(plat)) continue;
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
          verified: cand.verified,
        });
      }
      grouped.set(key, arr);
    }

    let best: Array<{
      platform: SourcePlatform;
      identifier: string;
      displayName?: string;
      avatarUrl?: string;
      verified?: boolean;
    }> | null = null;
    for (const arr of grouped.values()) {
      if (arr.length >= 2 && (!best || arr.length > best.length)) {
        best = arr;
      }
    }
    if (!best) return null;
    const missing = best.filter(
      (item) =>
        !accounts.some(
          (acc) =>
            acc.platform === item.platform &&
            acc.handle.trim().toLowerCase() === item.identifier.toLowerCase()
        )
    );
    return missing.length >= 2 ? missing : null;
  }, [accounts, isAllSocial, visibleCandidates]);

  const directSocialPreview = useMemo(() => {
    if (!isSocial) return '';
    return normalizeSocialHandleClient(handle);
  }, [handle, isSocial]);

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

  // Close dropdown on click outside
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

  // Debounced live autocomplete search (350ms)
  useEffect(() => {
    if (skipNextSearchRef.current) {
      skipNextSearchRef.current = false;
      return;
    }

    const trimmed = handle.trim();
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
          const platformKey = PLATFORM_SEARCH_KEY[platform] || platform;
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
          const qLower = trimmed.replace(/^@+/, '').toLowerCase();
          const localMap = new Map<string, MonitoredAccountSearchCandidate>();
          for (const f of activeFindingsRef.current) {
            if (!isAllSocial && f.source !== platform) continue;
            if (isAllSocial && !SOCIAL_PLATFORMS.includes(f.source)) continue;
            if (isPlayStore) {
              const id = extractPlayStoreIdClient(f.referenceUrl);
              if (
                id &&
                (id.toLowerCase().includes(qLower) ||
                  f.keywordLabel.toLowerCase().includes(qLower))
              ) {
                localMap.set(id.toLowerCase(), {
                  identifier: id,
                  displayName: id,
                  subtitle: 'Google Play Store',
                  verified: false,
                  resolved: false,
                });
              }
            } else {
              const candidateHandle = normalizeSocialHandleClient(
                f.mentionedAccount || f.author
              );
              if (
                candidateHandle &&
                candidateHandle.toLowerCase().includes(qLower)
              ) {
                localMap.set(candidateHandle.toLowerCase(), {
                  identifier: candidateHandle,
                  displayName: f.author || candidateHandle,
                  subtitle: 'Ditemukan di hasil riset',
                  verified: Boolean(f.isVerified),
                  resolved: false,
                });
              }
            }
          }
          if (!controller.signal.aborted) {
            setCandidates(Array.from(localMap.values()).slice(0, 6));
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
  }, [handle, isPlayStore, isSocial, platform]);

  useEffect(() => {
    return () => {
      searchAbortRef.current?.abort();
    };
  }, []);

  const activeCount = useMemo(
    () => accounts.filter((acc) => acc.active).length,
    [accounts]
  );

  const filteredAccounts = useMemo(() => {
    const q = searchFilter.trim().toLowerCase();
    return accounts.filter((acc) => {
      if (platformFilter !== 'All' && acc.platform !== platformFilter) {
        return false;
      }
      if (!q) return true;
      return (
        acc.handle.toLowerCase().includes(q) ||
        (acc.displayName || '').toLowerCase().includes(q) ||
        acc.platform.toLowerCase().includes(q)
      );
    });
  }, [accounts, platformFilter, searchFilter]);

  const countMatchesForAccount = (acc: MonitoredAccount): number => {
    const clean = acc.handle.trim().toLowerCase();
    if (!clean || activeFindings.length === 0) return 0;
    if (acc.platform === 'Play Store') {
      return activeFindings.filter(
        (f) =>
          f.source === 'Play Store' &&
          (f.referenceUrl.toLowerCase().includes(clean) ||
            f.keywordLabel.toLowerCase().includes(clean) ||
            f.quote.toLowerCase().includes(clean))
      ).length;
    }
    return activeFindings.filter(
      (f) =>
        f.quote.toLowerCase().includes(clean) ||
        f.author.toLowerCase().includes(clean) ||
        (f.mentionedAccount && f.mentionedAccount.toLowerCase() === clean)
    ).length;
  };

  const submitAccount = async (input: {
    handle: string;
    platform: SourcePlatform;
    displayName?: string;
    avatarUrl?: string;
    verified?: boolean;
  }) => {
    const raw = input.handle.trim();
    if (!raw || isSubmitting) return;

    const targetIsPlayStore = input.platform === 'Play Store';
    const targetIsSocial =
      !targetIsPlayStore && input.platform !== 'Jurnal (OpenAlex)';

    let normalizedHandle = raw.replace(/^@+/, '');
    if (targetIsPlayStore) {
      normalizedHandle = extractPlayStoreIdClient(raw) || normalizedHandle;
      if (!isValidPlayStorePackageId(normalizedHandle)) {
        setActionError(
          'Pilih aplikasi dari daftar hasil pencarian atau masukkan Package ID lengkap (contoh: com.gojek.app).'
        );
        inputRef.current?.focus();
        return;
      }
    } else if (targetIsSocial) {
      normalizedHandle =
        normalizeSocialHandleClient(raw) || `@${raw.replace(/^@+/, '')}`;
    }

    const isDuplicate = accounts.some(
      (acc) =>
        acc.platform === input.platform &&
        acc.handle.trim().toLowerCase() === normalizedHandle.toLowerCase()
    );
    if (isDuplicate) {
      setActionError(
        `"${normalizedHandle}" pada ${input.platform} sudah terdaftar di Daftar Mention.`
      );
      setIsDropdownOpen(false);
      setHighlightedIndex(-1);
      inputRef.current?.focus();
      return;
    }

    const matchedCandidate =
      input.displayName || input.avatarUrl || input.verified !== undefined
        ? {
            displayName: input.displayName,
            avatarUrl: input.avatarUrl,
            verified: input.verified,
          }
        : selectedCandidate &&
          selectedCandidate.identifier.toLowerCase() ===
            normalizedHandle.toLowerCase()
        ? selectedCandidate
        : candidates.find(
            (c) => c.identifier.toLowerCase() === normalizedHandle.toLowerCase()
          );

    const payload = {
      handle: normalizedHandle,
      platform: input.platform,
      category: 'own',
      displayName: matchedCandidate?.displayName,
      avatarUrl: matchedCandidate?.avatarUrl,
      verified: matchedCandidate?.verified,
    };

    searchAbortRef.current?.abort();
    setIsDropdownOpen(false);
    setIsSearching(false);
    setHighlightedIndex(-1);

    if (onAddAccountApi) {
      setIsSubmitting(true);
      setActionError(null);
      try {
        await onAddAccountApi(payload);
        skipNextSearchRef.current = true;
        setHandle('');
        setSelectedCandidate(null);
        setCandidates([]);
        setHasSearched(false);
      } catch (err) {
        setActionError(
          err instanceof Error
            ? err.message
            : 'Gagal menambahkan akun atau aplikasi deteksi mention.'
        );
      } finally {
        setIsSubmitting(false);
      }
      return;
    }

    const newAcc: MonitoredAccount = {
      id: `acc-${Date.now()}`,
      handle: normalizedHandle,
      platform: input.platform,
      category: 'own',
      displayName: payload.displayName,
      avatarUrl: payload.avatarUrl,
      verified: Boolean(payload.verified),
      active: true,
      lastChecked: new Date().toISOString().slice(0, 10),
    };
    onUpdateAccounts([newAcc, ...accounts]);
    skipNextSearchRef.current = true;
    setHandle('');
    setSelectedCandidate(null);
    setCandidates([]);
    setHasSearched(false);
  };

  const submitAccountsBatch = async (
    items: Array<{
      platform: SourcePlatform;
      identifier: string;
      displayName?: string;
      avatarUrl?: string;
      verified?: boolean;
    }>
  ) => {
    if (isSubmitting || items.length === 0) return;
    searchAbortRef.current?.abort();
    setIsDropdownOpen(false);
    setIsSearching(false);
    setHighlightedIndex(-1);
    setIsSubmitting(true);
    setActionError(null);

    try {
      const localAdded: MonitoredAccount[] = [];
      for (const item of items) {
        const normalizedHandle =
          normalizeSocialHandleClient(item.identifier) ||
          `@${item.identifier.replace(/^@+/, '')}`;
        const dup =
          accounts.some(
            (acc) =>
              acc.platform === item.platform &&
              acc.handle.trim().toLowerCase() === normalizedHandle.toLowerCase()
          ) ||
          localAdded.some(
            (acc) =>
              acc.platform === item.platform &&
              acc.handle.trim().toLowerCase() === normalizedHandle.toLowerCase()
          );
        if (dup) continue;
        const payload = {
          handle: normalizedHandle,
          platform: item.platform,
          category: 'own',
          displayName: item.displayName,
          avatarUrl: item.avatarUrl,
          verified: item.verified,
        };
        if (onAddAccountApi) {
          await onAddAccountApi(payload);
        } else {
          localAdded.push({
            id: `acc-${Date.now()}-${item.platform}`,
            handle: normalizedHandle,
            platform: item.platform,
            category: 'own',
            displayName: payload.displayName,
            avatarUrl: payload.avatarUrl,
            verified: Boolean(payload.verified),
            active: true,
            lastChecked: new Date().toISOString().slice(0, 10),
          });
        }
      }
      if (!onAddAccountApi && localAdded.length > 0) {
        onUpdateAccounts([...localAdded, ...accounts]);
      }
      skipNextSearchRef.current = true;
      setHandle('');
      setSelectedCandidate(null);
      setCandidates([]);
      setHasSearched(false);
    } catch (err) {
      setActionError(
        err instanceof Error
          ? err.message
          : 'Gagal menambahkan akun deteksi mention.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleQuickAddCandidate = (candidate: {
    platform?: SourcePlatform;
    identifier: string;
    displayName?: string;
    avatarUrl?: string;
    verified?: boolean;
  }) => {
    const resolvedPlatform: SourcePlatform =
      candidate.platform || (isAllSocial ? 'TikTok' : (platform as SourcePlatform));
    void submitAccount({
      handle: candidate.identifier,
      platform: resolvedPlatform,
      displayName: candidate.displayName,
      avatarUrl: candidate.avatarUrl,
      verified: candidate.verified,
    });
  };

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = handle.trim();
    if (!raw) return;
    if (isAllSocial) {
      if (isValidPlayStorePackageId(raw) || /play\.google\.com/i.test(raw)) {
        await submitAccount({ handle: raw, platform: 'Play Store' });
        return;
      }
      const lower = raw.toLowerCase();
      if (lower.includes('tiktok.com')) {
        await submitAccount({ handle: raw, platform: 'TikTok' });
        return;
      }
      if (lower.includes('instagram.com')) {
        await submitAccount({ handle: raw, platform: 'Instagram' });
        return;
      }
      if (lower.includes('threads.net') || lower.includes('threads.com')) {
        await submitAccount({ handle: raw, platform: 'Threads' });
        return;
      }
      if (
        lower.includes('facebook.com') ||
        lower.includes('fb.com') ||
        lower.includes('fb.watch')
      ) {
        await submitAccount({ handle: raw, platform: 'Facebook' });
        return;
      }
      if (lower.includes('x.com') || lower.includes('twitter.com')) {
        await submitAccount({ handle: raw, platform: 'X / Twitter' });
        return;
      }
      if (multiPlatformBatchGroup && multiPlatformBatchGroup.length >= 2) {
        await submitAccountsBatch(multiPlatformBatchGroup);
        return;
      }
      const normalized = normalizeSocialHandleClient(raw);
      if (normalized) {
        await submitAccountsBatch(
          SOCIAL_PLATFORMS.map((sp) => ({
            platform: sp,
            identifier: normalized,
          }))
        );
      }
      return;
    }
    await submitAccount({ handle, platform: platform as SourcePlatform });
  };

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      if (isDropdownOpen) {
        e.preventDefault();
        setIsDropdownOpen(false);
        setHighlightedIndex(-1);
      }
      return;
    }

    if (!isDropdownOpen || totalDropdownOptions === 0) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightedIndex((prev) =>
        prev < totalDropdownOptions - 1 ? prev + 1 : 0
      );
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightedIndex((prev) =>
        prev > 0 ? prev - 1 : totalDropdownOptions - 1
      );
    } else if (e.key === 'Enter' && highlightedIndex >= 0) {
      e.preventDefault();
      if (highlightedIndex < visibleCandidates.length) {
        const cand = visibleCandidates[highlightedIndex];
        handleQuickAddCandidate({
          platform: cand.platform,
          identifier: cand.identifier,
          displayName: cand.displayName,
          avatarUrl: cand.avatarUrl,
          verified: cand.verified,
        });
      } else if (showManualSocialOption && directSocialPreview) {
        if (isAllSocial) {
          void submitAccountsBatch(
            SOCIAL_PLATFORMS.map((sp) => ({
              platform: sp,
              identifier: directSocialPreview,
            }))
          );
        } else {
          handleQuickAddCandidate({ identifier: directSocialPreview });
        }
      }
    }
  };

  return (
    <div className="h-full overflow-y-auto bg-[#F4EFE2] px-6 py-6">
      <div className="max-w-5xl mx-auto space-y-5 pb-10">
        {/* Header */}
        <div className="flex flex-wrap items-end justify-between gap-4 pb-4 border-b border-[#DFD7C5]">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold uppercase tracking-wider text-[#1D28F2]">
              <Radio className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Konfigurasi &gt; Deteksi Mention</span>
            </div>
            <h1 className="disp text-2xl font-bold tracking-tight text-[#121224]">
              Deteksi Mention
            </h1>
            <p className="text-xs text-[#5B5A6E] max-w-2xl leading-relaxed">
              Tandai otomatis penyebutan akun atau aplikasi yang relevan pada setiap temuan.
            </p>
          </div>

          {onInspectAccountFindings && activeProjectName && (
            <button
              type="button"
              onClick={() => onInspectAccountFindings('', true)}
              className="inline-flex items-center gap-1.5 px-3.5 h-9 rounded-xl bg-[#1D28F2] hover:bg-[#1620C9] text-white shadow-sm text-xs font-semibold cursor-pointer transition-colors"
            >
              <AtSign className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Lihat Mention di {activeProjectName}</span>
            </button>
          )}
        </div>

        {/* Form Tambah Akun atau Aplikasi */}
        <form
          onSubmit={handleAdd}
          className="rounded-2xl bg-[#FCFBF7] border border-[#DFD7C5] shadow-[0_2px_10px_rgba(18,18,36,0.04)] p-6 space-y-4"
        >
          <h2 className="disp text-sm font-bold text-[#121224]">
            Tambah Akun atau Aplikasi
          </h2>

          <div className="grid grid-cols-1 md:grid-cols-[175px_1fr_auto] gap-3 items-end">
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-[#121224]">
                Platform
              </label>
              <div className="relative">
                <select
                  value={platform}
                  onChange={(e) => {
                    const nextPlatform = e.target.value as MentionSearchPlatform;
                    searchAbortRef.current?.abort();
                    setPlatform(nextPlatform);
                    setActionError(null);
                    setSelectedCandidate(null);
                    setCandidates([]);
                    setVerifiedOnly(false);
                    setHasSearched(false);
                    setIsDropdownOpen(false);
                    setIsSearching(false);
                    setHighlightedIndex(-1);
                  }}
                  className="w-full appearance-none h-10 bg-[#FCFBF7] border border-[#D5CCB8] rounded-xl pl-3 pr-9 text-xs font-medium text-[#121224] focus:border-[#1D28F2] focus:ring-2 focus:ring-[#1D28F2]/15 focus:outline-none cursor-pointer"
                >
                  {PLATFORMS.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
                <ChevronDown
                  aria-hidden="true"
                  className="w-4 h-4 pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[#6B645C]"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="mention-target-input"
                className="block text-xs font-semibold text-[#121224]"
              >
                {isPlayStore ? 'Aplikasi' : 'Akun'}
              </label>
              <div className="relative" ref={comboboxRef}>
                <input
                  id="mention-target-input"
                  ref={inputRef}
                  type="text"
                  required
                  role="combobox"
                  aria-expanded={isDropdownOpen}
                  aria-autocomplete="list"
                  aria-controls="mention-candidate-listbox"
                  value={handle}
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
                    setActionError(null);
                    setSelectedCandidate(null);
                    setHandle(e.target.value);
                  }}
                  onKeyDown={handleInputKeyDown}
                  placeholder={
                    isPlayStore
                      ? 'Ketik nama aplikasi atau com.gojek.app...'
                      : 'Ketik @username atau tempel link profil...'
                  }
                  className="w-full h-10 bg-[#FCFBF7] border border-[#D5CCB8] rounded-xl pl-3.5 pr-9 text-xs text-[#121224] placeholder:text-[#6B645C] focus:border-[#1D28F2] focus:ring-2 focus:ring-[#1D28F2]/15 focus:outline-none"
                />
                {isSearching && (
                  <Loader2
                    aria-hidden="true"
                    className="w-3.5 h-3.5 animate-spin text-[#1D28F2] absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  />
                )}

                {isDropdownOpen &&
                  (isSearching ||
                    candidates.length > 0 ||
                    showManualSocialOption ||
                    hasSearched) && (
                    <div
                      id="mention-candidate-listbox"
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
                                : `Mencari profil ${platform}...`}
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
                          disabled={isSubmitting}
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() =>
                            void submitAccountsBatch(multiPlatformBatchGroup)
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
                        <div className="max-h-72 overflow-y-auto divide-y divide-[#EFE9DA]">
                          {visibleCandidates.map((cand, idx) => {
                            const highlighted = highlightedIndex === idx;
                            const candPlatform: SourcePlatform =
                              cand.platform ||
                              (isAllSocial
                                ? 'TikTok'
                                : (platform as SourcePlatform));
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
                                disabled={isSubmitting}
                                onMouseEnter={() => setHighlightedIndex(idx)}
                                onClick={() =>
                                  handleQuickAddCandidate({
                                    platform: candPlatform,
                                    identifier: cand.identifier,
                                    displayName: hasDistinctDisplay
                                      ? trimmedDisplay
                                      : undefined,
                                    avatarUrl: cand.avatarUrl,
                                    verified: cand.verified,
                                  })
                                }
                                className={`w-full px-3.5 py-2.5 flex items-center gap-3 text-left transition-colors cursor-pointer disabled:opacity-60 ${
                                  highlighted
                                    ? 'bg-[#EEF0FF]/80'
                                    : 'hover:bg-[#F4EFE2]/70'
                                }`}
                              >
                                <ProfileAvatar
                                  avatarUrl={cand.avatarUrl}
                                  label={primaryName}
                                  platform={candPlatform}
                                  isSocial={isSocial}
                                  size="sm"
                                  showPlatformCornerBadge={isAllSocial}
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
                          <div className="px-3.5 py-3 text-xs text-[#6B645C]">
                            Aplikasi tidak ditemukan di hasil pencarian. Ketik package ID secara manual jika sudah diketahui.
                          </div>
                        )}

                      {showManualSocialOption && (
                        <button
                          type="button"
                          role="option"
                          aria-selected={
                            highlightedIndex === visibleCandidates.length
                          }
                          disabled={isSubmitting}
                          onMouseEnter={() =>
                            setHighlightedIndex(visibleCandidates.length)
                          }
                          onClick={() => {
                            if (isAllSocial) {
                              void submitAccountsBatch(
                                SOCIAL_PLATFORMS.map((sp) => ({
                                  platform: sp,
                                  identifier: directSocialPreview,
                                }))
                              );
                            } else {
                              handleQuickAddCandidate({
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
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              className="h-10 px-4 rounded-xl bg-[#1D28F2] hover:bg-[#1620C9] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 shadow-sm transition-colors cursor-pointer disabled:opacity-60 shrink-0"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{isSubmitting ? 'Menyimpan...' : 'Tambah'}</span>
            </button>
          </div>

          {actionError && (
            <div
              role="alert"
              className="flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800"
            >
              <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600" />
              <span>{actionError}</span>
            </div>
          )}
        </form>

        {/* Daftar Mention */}
        <section className="rounded-2xl bg-[#FCFBF7] border border-[#DFD7C5] shadow-[0_2px_10px_rgba(18,18,36,0.04)] overflow-hidden">
          <div className="px-6 py-4 border-b border-[#DFD7C5] space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="disp text-sm font-bold text-[#121224]">
                Daftar Mention ({accounts.length})
              </h2>
              {accounts.length > 0 && (
                <span className="font-mono text-[11px] text-[#5B5A6E]">
                  {activeCount} Aktif
                </span>
              )}
            </div>

            {accounts.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2.5 pt-0.5">
                <div className="relative w-full sm:w-80">
                  <Search
                    aria-hidden="true"
                    className="w-3.5 h-3.5 text-[#6B645C] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  />
                  <input
                    type="text"
                    value={searchFilter}
                    onChange={(e) => setSearchFilter(e.target.value)}
                    placeholder="Cari nama, username, atau package ID..."
                    className="w-full h-9 pl-8.5 pr-3 rounded-xl bg-[#FCFBF7] border border-[#D5CCB8] text-xs text-[#121224] placeholder:text-[#6B645C] focus:border-[#1D28F2] focus:ring-2 focus:ring-[#1D28F2]/15 focus:outline-none"
                  />
                </div>

                <div className="relative w-full sm:w-48 shrink-0">
                  <select
                    value={platformFilter}
                    onChange={(e) => setPlatformFilter(e.target.value)}
                    aria-label="Filter Platform"
                    className="w-full appearance-none h-9 bg-[#FCFBF7] border border-[#D5CCB8] rounded-xl pl-3 pr-9 text-xs font-medium text-[#121224] focus:border-[#1D28F2] focus:ring-2 focus:ring-[#1D28F2]/15 focus:outline-none cursor-pointer"
                  >
                    <option value="All">Semua Platform</option>
                    {PLATFORMS.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                  <ChevronDown
                    aria-hidden="true"
                    className="w-4 h-4 pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[#6B645C]"
                  />
                </div>
              </div>
            )}
          </div>

          {accounts.length === 0 ? (
            <div className="px-6 py-8 text-center text-xs text-[#6B645C]">
              Belum ada akun atau aplikasi terdaftar. Tambahkan di atas untuk mulai menandai mention pada Hasil Temuan.
            </div>
          ) : filteredAccounts.length === 0 ? (
            <div className="px-6 py-8 text-center text-xs text-[#6B645C]">
              Tidak ada akun atau aplikasi yang cocok dengan pencarian Anda.
            </div>
          ) : (
            <div className="p-4 space-y-2">
              {filteredAccounts.map((acc) => {
                const matchCount = countMatchesForAccount(acc);
                const accIsSocial =
                  acc.platform !== 'Play Store' &&
                  acc.platform !== 'Jurnal (OpenAlex)';
                const trimmedDisplay = acc.displayName?.trim() || '';
                const hasDistinctDisplay =
                  Boolean(trimmedDisplay) &&
                  trimmedDisplay.toLowerCase() !==
                    acc.handle.trim().toLowerCase();
                const primaryLabel = hasDistinctDisplay
                  ? trimmedDisplay
                  : acc.handle;

                return (
                  <div
                    key={acc.id}
                    className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 rounded-xl border border-[#E6DEC8] bg-[#FCFBF7] px-4 py-3 hover:border-[#D5CBB8] transition-colors"
                  >
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <ProfileAvatar
                        avatarUrl={acc.avatarUrl}
                        label={primaryLabel}
                        platform={acc.platform}
                        isSocial={accIsSocial}
                        showPlatformCornerBadge
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <p className="font-semibold text-sm text-[#121224] truncate">
                            {primaryLabel}
                          </p>
                          {acc.verified && (
                            <BadgeCheck
                              aria-hidden="true"
                              className="w-3.5 h-3.5 text-[#1D28F2] shrink-0"
                            />
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 text-xs text-[#6B645C]">
                          {hasDistinctDisplay && (
                            <>
                              <span className="font-mono text-[11.5px] truncate">
                                {acc.handle}
                              </span>
                              <span>·</span>
                            </>
                          )}
                          <span>{acc.platform}</span>
                          {onInspectAccountFindings && matchCount > 0 && (
                            <>
                              <span>·</span>
                              <button
                                type="button"
                                onClick={() =>
                                  onInspectAccountFindings(
                                    acc.platform === 'Play Store'
                                      ? ''
                                      : acc.handle,
                                    acc.platform !== 'Play Store'
                                  )
                                }
                                className="text-[#1D28F2] font-medium hover:underline cursor-pointer"
                              >
                                {matchCount} temuan
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          role="switch"
                          aria-checked={acc.active}
                          aria-label={
                            acc.active
                              ? `Nonaktifkan ${acc.handle}`
                              : `Aktifkan ${acc.handle}`
                          }
                          disabled={busyAccountId === acc.id}
                          onClick={async () => {
                            setActionError(null);
                            if (onToggleAccountApi) {
                              setBusyAccountId(acc.id);
                              try {
                                await onToggleAccountApi(acc.id, !acc.active);
                              } catch (err) {
                                setActionError(
                                  err instanceof Error
                                    ? err.message
                                    : 'Gagal memperbarui status deteksi mention.'
                                );
                              } finally {
                                setBusyAccountId(null);
                              }
                            } else {
                              onUpdateAccounts(
                                accounts.map((a) =>
                                  a.id === acc.id
                                    ? { ...a, active: !a.active }
                                    : a
                                )
                              );
                            }
                          }}
                          className={`relative inline-flex h-5 w-9 shrink-0 rounded-full border-2 border-transparent transition-colors cursor-pointer disabled:opacity-50 ${
                            acc.active ? 'bg-[#1D28F2]' : 'bg-[#D5CBB8]'
                          }`}
                        >
                          <span
                            className={`inline-block h-4 w-4 rounded-full bg-[#FCFBF7] shadow transform transition-transform ${
                              acc.active ? 'translate-x-4' : 'translate-x-0'
                            }`}
                          />
                        </button>
                        <span className="text-[11px] font-medium text-[#5B5A6E] w-14">
                          {acc.active ? 'Aktif' : 'Nonaktif'}
                        </span>
                      </div>

                      <button
                        type="button"
                        disabled={busyAccountId === acc.id}
                        onClick={async () => {
                          setActionError(null);
                          if (onDeleteAccountApi) {
                            setBusyAccountId(acc.id);
                            try {
                              await onDeleteAccountApi(acc.id);
                            } catch (err) {
                              setActionError(
                                err instanceof Error
                                  ? err.message
                                  : 'Gagal menghapus akun deteksi mention.'
                              );
                            } finally {
                              setBusyAccountId(null);
                            }
                          } else {
                            onUpdateAccounts(
                              accounts.filter((a) => a.id !== acc.id)
                            );
                          }
                        }}
                        aria-label={`Hapus ${acc.handle}`}
                        title={`Hapus ${acc.handle}`}
                        className="p-1.5 rounded-lg text-[#6B645C] hover:text-rose-700 hover:bg-rose-50 transition-colors cursor-pointer disabled:opacity-50"
                      >
                        <Trash2 className="w-4 h-4" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
