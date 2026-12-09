'use client';

import React, { useMemo, useState } from 'react';
import {
  AtSign,
  Check,
  ChevronDown,
  Globe,
  Link2,
  MessageSquareQuote,
  Plus,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import {
  KeywordScopeTargetAccount,
  KeywordScopeType,
  MonitoredAccount,
  SourcePlatform,
} from '@signal/shared';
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
];

const ACCOUNT_CONTENT_PLATFORMS: SourcePlatform[] = [
  'Play Store',
  'TikTok',
  'X / Twitter',
  'Instagram',
  'Threads',
];

function normalizeIdentifierForPlatform(
  raw: string,
  platform: SourcePlatform
): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';

  if (platform === 'Play Store') {
    try {
      if (trimmed.includes('play.google.com')) {
        const u = new URL(trimmed);
        const id = u.searchParams.get('id');
        if (id) return id.trim();
      }
    } catch {
      // Ignore malformed URL
    }
    return trimmed.replace(/^@+/, '');
  }

  try {
    if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
      const u = new URL(trimmed);
      const seg = u.pathname
        .split('/')
        .map((s) => s.trim())
        .filter(Boolean)[0];
      if (seg) {
        return `@${seg.replace(/^@+/, '')}`;
      }
    }
  } catch {
    // Ignore malformed URL
  }
  const clean = trimmed.replace(/^@+/, '');
  return clean ? `@${clean}` : '';
}

function inferPlatformFromInput(
  raw: string,
  fallbackPlatform: SourcePlatform
): SourcePlatform {
  const lower = raw.trim().toLowerCase();
  if (lower.includes('play.google.com') || /^[a-z][a-z0-9_]*(\.[a-z0-9_]+){1,}$/i.test(raw.trim())) {
    return 'Play Store';
  }
  if (lower.includes('tiktok.com')) return 'TikTok';
  if (lower.includes('instagram.com')) return 'Instagram';
  if (lower.includes('threads.net') || lower.includes('threads.com')) return 'Threads';
  if (lower.includes('x.com') || lower.includes('twitter.com')) return 'X / Twitter';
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
  monitoredAccounts?: MonitoredAccount[];
  selectedSources?: SourcePlatform[];
  disabled?: boolean;
}

function MonitoredAvatar({
  account,
}: {
  account: Pick<MonitoredAccount, 'platform' | 'avatarUrl' | 'displayName' | 'handle'>;
}) {
  const [imgError, setImgError] = useState(false);
  if (account.avatarUrl && !imgError) {
    return (
      <img
        src={account.avatarUrl}
        alt={account.displayName || account.handle}
        onError={() => setImgError(true)}
        className="w-4 h-4 rounded-full object-cover shrink-0 border border-[#DFD7C5]"
      />
    );
  }
  return <SourceIcon source={account.platform} className="w-3.5 h-3.5 shrink-0" />;
}

export function KeywordScopeSelector({
  value,
  onChange,
  monitoredAccounts = [],
  selectedSources = [],
  disabled = false,
}: KeywordScopeSelectorProps) {
  const [quickPlatform, setQuickPlatform] = useState<SourcePlatform>(() => {
    if (value.scopeType === 'account_mentions') {
      return (
        selectedSources.find((s) => SOCIAL_ONLY_PLATFORMS.includes(s)) ||
        'TikTok'
      );
    }
    return (
      selectedSources.find((s) => ACCOUNT_CONTENT_PLATFORMS.includes(s)) ||
      'Play Store'
    );
  });
  const [quickInput, setQuickInput] = useState('');
  const [quickError, setQuickError] = useState<string | null>(null);

  const platformChoices =
    value.scopeType === 'account_mentions'
      ? SOCIAL_ONLY_PLATFORMS
      : ACCOUNT_CONTENT_PLATFORMS;

  const activeQuickPlatform = platformChoices.includes(quickPlatform)
    ? quickPlatform
    : platformChoices[0];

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
      onChange({
        ...value,
        targetAccounts: [
          ...value.targetAccounts,
          {
            platform: acc.platform,
            identifier: normalizedId,
            displayName: acc.displayName || undefined,
          },
        ],
      });
    }
  };

  const handleAddInlineTarget = () => {
    if (disabled || !quickInput.trim()) return;
    const detectedPlatform = inferPlatformFromInput(
      quickInput,
      activeQuickPlatform
    );
    const targetPlatform =
      value.scopeType === 'account_mentions' &&
      !SOCIAL_ONLY_PLATFORMS.includes(detectedPlatform)
        ? activeQuickPlatform
        : detectedPlatform;

    const identifier = normalizeIdentifierForPlatform(quickInput, targetPlatform);
    if (!identifier) return;

    if (
      targetPlatform === 'Play Store' &&
      !/^[a-zA-Z0-9_]+(\.[a-zA-Z0-9_]+)+$/.test(identifier)
    ) {
      setQuickError(
        'Masukkan Package ID Play Store lengkap (contoh: com.gojek.app) atau tempel URL Play Store.'
      );
      return;
    }

    setQuickError(null);
    if (!isTargetSelected(targetPlatform, identifier)) {
      onChange({
        ...value,
        targetAccounts: [
          ...value.targetAccounts,
          {
            platform: targetPlatform,
            identifier,
          },
        ],
      });
    }
    setQuickInput('');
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
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-[#121224]">
            Cakupan Penarikan
          </span>
          <span className="text-[11px] text-[#6B645C]">
            {value.scopeType === 'global'
              ? 'Cari di seluruh postingan & ulasan publik'
              : value.scopeType === 'account_content'
                ? 'Tarik ulasan aplikasi atau komentar akun target'
                : 'Tarik postingan publik yang menandai @akun'}
          </span>
        </div>

        <div className="grid grid-cols-3 gap-1 rounded-xl border border-[#DFD7C5] bg-[#EFE9DA] p-1">
          {(
            [
              {
                id: 'global',
                label: 'Semua Publik',
                icon: Globe,
              },
              {
                id: 'account_content',
                label: 'Akun / Aplikasi',
                icon: MessageSquareQuote,
              },
              {
                id: 'account_mentions',
                label: 'Mention / Tag Akun',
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
                  return (
                    <button
                      key={acc.id}
                      type="button"
                      disabled={disabled}
                      onClick={() => toggleMonitoredAccount(acc)}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11.5px] font-medium transition-colors cursor-pointer disabled:opacity-50 ${
                        selected
                          ? 'border-[#1D28F2] bg-[#EEF0FF] text-[#1D28F2]'
                          : 'border-[#DFD7C5] bg-[#F4EFE2]/70 text-[#121224] hover:border-[#BDB29E]'
                      }`}
                    >
                      <MonitoredAvatar account={acc} />
                      <span className="truncate max-w-[140px]">
                        {acc.displayName || normalizedId}
                      </span>
                      {acc.displayName && (
                        <span className="text-[10.5px] opacity-70 truncate max-w-[96px]">
                          {normalizedId}
                        </span>
                      )}
                      {selected && (
                        <Check className="w-3 h-3 shrink-0" aria-hidden="true" />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Inline add @username or packageId */}
          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            <div className="relative shrink-0">
              <select
                value={activeQuickPlatform}
                disabled={disabled}
                onChange={(e) => {
                  setQuickError(null);
                  setQuickPlatform(e.target.value as SourcePlatform);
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

            <input
              type="text"
              value={quickInput}
              disabled={disabled}
              onChange={(e) => {
                setQuickError(null);
                setQuickInput(e.target.value);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && quickInput.trim()) {
                  e.preventDefault();
                  handleAddInlineTarget();
                }
              }}
              placeholder={
                activeQuickPlatform === 'Play Store'
                  ? 'com.gojek.app atau tautan Play Store...'
                  : '@username atau tautan profil...'
              }
              className="flex-1 min-w-[160px] h-9 rounded-lg border border-[#D5CCB8] bg-[#FCFBF7] px-3 text-xs text-[#121224] placeholder:text-[#6B645C] focus:border-[#1D28F2] focus:outline-none"
            />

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
              {value.targetAccounts.map((t) => (
                <span
                  key={`${t.platform}:${t.identifier}`}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#EEF0FF] border border-[#CFD6FF] text-[11.5px] font-medium text-[#121224]"
                >
                  <SourceIcon source={t.platform} className="w-3.5 h-3.5 shrink-0" />
                  <span>{t.displayName ? `${t.displayName} (${t.identifier})` : t.identifier}</span>
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => handleRemoveTarget(t)}
                    aria-label={`Hapus target ${t.identifier}`}
                    className="text-[#5B5A6E] hover:text-rose-600 cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              ))}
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
            <span>Tautan Postingan atau Aplikasi Spesifik</span>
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
    targetAccounts: scope.targetAccounts,
    postUrls: scope.postUrls,
    maxRating: scope.maxRating,
    dateRangeDays: scope.dateRangeDays,
    excludeKeywords: scope.excludeKeywords,
  };
}
