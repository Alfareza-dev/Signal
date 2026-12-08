'use client';

import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  AtSign,
  CheckCircle2,
  Plus,
  Radio,
  Search,
  Tag,
  Trash2,
} from 'lucide-react';
import { Finding, MonitoredAccount, SourcePlatform } from '@/types/problemhub';
import { SourceBadge } from './SourceBadge';

const PRESET_CATEGORIES = [
  'Produk Sendiri',
  'Akun Support Resmi',
  'Kompetitor Utama',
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
  'X / Twitter',
  'Play Store',
  'Instagram',
  'TikTok',
  'Threads',
  'Jurnal (OpenAlex)',
];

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
  const [categoryFilter, setCategoryFilter] = useState<string>('All');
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

  const usedCategoriesWithCount = useMemo(() => {
    const map = new Map<string, number>();
    for (const acc of accounts) {
      const cat = (acc.category || 'Lainnya').trim() || 'Lainnya';
      map.set(cat, (map.get(cat) || 0) + 1);
    }
    return Array.from(map.entries());
  }, [accounts]);

  const effectiveCategoryFilter =
    categoryFilter === 'All' ||
    usedCategoriesWithCount.some(([cat]) => cat === categoryFilter)
      ? categoryFilter
      : 'All';

  const filteredAccounts = useMemo(() => {
    const q = searchFilter.trim().toLowerCase();
    return accounts.filter((acc) => {
      const accCat = (acc.category || 'Lainnya').trim() || 'Lainnya';
      if (effectiveCategoryFilter !== 'All' && accCat !== effectiveCategoryFilter) {
        return false;
      }
      if (!q) return true;
      return (
        acc.handle.toLowerCase().includes(q) ||
        accCat.toLowerCase().includes(q) ||
        acc.platform.toLowerCase().includes(q)
      );
    });
  }, [accounts, effectiveCategoryFilter, searchFilter]);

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

  const placeholderByPlatform =
    platform === 'Play Store'
      ? 'Contoh: id.dana atau com.gojek.app'
      : platform === 'Jurnal (OpenAlex)'
      ? 'Contoh: pengalaman pengguna pembayaran digital'
      : 'Contoh: @namaproduk';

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
        : raw.startsWith('@')
        ? raw
        : `@${raw}`;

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
            : 'Gagal menambahkan target pantauan. Coba lagi.'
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
      <div className="max-w-5xl mx-auto space-y-6 pb-10">
        {/* Header */}
        <div className="flex flex-wrap items-end justify-between gap-4 pb-4 border-b border-[#DFD7C5]">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold uppercase tracking-wider text-[#1D28F2]">
              <Radio className="w-3.5 h-3.5" />
              <span>DETEKSI MENTION</span>
            </div>
            <h1 className="disp text-2xl font-bold tracking-tight text-[#121224]">
              Target Pantauan
            </h1>
            <p className="text-xs text-[#5B5A6E] max-w-2xl leading-relaxed">
              Pantau akun produk atau kompetitor untuk menandai penyebutan langsung pada temuan.
            </p>
          </div>
          {onInspectAccountFindings && activeProjectName && (
            <button
              type="button"
              onClick={() => onInspectAccountFindings('', true)}
              className="inline-flex items-center gap-1.5 px-3.5 h-9 rounded-xl bg-[#1D28F2] hover:bg-[#1620C9] text-white shadow-sm text-xs font-semibold cursor-pointer transition-colors"
            >
              <AtSign className="w-3.5 h-3.5" />
              <span>Lihat Mention di {activeProjectName}</span>
            </button>
          )}
        </div>

        {/* Form Tambah Pantauan */}
        <form
          onSubmit={handleAdd}
          className="rounded-xl bg-[#FCFBF7] border border-[#DFD7C5] shadow-[0_2px_10px_rgba(18,18,36,0.04)] p-5 sm:p-6 space-y-4"
        >
          <h2 className="disp text-base font-bold text-[#121224]">
            Tambah Target Pantauan
          </h2>

          <div className="grid grid-cols-1 md:grid-cols-[180px_1fr_190px_auto] gap-3 items-end">
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-[#121224]">
                Platform
              </label>
              <select
                value={platform}
                onChange={(e) => setPlatform(e.target.value as SourcePlatform)}
                className="w-full h-10 bg-[#FCFBF7] border border-[#D5CCB8] rounded-xl px-3 text-xs font-medium text-[#121224] focus:border-[#1D28F2] focus:ring-2 focus:ring-[#1D28F2]/15 focus:outline-none"
              >
                {PLATFORMS.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-[#121224]">
                {platform === 'Play Store'
                  ? 'Package ID Play Store'
                  : platform === 'Jurnal (OpenAlex)'
                  ? 'Topik Jurnal'
                  : 'Username / Handle'}
              </label>
              <input
                type="text"
                required
                value={handle}
                onChange={(e) => setHandle(e.target.value)}
                placeholder={placeholderByPlatform}
                className="w-full h-10 bg-[#FCFBF7] border border-[#D5CCB8] rounded-xl px-3.5 text-xs text-[#121224] placeholder:text-[#5B5A6E] focus:border-[#1D28F2] focus:ring-2 focus:ring-[#1D28F2]/15 focus:outline-none"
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
                  className="w-full h-10 bg-[#FCFBF7] border border-[#1D28F2] ring-2 ring-[#1D28F2]/15 rounded-xl px-3 text-xs text-[#121224] placeholder:text-[#5B5A6E] focus:outline-none"
                />
              ) : (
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
                  className="w-full h-10 bg-[#FCFBF7] border border-[#D5CCB8] rounded-xl px-3 text-xs font-medium text-[#121224] focus:border-[#1D28F2] focus:ring-2 focus:ring-[#1D28F2]/15 focus:outline-none"
                >
                  {availableCategories.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                  <option value="__custom__">+ Tambah kategori lain...</option>
                </select>
              )}
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              className="h-10 px-4 rounded-xl bg-[#1D28F2] hover:bg-[#1620C9] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 shadow-sm transition-colors cursor-pointer disabled:opacity-60"
            >
              <Plus className="w-3.5 h-3.5" />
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

        {/* Daftar Target Aktif */}
        <section className="rounded-xl bg-[#FCFBF7] border border-[#DFD7C5] shadow-[0_2px_10px_rgba(18,18,36,0.04)] overflow-hidden">
          <div className="px-5 py-4 border-b border-[#DFD7C5] space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <h2 className="disp text-sm font-bold text-[#121224]">
                  Target Dipantau ({filteredAccounts.length}
                  {effectiveCategoryFilter !== 'All' || searchFilter
                    ? ` dari ${accounts.length}`
                    : ''}
                  )
                </h2>
                <span className="font-mono text-[11px] text-[#5B5A6E]">
                  · {accounts.filter((a) => a.active).length} aktif
                </span>
              </div>

              {accounts.length > 0 && (
                <div className="relative w-full sm:w-56">
                  <Search className="w-3.5 h-3.5 text-[#5B5A6E] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={searchFilter}
                    onChange={(e) => setSearchFilter(e.target.value)}
                    placeholder="Cari handle atau kategori..."
                    className="w-full h-8.5 pl-8.5 pr-3 rounded-xl bg-[#FCFBF7] border border-[#D5CCB8] text-xs text-[#121224] placeholder:text-[#5B5A6E] focus:border-[#1D28F2] focus:ring-2 focus:ring-[#1D28F2]/15 focus:outline-none"
                  />
                </div>
              )}
            </div>

            {accounts.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#5B5A6E] mr-1">
                  <Tag className="w-3 h-3" />
                  <span>Filter Kategori:</span>
                </span>
                <button
                  type="button"
                  onClick={() => setCategoryFilter('All')}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border transition-colors cursor-pointer ${
                    effectiveCategoryFilter === 'All'
                      ? 'bg-[#1D28F2] text-white border-[#1D28F2]'
                      : 'bg-[#FCFBF7] text-[#5B5A6E] border-[#DFD7C5] hover:bg-[#EFE9DA] hover:text-[#121224]'
                  }`}
                >
                  Semua ({accounts.length})
                </button>
                {usedCategoriesWithCount.map(([cat, count]) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCategoryFilter(cat)}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border transition-colors cursor-pointer ${
                      effectiveCategoryFilter === cat
                        ? 'bg-[#1A1AFF] text-white border-[#1A1AFF]'
                        : 'bg-[#FCFBF7] text-[#5B5A6E] border-[#DFD7C5] hover:text-[#121224]'
                    }`}
                  >
                    {cat} ({count})
                  </button>
                ))}
              </div>
            )}
          </div>

          {accounts.length === 0 ? (
            <div className="px-6 py-10 text-center text-xs text-[#5B5A6E]">
              Belum ada target yang dipantau.
            </div>
          ) : filteredAccounts.length === 0 ? (
            <div className="px-6 py-10 text-center text-xs text-[#5B5A6E]">
              Tidak ada target yang cocok dengan pencarian Anda.
            </div>
          ) : (
            <div className="divide-y divide-[#121224]/12">
              {filteredAccounts.map((acc) => {
                const matchCount = countMatchesForAccount(acc);
                return (
                  <div
                    key={acc.id}
                    className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 hover:bg-[#EAE5D6]/40 transition-colors"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <SourceBadge source={acc.platform} />
                      <div className="min-w-0">
                        <p className="font-mono text-sm font-bold text-[#121224] truncate">
                          {acc.handle}
                        </p>
                        <p className="text-xs text-[#5B5A6E]">
                          {acc.category} · Diperbarui {acc.lastChecked}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {onInspectAccountFindings && (
                        <button
                          type="button"
                          onClick={() =>
                            onInspectAccountFindings(
                              acc.platform === 'Play Store' ? '' : acc.handle,
                              acc.platform !== 'Play Store'
                            )
                          }
                          className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-[#F4EFE2] hover:bg-[#EFE9DA] text-[#121224] border border-[#DFD7C5] transition-colors cursor-pointer"
                        >
                          <span>Lihat Temuan ({matchCount})</span>
                          <ArrowRight className="w-3 h-3 text-[#1A1AFF]" />
                        </button>
                      )}

                      <button
                        type="button"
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
                                  : 'Gagal memperbarui status target pantauan.'
                              );
                            } finally {
                              setBusyAccountId(null);
                            }
                          } else {
                            onUpdateAccounts(
                              accounts.map((a) =>
                                a.id === acc.id ? { ...a, active: !a.active } : a
                              )
                            );
                          }
                        }}
                        className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold border transition-colors cursor-pointer disabled:opacity-60 ${
                          acc.active
                            ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                            : 'bg-[#F4EFE2] text-[#5B5A6E] border-[#DFD7C5]'
                        }`}
                      >
                        {acc.active && <CheckCircle2 className="w-3 h-3" />}
                        <span>{acc.active ? 'Aktif Dipantau' : 'Dijeda'}</span>
                      </button>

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
                                  : 'Gagal menghapus target pantauan.'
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
                        className="p-2 rounded-xl text-[#5B5A6E] hover:text-rose-700 hover:bg-rose-50 transition-colors cursor-pointer disabled:opacity-60"
                      >
                        <Trash2 className="w-4 h-4" />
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
