'use client';

import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  AtSign,
  ChevronDown,
  Plus,
  Radio,
  Search,
  Trash2,
} from 'lucide-react';
import { Finding, MonitoredAccount, SourcePlatform } from '@/types/problemhub';
import { SourceIcon } from './SourceBadge';

const PRESET_CATEGORIES = [
  'Produk Sendiri',
  'Kompetitor',
  'Akun Support Resmi',
  'Topik Industri',
];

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

function isCompetitorCategory(category: string): boolean {
  return category.toLowerCase().includes('kompetitor');
}

function isOwnProductCategory(category: string): boolean {
  const lower = category.toLowerCase();
  return lower.includes('produk sendiri') || lower.includes('support');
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
  const [category, setCategory] = useState('Produk Sendiri');
  const [isCustomCategory, setIsCustomCategory] = useState(false);
  const [customCategory, setCustomCategory] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<
    'all' | 'own' | 'competitor'
  >('all');
  const [platformFilter, setPlatformFilter] = useState<string>('All');
  const [searchFilter, setSearchFilter] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [busyAccountId, setBusyAccountId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const availableCategories = useMemo(() => {
    const set = new Set<string>(PRESET_CATEGORIES);
    for (const acc of accounts) {
      const cat = (acc.category || '').trim();
      if (cat) set.add(cat);
    }
    return Array.from(set);
  }, [accounts]);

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

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = handle.trim();
    if (!raw) return;

    const resolvedCategory = isCustomCategory
      ? customCategory.trim() || 'Kategori Lainnya'
      : category.trim() || 'Produk Sendiri';

    const normalizedHandle =
      platform === 'Play Store' || platform === 'Jurnal (OpenAlex)'
        ? raw.replace(/^@+/, '')
        : `@${raw.replace(/^@+/, '')}`;

    if (onAddAccountApi) {
      setIsSubmitting(true);
      setActionError(null);
      try {
        await onAddAccountApi({
          handle: normalizedHandle,
          platform,
          category: resolvedCategory,
        });
        setHandle('');
        if (isCustomCategory) {
          setCategory(resolvedCategory);
          setCustomCategory('');
          setIsCustomCategory(false);
        }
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
    setHandle('');
    if (isCustomCategory) {
      setCategory(resolvedCategory);
      setCustomCategory('');
      setIsCustomCategory(false);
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

          <div className="grid grid-cols-1 md:grid-cols-[175px_1fr_195px_auto] gap-3 items-end">
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-[#121224]">
                Platform
              </label>
              <div className="relative">
                <select
                  value={platform}
                  onChange={(e) => setPlatform(e.target.value as SourcePlatform)}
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
              <label className="block text-xs font-semibold text-[#121224]">
                {platform === 'Play Store'
                  ? 'Package ID Aplikasi'
                  : 'Username / Handle'}
              </label>
              <input
                type="text"
                required
                value={handle}
                onChange={(e) => setHandle(e.target.value)}
                placeholder={
                  platform === 'Play Store'
                    ? 'contoh: id.dana atau com.gojek.app'
                    : 'contoh: @username'
                }
                className="w-full h-10 bg-[#FCFBF7] border border-[#D5CCB8] rounded-xl px-3.5 text-xs text-[#121224] placeholder:text-[#6B645C] focus:border-[#1D28F2] focus:ring-2 focus:ring-[#1D28F2]/15 focus:outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label className="block text-xs font-semibold text-[#121224]">
                  Kategori
                </label>
                {isCustomCategory && (
                  <button
                    type="button"
                    onClick={() => {
                      setIsCustomCategory(false);
                      setCustomCategory('');
                    }}
                    className="text-[11px] font-semibold text-[#1D28F2] hover:underline cursor-pointer"
                  >
                    Pilih preset
                  </button>
                )}
              </div>
              {isCustomCategory ? (
                <input
                  type="text"
                  required
                  value={customCategory}
                  onChange={(e) => setCustomCategory(e.target.value)}
                  placeholder="Contoh: Regulator / Mitra"
                  autoFocus
                  className="w-full h-10 bg-[#FCFBF7] border border-[#1D28F2] ring-2 ring-[#1D28F2]/15 rounded-xl px-3 text-xs text-[#121224] placeholder:text-[#6B645C] focus:outline-none"
                />
              ) : (
                <div className="relative">
                  <select
                    value={category}
                    onChange={(e) => {
                      if (e.target.value === '__custom__') {
                        setIsCustomCategory(true);
                        setCustomCategory('');
                      } else {
                        setCategory(e.target.value);
                      }
                    }}
                    className="w-full appearance-none h-10 bg-[#FCFBF7] border border-[#D5CCB8] rounded-xl pl-3 pr-9 text-xs font-medium text-[#121224] focus:border-[#1D28F2] focus:ring-2 focus:ring-[#1D28F2]/15 focus:outline-none cursor-pointer"
                  >
                    {availableCategories.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                    <option value="__custom__">+ Kategori lain...</option>
                  </select>
                  <ChevronDown
                    aria-hidden="true"
                    className="w-4 h-4 pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[#6B645C]"
                  />
                </div>
              )}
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
                const isComp = isCompetitorCategory(acc.category || '');
                const badgeCls = isComp
                  ? 'bg-[#F7EFE0] text-[#8A5A00] border-[#E5D3B3]'
                  : 'bg-[#EEF0FF] text-[#1D28F2] border-[#CFD6FF]';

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
                        {acc.category}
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
