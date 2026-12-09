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
import { apiFetch, DATA_MODE } from '@/lib/apiClient';
import {
  Finding,
  MonitoredAccount,
  MonitoredAccountSearchCandidate,
  SourcePlatform,
} from '@/types/problemhub';
import { SourceIcon } from './SourceBadge';

type MentionCategory = 'Produk Sendiri' | 'Kompetitor';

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
  }) => Promise<void>;
  onToggleAccountApi?: (id: string, active: boolean) => Promise<void>;
  onDeleteAccountApi?: (id: string) => Promise<void>;
}

const PLATFORMS: SourcePlatform[] = [
  'Play Store',
  'TikTok',
  'X / Twitter',
  'Instagram',
  'Threads',
];

const PLATFORM_SEARCH_KEY: Record<string, string> = {
  'Play Store': 'playstore',
  TikTok: 'tiktok',
  'X / Twitter': 'twitter',
  Instagram: 'instagram',
  Threads: 'threads',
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

function isCompetitorCategory(category: string): boolean {
  return category.toLowerCase().includes('kompetitor');
}

function isOwnProductCategory(category: string): boolean {
  const lower = category.toLowerCase();
  return lower.includes('produk sendiri') || lower.includes('support');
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
    /^(?:www\.|m\.)?(?:instagram\.com|tiktok\.com|x\.com|twitter\.com|threads\.net|threads\.com)\//i.test(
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

function CandidateAvatar({
  avatarUrl,
  platform,
  isSocial,
}: {
  avatarUrl?: string;
  platform: SourcePlatform;
  isSocial: boolean;
}) {
  const [failed, setFailed] = useState(false);

  if (avatarUrl && !failed) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={avatarUrl}
        alt=""
        width={28}
        height={28}
        onError={() => setFailed(true)}
        className={`w-7 h-7 object-cover border border-[#DFD7C5] bg-[#F4EFE2] shrink-0 ${
          isSocial ? 'rounded-full' : 'rounded-lg'
        }`}
      />
    );
  }

  return (
    <div
      className={`w-7 h-7 bg-[#F4EFE2] border border-[#DFD7C5] flex items-center justify-center shrink-0 ${
        isSocial ? 'rounded-full' : 'rounded-lg'
      }`}
    >
      <SourceIcon source={platform} className="w-3.5 h-3.5" />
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
  const [platform, setPlatform] = useState<SourcePlatform>('Play Store');
  const [category, setCategory] = useState<MentionCategory>('Produk Sendiri');
  const [categoryFilter, setCategoryFilter] = useState<
    'all' | 'own' | 'competitor'
  >('all');
  const [platformFilter, setPlatformFilter] = useState<string>('All');
  const [searchFilter, setSearchFilter] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [busyAccountId, setBusyAccountId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // Live autocomplete state
  const [candidates, setCandidates] = useState<MonitoredAccountSearchCandidate[]>(
    []
  );
  const [isSearching, setIsSearching] = useState(false);
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(-1);

  const comboboxRef = useRef<HTMLDivElement>(null);
  const skipNextSearchRef = useRef(false);
  const searchAbortRef = useRef<AbortController | null>(null);

  const isPlayStore = platform === 'Play Store';
  const isSocial = !isPlayStore && platform !== 'Jurnal (OpenAlex)';

  const directSocialPreview = useMemo(() => {
    if (!isSocial) return '';
    return normalizeSocialHandleClient(handle);
  }, [handle, isSocial]);

  const showDirectUseOption = useMemo(() => {
    if (!isSocial || !directSocialPreview || directSocialPreview.length < 3) {
      return false;
    }
    return !candidates.some(
      (c) => c.identifier.toLowerCase() === directSocialPreview.toLowerCase()
    );
  }, [candidates, directSocialPreview, isSocial]);

  const totalDropdownOptions =
    candidates.length + (showDirectUseOption ? 1 : 0);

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
          // Local / demo mode candidate fallback from activeFindings
          const qLower = trimmed.replace(/^@+/, '').toLowerCase();
          const localMap = new Map<string, MonitoredAccountSearchCandidate>();
          for (const f of activeFindings) {
            if (f.source !== platform) continue;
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
  }, [activeFindings, handle, isPlayStore, isSocial, platform]);

  useEffect(() => {
    return () => {
      searchAbortRef.current?.abort();
    };
  }, []);

  const summaryCounts = useMemo(() => {
    let ownCount = 0;
    let competitorCount = 0;
    let activeCount = 0;
    for (const acc of accounts) {
      if (isCompetitorCategory(acc.category || '')) competitorCount += 1;
      else if (isOwnProductCategory(acc.category || '')) ownCount += 1;
      if (acc.active) activeCount += 1;
    }
    return { ownCount, competitorCount, activeCount };
  }, [accounts]);

  const filteredAccounts = useMemo(() => {
    const q = searchFilter.trim().toLowerCase();
    return accounts.filter((acc) => {
      const accCat = (acc.category || '').trim();
      if (categoryFilter === 'own' && !isOwnProductCategory(accCat)) {
        return false;
      }
      if (categoryFilter === 'competitor' && !isCompetitorCategory(accCat)) {
        return false;
      }
      if (platformFilter !== 'All' && acc.platform !== platformFilter) {
        return false;
      }
      if (!q) return true;
      return (
        acc.handle.toLowerCase().includes(q) ||
        accCat.toLowerCase().includes(q) ||
        acc.platform.toLowerCase().includes(q)
      );
    });
  }, [accounts, categoryFilter, platformFilter, searchFilter]);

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

  const selectCandidateIdentifier = (identifier: string) => {
    skipNextSearchRef.current = true;
    searchAbortRef.current?.abort();
    setHandle(identifier);
    setIsDropdownOpen(false);
    setIsSearching(false);
    setHighlightedIndex(-1);
  };

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = handle.trim();
    if (!raw) return;

    const resolvedCategory = category;
    let normalizedHandle = raw.replace(/^@+/, '');
    if (isPlayStore) {
      normalizedHandle = extractPlayStoreIdClient(raw) || normalizedHandle;
    } else if (isSocial) {
      normalizedHandle =
        normalizeSocialHandleClient(raw) || `@${raw.replace(/^@+/, '')}`;
    }

    setIsDropdownOpen(false);
    setHighlightedIndex(-1);

    if (onAddAccountApi) {
      setIsSubmitting(true);
      setActionError(null);
      try {
        await onAddAccountApi({
          handle: normalizedHandle,
          platform,
          category: resolvedCategory,
        });
        skipNextSearchRef.current = true;
        setHandle('');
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
      platform,
      category: resolvedCategory,
      active: true,
      lastChecked: new Date().toISOString().slice(0, 10),
    };
    onUpdateAccounts([newAcc, ...accounts]);
    skipNextSearchRef.current = true;
    setHandle('');
    setCandidates([]);
    setHasSearched(false);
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
      if (highlightedIndex < candidates.length) {
        selectCandidateIdentifier(candidates[highlightedIndex].identifier);
      } else if (showDirectUseOption && directSocialPreview) {
        selectCandidateIdentifier(directSocialPreview);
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
              Tandai otomatis penyebutan akun atau aplikasi produk sendiri maupun kompetitor pada setiap temuan.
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

          <div className="grid grid-cols-1 md:grid-cols-[165px_1fr_235px_auto] gap-3 items-end">
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-[#121224]">
                Platform
              </label>
              <div className="relative">
                <select
                  value={platform}
                  onChange={(e) => {
                    const nextPlatform = e.target.value as SourcePlatform;
                    searchAbortRef.current?.abort();
                    setPlatform(nextPlatform);
                    setCandidates([]);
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

            <div className="space-y-1.5 relative" ref={comboboxRef}>
              <label className="block text-xs font-semibold text-[#121224]">
                {isPlayStore
                  ? 'Aplikasi / Package ID'
                  : 'Username / Handle'}
              </label>
              <div className="relative">
                <input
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
                      showDirectUseOption ||
                      isSearching
                    ) {
                      setIsDropdownOpen(true);
                    }
                  }}
                  onChange={(e) => {
                    skipNextSearchRef.current = false;
                    setHandle(e.target.value);
                  }}
                  onKeyDown={handleInputKeyDown}
                  placeholder={
                    isPlayStore
                      ? 'Cari nama aplikasi atau package ID...'
                      : 'Cari @username atau tempel URL profil...'
                  }
                  className="w-full h-10 bg-[#FCFBF7] border border-[#D5CCB8] rounded-xl pl-3.5 pr-9 text-xs text-[#121224] placeholder:text-[#6B645C] focus:border-[#1D28F2] focus:ring-2 focus:ring-[#1D28F2]/15 focus:outline-none"
                />
                {isSearching && (
                  <Loader2
                    aria-hidden="true"
                    className="w-3.5 h-3.5 animate-spin text-[#1D28F2] absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  />
                )}
              </div>

              {isDropdownOpen &&
                (isSearching ||
                  candidates.length > 0 ||
                  showDirectUseOption ||
                  hasSearched) && (
                  <div
                    id="mention-candidate-listbox"
                    role="listbox"
                    className="absolute left-0 right-0 top-[calc(100%+6px)] z-30 rounded-xl bg-[#FCFBF7] border border-[#D5CBB8] shadow-[0_10px_28px_rgba(18,18,36,0.12)] overflow-hidden"
                  >
                    {isSearching &&
                      candidates.length === 0 &&
                      !showDirectUseOption && (
                        <div className="px-3.5 py-3 flex items-center gap-2 text-xs text-[#6B645C]">
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-[#1D28F2]" />
                          <span>
                            {isPlayStore
                              ? 'Mencari aplikasi di Play Store...'
                              : `Mencari akun ${platform}...`}
                          </span>
                        </div>
                      )}

                    {candidates.length > 0 && (
                      <div className="max-h-64 overflow-y-auto divide-y divide-[#EFE9DA]">
                        {candidates.map((cand, idx) => {
                          const highlighted = highlightedIndex === idx;
                          return (
                            <button
                              key={`${cand.identifier}-${idx}`}
                              type="button"
                              role="option"
                              aria-selected={highlighted}
                              onMouseEnter={() => setHighlightedIndex(idx)}
                              onClick={() =>
                                selectCandidateIdentifier(cand.identifier)
                              }
                              className={`w-full px-3.5 py-2.5 flex items-center gap-3 text-left transition-colors cursor-pointer ${
                                highlighted
                                  ? 'bg-[#EEF0FF]/80'
                                  : 'hover:bg-[#F4EFE2]/70'
                              }`}
                            >
                              <CandidateAvatar
                                avatarUrl={cand.avatarUrl}
                                platform={platform}
                                isSocial={isSocial}
                              />
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-1.5 min-w-0">
                                  <span className="text-xs font-semibold text-[#121224] truncate">
                                    {cand.displayName}
                                  </span>
                                  {cand.verified && (
                                    <BadgeCheck
                                      aria-hidden="true"
                                      className="w-3.5 h-3.5 text-[#1D28F2] shrink-0"
                                    />
                                  )}
                                </div>
                                <div className="flex items-center gap-1.5 text-[11px] text-[#5B5A6E] min-w-0">
                                  {isPlayStore ? (
                                    <>
                                      <span className="truncate">
                                        {cand.subtitle}
                                      </span>
                                      <span className="text-[#B8AF9C]">·</span>
                                      <span className="font-mono text-[10.5px] text-[#6B645C] truncate">
                                        {cand.identifier}
                                      </span>
                                    </>
                                  ) : (
                                    <>
                                      <span className="font-mono text-[11px] text-[#1D28F2] truncate">
                                        {cand.identifier}
                                      </span>
                                      {cand.subtitle && (
                                        <>
                                          <span className="text-[#B8AF9C]">
                                            ·
                                          </span>
                                          <span className="truncate text-[#6B645C]">
                                            {cand.subtitle}
                                          </span>
                                        </>
                                      )}
                                    </>
                                  )}
                                </div>
                              </div>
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
                          Tidak ditemukan aplikasi yang cocok. Ketik package ID secara manual jika sudah diketahui.
                        </div>
                      )}

                    {showDirectUseOption && (
                      <button
                        type="button"
                        role="option"
                        aria-selected={highlightedIndex === candidates.length}
                        onMouseEnter={() =>
                          setHighlightedIndex(candidates.length)
                        }
                        onClick={() =>
                          selectCandidateIdentifier(directSocialPreview)
                        }
                        className={`w-full px-3.5 py-2.5 flex items-center gap-2.5 text-left text-xs transition-colors cursor-pointer ${
                          candidates.length > 0
                            ? 'border-t border-[#DFD7C5]'
                            : ''
                        } ${
                          highlightedIndex === candidates.length
                            ? 'bg-[#EEF0FF]/80'
                            : 'bg-[#EFE9DA]/45 hover:bg-[#EFE9DA]/80'
                        }`}
                      >
                        <AtSign className="w-3.5 h-3.5 text-[#1D28F2] shrink-0" />
                        <span className="text-[#121224] font-medium truncate">
                          Gunakan{' '}
                          <span className="font-mono font-semibold text-[#1D28F2]">
                            &quot;{directSocialPreview}&quot;
                          </span>
                        </span>
                      </button>
                    )}
                  </div>
                )}
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-[#121224]">
                Kategori
              </label>
              <div
                role="radiogroup"
                aria-label="Kategori"
                className="h-10 p-1 rounded-xl bg-[#F4EFE2] border border-[#DFD7C5] grid grid-cols-2 gap-1"
              >
                {(['Produk Sendiri', 'Kompetitor'] as const).map((cat) => {
                  const active = category === cat;
                  const activeCls =
                    cat === 'Produk Sendiri'
                      ? 'bg-[#1D28F2] text-white shadow-xs'
                      : 'bg-[#121224] text-white shadow-xs';
                  return (
                    <button
                      key={cat}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => setCategory(cat)}
                      className={`px-2.5 h-full rounded-[9px] text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                        active
                          ? activeCls
                          : 'text-[#5B5A6E] hover:text-[#121224]'
                      }`}
                    >
                      {cat}
                    </button>
                  );
                })}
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

          <p className="text-[11.5px] text-[#5B5A6E]">
            Penyebutan handle atau aplikasi yang terdaftar di sini otomatis ditandai pada tab Hasil Temuan.
          </p>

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
                  {summaryCounts.ownCount} Produk Sendiri ·{' '}
                  {summaryCounts.competitorCount} Kompetitor ·{' '}
                  {summaryCounts.activeCount} Aktif
                </span>
              )}
            </div>

            {accounts.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2.5 pt-0.5">
                <div className="flex flex-wrap items-center gap-2 flex-1 min-w-0">
                  <div className="relative w-full sm:w-64">
                    <Search
                      aria-hidden="true"
                      className="w-3.5 h-3.5 text-[#6B645C] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                    />
                    <input
                      type="text"
                      value={searchFilter}
                      onChange={(e) => setSearchFilter(e.target.value)}
                      placeholder="Cari username atau package ID..."
                      className="w-full h-9 pl-8.5 pr-3 rounded-xl bg-[#FCFBF7] border border-[#D5CCB8] text-xs text-[#121224] placeholder:text-[#6B645C] focus:border-[#1D28F2] focus:ring-2 focus:ring-[#1D28F2]/15 focus:outline-none"
                    />
                  </div>

                  <div className="inline-flex items-center p-0.5 rounded-xl bg-[#EFE9DA] border border-[#DFD7C5]">
                    {(
                      [
                        { id: 'all', label: 'Semua' },
                        { id: 'own', label: 'Produk Sendiri' },
                        { id: 'competitor', label: 'Kompetitor' },
                      ] as const
                    ).map((tab) => {
                      const active = categoryFilter === tab.id;
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setCategoryFilter(tab.id)}
                          className={`px-3 h-8 rounded-[10px] text-xs font-semibold transition-colors cursor-pointer ${
                            active
                              ? 'bg-[#1D28F2] text-white shadow-xs'
                              : 'text-[#5B5A6E] hover:text-[#121224]'
                          }`}
                        >
                          {tab.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="relative w-full sm:w-44 shrink-0">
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
                const accCategory = acc.category || 'Produk Sendiri';
                const isComp = isCompetitorCategory(accCategory);
                const isOwn = isOwnProductCategory(accCategory);
                const badgeCls = isComp
                  ? 'bg-[#F7EFE0] text-[#8A5A00] border-[#E5D3B3]'
                  : isOwn
                  ? 'bg-[#EEF0FF] text-[#1D28F2] border-[#CFD6FF]'
                  : 'bg-[#EFE9DA] text-[#5B5A6E] border-[#DFD7C5]';

                return (
                  <div
                    key={acc.id}
                    className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 rounded-xl border border-[#E6DEC8] bg-[#FCFBF7] px-4 py-3 hover:border-[#D5CBB8] transition-colors"
                  >
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <div className="w-8 h-8 rounded-lg bg-[#F4EFE2] border border-[#DFD7C5] flex items-center justify-center shrink-0">
                        <SourceIcon source={acc.platform} className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <p className="font-semibold text-sm text-[#121224] truncate">
                          {acc.handle}
                        </p>
                        <div className="flex items-center gap-2 text-xs text-[#6B645C]">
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
                      <span
                        className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${badgeCls}`}
                      >
                        {accCategory}
                      </span>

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
