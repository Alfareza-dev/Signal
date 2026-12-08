'use client';

import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  AtSign,
  CheckCircle2,
  Info,
  Plus,
  Radio,
  Search,
  Smartphone,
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
      ? 'Contoh Package ID Android: id.dana atau com.gojek.app'
      : platform === 'Jurnal (OpenAlex)'
      ? 'Contoh topik pantauan: digital payment UX'
      : 'Contoh handle akun resmi: @akun_produk';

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
            <div className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold uppercase tracking-wider text-[#1A1AFF]">
              <Radio className="w-3.5 h-3.5" />
              <span>Target Pantauan &amp; Deteksi Mention</span>
            </div>
            <h1 className="disp text-2xl font-bold tracking-tight text-[#121224]">
              Akun &amp; Kanal Pantauan
            </h1>
            <p className="text-xs text-[#5B5A6E] max-w-2xl leading-relaxed">
              Daftarkan akun media sosial atau Package ID Google Play Store. Worker akan menandai mention secara otomatis, menghitung ulang skor, dan memudahkan filter di Hasil Temuan.
            </p>
          </div>
          {onInspectAccountFindings && activeProjectName && (
            <button
              type="button"
              onClick={() => onInspectAccountFindings('', true)}
              className="inline-flex items-center gap-1.5 px-3.5 h-9 rounded-xl bg-[#1D28F2] hover:bg-[#1620C9] text-white shadow-sm text-xs font-semibold cursor-pointer transition-colors"
            >
              <AtSign className="w-3.5 h-3.5" />
              <span>Buka Mention di {activeProjectName}</span>
            </button>
          )}
        </div>

        {/* Penjelasan Cara Kerja Nyata (Menjawab fungsi halaman ini secara jelas) */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="rounded-2xl bg-[#FBF8F0] border border-[#D8D3C4] p-4 flex items-start gap-3">
            <div className="w-8 h-8 rounded-xl bg-[#EDEBFF] text-[#1A1AFF] flex items-center justify-center shrink-0">
              <AtSign className="w-4 h-4" />
            </div>
            <div className="space-y-0.5 text-xs">
              <p className="font-bold text-[#121224]">
                1. Auto-Boost Skor &amp; Koleksi Mention
              </p>
              <p className="text-[#5B5A6E] leading-relaxed">
                Setiap kutipan hasil scrape atau impor CSV yang menyebut handle
                aktif (misal{' '}
                <span className="font-mono text-[#121224]">@akun_produk</span>)
                otomatis mendapat poin <strong>Tag Langsung</strong> dan masuk ke
                filter <strong>Mention</strong> di Hasil Temuan.
              </p>
            </div>
          </div>

          <div className="rounded-2xl bg-[#FBF8F0] border border-[#D8D3C4] p-4 flex items-start gap-3">
            <div className="w-8 h-8 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
              <Smartphone className="w-4 h-4" />
            </div>
            <div className="space-y-0.5 text-xs">
              <p className="font-bold text-[#121224]">
                2. Pantau Tanpa Login Sosial
              </p>
              <p className="text-[#5B5A6E] leading-relaxed">
                Tanpa akun sosial yang login, worker tetap menarik data publik
                dari <strong>Play Store</strong> (Package ID seperti{' '}
                <span className="font-mono text-[#121224]">id.dana</span>) dan{' '}
                <strong>Jurnal (OpenAlex)</strong>, lalu menandai mention secara
                otomatis.
              </p>
            </div>
          </div>

          <div className="rounded-2xl bg-[#FBF8F0] border border-[#D8D3C4] p-4 flex items-start gap-3">
            <div className="w-8 h-8 rounded-xl bg-amber-50 text-amber-700 flex items-center justify-center shrink-0">
              <Radio className="w-4 h-4" />
            </div>
            <div className="space-y-0.5 text-xs">
              <p className="font-bold text-[#121224]">
                3. Kanal Sosial Butuh Sesi Login
              </p>
              <p className="text-[#5B5A6E] leading-relaxed">
                Instagram, X, TikTok, dan Threads menerapkan <em>login-wall</em>.
                Hubungkan <strong>Sesi Sosial</strong> (atau <em>Tempel Cookie</em>)
                di <strong>Pengaturan</strong> agar worker dapat menarik kiriman
                langsung dari kanal tersebut.
              </p>
            </div>
          </div>
        </div>

        {/* Form Tambah Pantauan */}
        <form
          onSubmit={handleAdd}
          className="rounded-xl bg-[#FCFBF7] border border-[#DFD7C5] shadow-[0_2px_10px_rgba(18,18,36,0.04)] p-5 sm:p-6 space-y-4"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="disp text-base font-bold text-[#121224]">
              Tambah Target Pantauan Baru
            </h2>
            <span className="inline-flex items-center gap-1 text-[11px] text-[#5B5A6E]">
              <Info className="w-3.5 h-3.5" />
              Tersimpan ke database workspace
            </span>
          </div>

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
                  ? 'Package ID Aplikasi Android'
                  : platform === 'Jurnal (OpenAlex)'
                  ? 'Topik / Kata Kunci Jurnal'
                  : 'Username / Handle Akun'}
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
                  Label Kategori
                </label>
                {isCustomCategory && (
                  <button
                    type="button"
                    onClick={() => {
                      setIsCustomCategory(false);
                      setCustomCategory('');
                    }}
                    className="text-[11px] font-semibold text-[#1A1AFF] hover:underline cursor-pointer"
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
        </form>

        {/* Daftar Target Aktif */}
        <section className="rounded-xl bg-[#FCFBF7] border border-[#DFD7C5] shadow-[0_2px_10px_rgba(18,18,36,0.04)] overflow-hidden">
          <div className="px-5 py-4 border-b border-[#DFD7C5] space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <h2 className="disp text-sm font-bold text-[#121224]">
                  Daftar Target Terpantau ({filteredAccounts.length}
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
              Belum ada akun atau ID aplikasi yang dipantau. Tambahkan melalui
              form di atas.
            </div>
          ) : filteredAccounts.length === 0 ? (
            <div className="px-6 py-10 text-center text-xs text-[#5B5A6E]">
              Tidak ada target pantauan yang cocok dengan filter kategori atau pencarian.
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
                        onClick={() => {
                          if (onToggleAccountApi) {
                            onToggleAccountApi(acc.id, !acc.active);
                          } else {
                            onUpdateAccounts(
                              accounts.map((a) =>
                                a.id === acc.id ? { ...a, active: !a.active } : a
                              )
                            );
                          }
                        }}
                        className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold border transition-colors cursor-pointer ${
                          acc.active
                            ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                            : 'bg-zinc-100 text-[#5B5A6E] border-zinc-300'
                        }`}
                      >
                        {acc.active && <CheckCircle2 className="w-3 h-3" />}
                        <span>{acc.active ? 'Aktif Dipantau' : 'Dijeda'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          if (onDeleteAccountApi) {
                            onDeleteAccountApi(acc.id);
                          } else {
                            onUpdateAccounts(
                              accounts.filter((a) => a.id !== acc.id)
                            );
                          }
                        }}
                        title={`Hapus ${acc.handle}`}
                        className="p-2 rounded-xl text-[#5B5A6E] hover:text-rose-700 hover:bg-rose-50 transition-colors cursor-pointer"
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
