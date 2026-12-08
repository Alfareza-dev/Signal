'use client';

import React, { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import {
  ArrowRight,
  FileEdit,
  ListChecks,
  Plus,
  Trash2,
} from 'lucide-react';
import {
  MoscowCategory,
  MoscowItem,
  ResearchVersion,
} from '@/types/problemhub';
import { getEffectiveMoscowItems } from '@/lib/workspaceDefaults';
import { Button } from '@/components/ui';

interface MoscowFinalTabProps {
  version: ResearchVersion;
  onUpdateMoscowItems: (items: MoscowItem[]) => void;
  onAddItemApi?: (payload: {
    title: string;
    category: MoscowCategory;
  }) => Promise<void>;
  onMoveItemApi?: (id: string, category: MoscowCategory) => Promise<void>;
  onDeleteItemApi?: (id: string) => Promise<void>;
  onUpdateResearchNotes: (notes: string) => void;
  onGoToResume: () => void;
}

const MOSCOW_COLUMNS: {
  category: MoscowCategory;
  title: string;
  subtitle: string;
  bgCls: string;
  badgeCls: string;
}[] = [
  {
    category: 'Must-Have',
    title: 'Must-Have',
    subtitle: 'Wajib rilis sprint ini',
    bgCls: 'bg-rose-50/75 border-rose-200',
    badgeCls: 'bg-rose-600 text-white',
  },
  {
    category: 'Should-Have',
    title: 'Should-Have',
    subtitle: 'Sebaiknya ada berikutnya',
    bgCls: 'bg-amber-50/75 border-amber-200',
    badgeCls: 'bg-[#E9B949] text-white',
  },
  {
    category: 'Could-Have',
    title: 'Could-Have (Nice-to-Have)',
    subtitle: 'Nilai tambah bila sempat',
    bgCls: 'bg-[#EFE9DA]/60 border-[#DFD7C5]',
    badgeCls: 'bg-[#EFE9DA] text-[#4A4754] border border-[#DFD7C5]',
  },
  {
    category: "Won't-Have",
    title: "Won't-Have",
    subtitle: 'Ditunda di luar cakupan',
    bgCls: 'bg-stone-50 border-stone-200',
    badgeCls: 'bg-stone-600 text-white',
  },
];

export function MoscowFinalTab({
  version,
  onUpdateMoscowItems,
  onAddItemApi,
  onMoveItemApi,
  onDeleteItemApi,
  onUpdateResearchNotes,
  onGoToResume,
}: MoscowFinalTabProps) {
  const [addingCol, setAddingCol] = useState<MoscowCategory | null>(null);
  const [draftTitle, setDraftTitle] = useState('');
  const [movedItemId, setMovedItemId] = useState<string | null>(null);

  const moscowItems = useMemo(
    () => getEffectiveMoscowItems(version),
    [version]
  );
  const researchNotes = version.researchNotes || '';

  const handleAddItem = async (category: MoscowCategory) => {
    if (!draftTitle.trim()) return;
    const title = draftTitle.trim();
    setDraftTitle('');
    setAddingCol(null);

    if (onAddItemApi) {
      await onAddItemApi({ title, category });
      return;
    }

    const newItem: MoscowItem = {
      id: `msc-${Date.now()}`,
      title,
      sourceType: 'Manual',
      category,
    };
    onUpdateMoscowItems([newItem, ...moscowItems]);
  };

  const handleMoveItem = (id: string, category: MoscowCategory) => {
    onUpdateMoscowItems(
      moscowItems.map((item) =>
        item.id === id ? { ...item, category } : item
      )
    );
    void onMoveItemApi?.(id, category);
    setMovedItemId(id);
    setTimeout(() => {
      setMovedItemId((prev) => (prev === id ? null : prev));
    }, 700);
  };

  const handleDeleteItem = (id: string) => {
    onUpdateMoscowItems(moscowItems.filter((item) => item.id !== id));
    void onDeleteItemApi?.(id);
  };

  return (
    <div className="h-full overflow-y-auto bg-[#F4EFE2] print:bg-[#FBF8F0] print:overflow-visible animate-fade-slide">
      <div className="max-w-6xl mx-auto p-6 space-y-6 print:p-0 print:space-y-5">
        {/* Screen Header + Single Flow CTA */}
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#DFD7C5]">
          <div>
            <h2 className="text-lg font-bold tracking-[-0.02em] text-[#121224]">
              Prioritas MoSCoW
            </h2>
            <p className="text-xs text-[#5B5A6E] mt-0.5">
              Otomatis menarik poin Akurat, Diedit, &amp; Manual dari Human Talk sebelum dirangkum di Resume.
            </p>
          </div>

          <Button
            variant="primary"
            trailingIcon={<ArrowRight className="w-3.5 h-3.5" />}
            onClick={onGoToResume}
          >
            Lihat Resume Akhir
          </Button>
        </div>

        {/* 4-Column MoSCoW Board */}
        <section className="space-y-3 print-avoid-break">
          <h3 className="text-xs font-bold uppercase tracking-wider text-[#5B5A6E]">
            Papan Prioritas MoSCoW ({moscowItems.length} Item)
          </h3>

          {moscowItems.length === 0 && (
            <div className="p-4 rounded-xl border border-[#DFD7C5] bg-[#FCFBF7] text-xs text-[#5B5A6E] flex flex-wrap items-center justify-between gap-2">
              <span>
                Belum ada item prioritas pada versi ini. Lakukan sintesis di AI Synthesis, validasi di Human Talk, atau klik Tambah Item di kolom mana saja.
              </span>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3.5 print:grid-cols-2">
            {MOSCOW_COLUMNS.map((col) => {
              const colItems = moscowItems.filter(
                (m) => m.category === col.category
              );
              const isAdding = addingCol === col.category;

              return (
                <div
                  key={col.category}
                  className={`rounded-xl border p-4 space-y-3 ${col.bgCls}`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span
                        className={`inline-block px-2.5 py-0.5 rounded-full text-[11px] font-bold ${col.badgeCls}`}
                      >
                        {col.title}
                      </span>
                      <p className="text-[10.5px] text-[#5B5A6E] mt-1">
                        {col.subtitle}
                      </p>
                    </div>
                    <span className="text-xs font-extrabold text-[#121224] tabular-nums">
                      {colItems.length}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setAddingCol(isAdding ? null : col.category);
                      setDraftTitle('');
                    }}
                    className="w-full inline-flex items-center justify-center gap-1.5 py-1.5 rounded-lg bg-[#FCFBF7] hover:bg-[#F4EFE2] border border-[#DFD7C5] text-[11px] font-semibold text-[#121224] cursor-pointer print:hidden"
                  >
                    <Plus className="w-3 h-3 text-[#121224]" />
                    <span>Tambah Item</span>
                  </button>

                  {isAdding && (
                    <div className="p-2.5 rounded-xl bg-[#FCFBF7] border border-[#DFD7C5] space-y-2 print:hidden">
                      <input
                        type="text"
                        autoFocus
                        value={draftTitle}
                        onChange={(e) => setDraftTitle(e.target.value)}
                        placeholder={`Item ${col.category}...`}
                        className="w-full px-2.5 py-1.5 rounded-xl bg-[#FCFBF7] border border-[#D5CCB8] text-xs focus:border-[#1D28F2] focus:outline-none"
                      />
                      <div className="flex justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => setAddingCol(null)}
                          className="px-2 py-1 text-[11px] text-[#5B5A6E] cursor-pointer"
                        >
                          Batal
                        </button>
                        <button
                          type="button"
                          onClick={() => handleAddItem(col.category)}
                          className="px-3 py-1 rounded-lg bg-[#1A1AFF] text-white text-[11px] font-bold cursor-pointer"
                        >
                          Simpan
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="space-y-2">
                    {colItems.length === 0 ? (
                      <p className="text-[11px] text-[#5B5A6E] italic text-center py-4">
                        Belum ada item
                      </p>
                    ) : (
                      colItems.map((item) => (
                        <motion.div
                          key={item.id}
                          layout
                          transition={{
                            type: 'spring',
                            stiffness: 380,
                            damping: 32,
                          }}
                          className={`p-3 rounded-xl bg-[#FCFBF7] border border-[#DFD7C5] shadow-2xs space-y-2 transition-shadow ${
                            movedItemId === item.id
                              ? 'ring-2 ring-[#1A1AFF]/35'
                              : ''
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <p className="text-xs font-bold text-[#121224] leading-snug">
                              {item.title}
                            </p>
                            <button
                              type="button"
                              onClick={() => handleDeleteItem(item.id)}
                              className="text-[#5B5A6E] hover:text-rose-600 cursor-pointer shrink-0 print:hidden"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                          {item.notes && (
                            <p className="text-[10.5px] text-[#5B5A6E]">
                              {item.notes}
                            </p>
                          )}
                          {item.decisionNote && (
                            <p className="text-[10.5px] text-[#121224] bg-[#F4EFE2] border-l-2 border-[#1A1AFF] px-2 py-1 rounded-r-md">
                              Keputusan: {item.decisionNote}
                            </p>
                          )}
                          <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-[#DFD7C5] print:hidden">
                            <span className="text-[10px] font-bold text-[#5B5A6E]">
                              {item.sourceType}
                            </span>
                            <select
                              value={item.category}
                              onChange={(e) =>
                                handleMoveItem(
                                  item.id,
                                  e.target.value as MoscowCategory
                                )
                              }
                              className="px-2 py-0.5 rounded-lg border border-[#D5CCB8] bg-[#F4EFE2] text-[10.5px] font-semibold text-[#121224] cursor-pointer"
                            >
                              {MOSCOW_COLUMNS.map((c) => (
                                <option key={c.category} value={c.category}>
                                  → {c.category}
                                </option>
                              ))}
                            </select>
                          </div>
                        </motion.div>
                      ))
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Catatan Riset (Notes) */}
        <section className="rounded-xl border border-[#DFD7C5] bg-[#FCFBF7] p-5 space-y-2.5 print-avoid-break">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#5B5A6E] flex items-center gap-1.5">
              <FileEdit className="w-3.5 h-3.5 text-[#121224]" />
              Catatan Riset (Research Notes) · {version.label}
            </h3>
            <span className="text-[11px] text-[#5B5A6E] print:hidden">
              Tersimpan otomatis per versi
            </span>
          </div>
          <textarea
            rows={4}
            value={researchNotes}
            onChange={(e) => onUpdateResearchNotes(e.target.value)}
            placeholder="Tulis catatan keputusan produk, kesimpulan rapat, atau hal yang perlu dipantau pada versi berikutnya..."
            className="w-full rounded-xl border border-[#D5CCB8] bg-[#FCFBF7] p-3.5 text-xs text-[#121224] leading-relaxed focus:outline-none focus:border-[#1D28F2] focus:ring-2 focus:ring-[#1D28F2]/15"
          />
        </section>
      </div>
    </div>
  );
}
