'use client';

import React, { useState } from 'react';
import {
  AtSign,
  CheckCircle2,
  Info,
  Plus,
  Radio,
  Smartphone,
  Trash2,
} from 'lucide-react';
import { MonitoredAccount, SourcePlatform } from '@/types/problemhub';
import { SourceBadge } from './SourceBadge';

interface MonitoredAccountsViewProps {
  accounts: MonitoredAccount[];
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
  onUpdateAccounts,
  onAddAccountApi,
  onToggleAccountApi,
  onDeleteAccountApi,
}: MonitoredAccountsViewProps) {
  const [handle, setHandle] = useState('');
  const [platform, setPlatform] = useState<SourcePlatform>('Play Store');
  const [category, setCategory] = useState('Produk Sendiri');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const placeholderByPlatform =
    platform === 'Play Store'
      ? 'Contoh Package ID Android: id.dana atau com.gojek.app'
      : platform === 'Jurnal (OpenAlex)'
      ? 'Contoh topik pantauan: digital payment UX'
      : 'Contoh handle akun resmi: @signal_pay';

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = handle.trim();
    if (!raw) return;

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
          category: category.trim() || 'Produk Sendiri',
        });
        setHandle('');
      } finally {
        setIsSubmitting(false);
      }
      return;
    }

    const newAcc: MonitoredAccount = {
      id: `acc-${Date.now()}`,
      handle: normalizedHandle,
      platform,
      category: category.trim() || 'Produk Sendiri',
      active: true,
      lastChecked: new Date().toISOString().slice(0, 10),
    };
    onUpdateAccounts([newAcc, ...accounts]);
    setHandle('');
  };

  return (
    <div className="h-full overflow-y-auto bg-[#F4EFE2] px-6 py-6">
      <div className="max-w-5xl mx-auto space-y-6 pb-10">
        {/* Header */}
        <div className="pb-4 border-b-[1.5px] border-[#121224] space-y-1">
          <div className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold uppercase tracking-wider text-[#1A1AFF]">
            <Radio className="w-3.5 h-3.5" />
            <span>Target Pantauan &amp; Deteksi Mention</span>
          </div>
          <h1 className="disp text-2xl font-bold tracking-tight text-[#121224]">
            Akun &amp; Kanal Pantauan
          </h1>
          <p className="text-xs text-[#5B5A6E] max-w-2xl leading-relaxed">
            Daftarkan akun media sosial brand atau Package ID aplikasi Google Play
            Anda agar worker scraper dan mesin penilaian mengenali mention langsung
            secara otomatis.
          </p>
        </div>

        {/* Penjelasan Cara Kerja Nyata (Menjawab fungsi halaman ini secara jelas) */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="rounded-2xl bg-[#FBF8F0] border border-[#D8D3C4] p-4 flex items-start gap-3">
            <div className="w-8 h-8 rounded-xl bg-[#EDEBFF] text-[#1A1AFF] flex items-center justify-center shrink-0">
              <AtSign className="w-4 h-4" />
            </div>
            <div className="space-y-0.5 text-xs">
              <p className="font-bold text-[#121224]">
                1. Auto-Boost Skor &amp; Koleksi Mention
              </p>
              <p className="text-[#5B5A6E] leading-relaxed">
                Setiap kutipan hasil scrape yang menyebut handle aktif (misal{' '}
                <span className="font-mono text-[#121224]">@signal_pay</span>)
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
                2. Target Langsung App ID Google Play Store
              </p>
              <p className="text-[#5B5A6E] leading-relaxed">
                Jika Anda menambahkan Package ID Android (contoh{' '}
                <span className="font-mono text-[#121224]">id.dana</span> atau{' '}
                <span className="font-mono text-[#121224]">com.gojek.app</span>)
                pada platform <strong>Play Store</strong>, scraper otomatis
                menarik ulasan nyata terbaru dari aplikasi tersebut.
              </p>
            </div>
          </div>
        </div>

        {/* Form Tambah Pantauan */}
        <form
          onSubmit={handleAdd}
          className="rounded-[18px] bg-[#FBF8F0] border-[1.5px] border-[#121224] shadow-[4px_4px_0_#121224] p-5 sm:p-6 space-y-4"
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
                className="w-full h-10 bg-white border-[1.5px] border-[#121224] rounded-xl px-3 text-xs font-medium text-[#121224] focus:outline-none focus:border-[#1A1AFF]"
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
                className="w-full h-10 bg-white border-[1.5px] border-[#121224] rounded-xl px-3.5 text-xs text-[#121224] placeholder:text-[#6E6C80] focus:outline-none focus:border-[#1A1AFF]"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-[#121224]">
                Label Kategori
              </label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full h-10 bg-white border-[1.5px] border-[#121224] rounded-xl px-3 text-xs font-medium text-[#121224] focus:outline-none focus:border-[#1A1AFF]"
              >
                <option value="Produk Sendiri">Produk Sendiri</option>
                <option value="Akun Support Resmi">Akun Support Resmi</option>
                <option value="Kompetitor Utama">Kompetitor Utama</option>
                <option value="Topik Industri">Topik Industri</option>
              </select>
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              className="h-10 px-4 rounded-xl bg-[#1A1AFF] hover:bg-[#0F0FD6] border-[1.5px] border-[#121224] text-[#FBF8F0] text-xs font-semibold inline-flex items-center justify-center gap-1.5 shadow-[3px_3px_0_#121224] transition-colors cursor-pointer disabled:opacity-60"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{isSubmitting ? 'Menyimpan...' : 'Tambah'}</span>
            </button>
          </div>
        </form>

        {/* Daftar Target Aktif */}
        <section className="rounded-[18px] bg-[#FBF8F0] border-[1.5px] border-[#121224] shadow-[4px_4px_0_#121224] overflow-hidden">
          <div className="px-5 py-4 border-b-[1.5px] border-[#121224] flex items-center justify-between">
            <h2 className="disp text-sm font-bold text-[#121224]">
              Daftar Target Terpantau ({accounts.length})
            </h2>
            <span className="font-mono text-[11px] text-[#5B5A6E]">
              {accounts.filter((a) => a.active).length} aktif
            </span>
          </div>

          {accounts.length === 0 ? (
            <div className="px-6 py-10 text-center text-xs text-[#5B5A6E]">
              Belum ada akun atau ID aplikasi yang dipantau. Tambahkan melalui
              form di atas.
            </div>
          ) : (
            <div className="divide-y divide-[#121224]/12">
              {accounts.map((acc) => (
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

                  <div className="flex items-center gap-2 shrink-0">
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
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
