'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  AlertTriangle,
  ArrowRight,
  FileEdit,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react';
import {
  AiExecutionOverrideMode,
  MoscowCategory,
  MoscowEffortLevel,
  MoscowImpactLevel,
  MoscowItem,
  ResearchVersion,
  WorkspaceSettings,
} from '@/types/problemhub';
import {
  getEffectiveMoscowItems,
  normalizeMoscowSourceType,
} from '@/lib/workspaceDefaults';
import { AiActionControl } from './AiActionControl';
import { Button, Dialog, InfoTooltip } from '@/components/ui';

interface MoscowFinalTabProps {
  version: ResearchVersion;
  settings?: WorkspaceSettings;
  aiMode?: AiExecutionOverrideMode;
  onAiModeChange?: (mode: AiExecutionOverrideMode) => void;
  isGeneratingAi?: boolean;
  onGenerateAi?: (mode: AiExecutionOverrideMode) => Promise<void>;
  onOpenSettings?: () => void;
  onUpdateMoscowItems: (items: MoscowItem[]) => void;
  onAddItemApi?: (payload: {
    title: string;
    notes: string;
    category: MoscowCategory;
  }) => Promise<void>;
  onUpdateItemApi?: (id: string, payload: MoscowItemPatch) => Promise<void>;
  onDeleteItemApi?: (id: string) => Promise<void>;
  onUpdateResearchNotes: (notes: string) => void;
  onGoToResume: () => void;
}

interface MoscowItemPatch {
  title?: string;
  notes?: string;
  category?: MoscowCategory;
  impactLevel?: MoscowImpactLevel | null;
  effortLevel?: MoscowEffortLevel | null;
}

const TITLE_MAX = 240;
const NOTES_MAX = 3000;

function autoGrow(el: HTMLTextAreaElement | null, maxPx = 520) {
  if (!el) return;
  el.style.height = 'auto';
  el.style.height = `${Math.min(el.scrollHeight + 2, maxPx)}px`;
  el.style.overflowY = el.scrollHeight + 2 > maxPx ? 'auto' : 'hidden';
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
    subtitle: 'Harus dikerjakan pada rilis ini',
    bgCls: 'bg-rose-50/75 border-rose-200',
    badgeCls: 'bg-rose-600 text-white',
  },
  {
    category: 'Should-Have',
    title: 'Should-Have',
    subtitle: 'Dikerjakan setelah prioritas wajib selesai',
    bgCls: 'bg-amber-50/75 border-amber-200',
    badgeCls: 'bg-[#E9B949] text-white',
  },
  {
    category: 'Could-Have',
    title: 'Could-Have',
    subtitle: 'Nilai tambah bila waktu masih cukup',
    bgCls: 'bg-[#EFE9DA]/60 border-[#DFD7C5]',
    badgeCls: 'bg-[#EFE9DA] text-[#4A4754] border border-[#DFD7C5]',
  },
  {
    category: "Won't-Have",
    title: "Won't-Have",
    subtitle: 'Belum masuk rencana rilis saat ini',
    bgCls: 'bg-stone-50 border-stone-200',
    badgeCls: 'bg-stone-600 text-white',
  },
];

export function MoscowFinalTab({
  version,
  settings,
  aiMode = 'local',
  onAiModeChange,
  isGeneratingAi = false,
  onGenerateAi,
  onOpenSettings,
  onUpdateMoscowItems,
  onAddItemApi,
  onUpdateItemApi,
  onDeleteItemApi,
  onUpdateResearchNotes,
  onGoToResume,
}: MoscowFinalTabProps) {
  const [addingCol, setAddingCol] = useState<MoscowCategory | null>(null);
  const [draftTitle, setDraftTitle] = useState('');
  const [draftNotes, setDraftNotes] = useState('');
  const [movedItemId, setMovedItemId] = useState<string | null>(null);
  const [isAdding, setIsAdding] = useState(false);
  const [boardError, setBoardError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [isSavingEdit, setIsSavingEdit] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<MoscowItem | null>(null);

  const moscowItems = useMemo(
    () => getEffectiveMoscowItems(version),
    [version]
  );
  const researchNotes = version.researchNotes || '';
  const [notesDraft, setNotesDraft] = useState(researchNotes);
  const notesDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastSavedNotesRef = useRef(researchNotes);
  const notesDraftRef = useRef(researchNotes);
  const onUpdateNotesRef = useRef(onUpdateResearchNotes);
  const notesAreaRef = useRef<HTMLTextAreaElement>(null);
  onUpdateNotesRef.current = onUpdateResearchNotes;

  const notesVersionRef = useRef(version.id);

  useEffect(() => {
    if (notesVersionRef.current !== version.id) {
      // Version switched: a pending save would land on the wrong version, so drop it.
      notesVersionRef.current = version.id;
      if (notesDebounceRef.current) {
        clearTimeout(notesDebounceRef.current);
        notesDebounceRef.current = null;
      }
      setNotesDraft(researchNotes);
      notesDraftRef.current = researchNotes;
      lastSavedNotesRef.current = researchNotes;
      return;
    }
    // Ignore echoes of our own save while the user is still typing.
    if (researchNotes === notesDraftRef.current) {
      lastSavedNotesRef.current = researchNotes;
      return;
    }
    if (notesDebounceRef.current) return;
    setNotesDraft(researchNotes);
    notesDraftRef.current = researchNotes;
    lastSavedNotesRef.current = researchNotes;
  }, [version.id, researchNotes]);

  useEffect(() => {
    autoGrow(notesAreaRef.current);
  }, [notesDraft]);

  useEffect(() => {
    return () => {
      // Flush pending edits on unmount (tab switch) instead of dropping them.
      if (notesDebounceRef.current) {
        clearTimeout(notesDebounceRef.current);
        notesDebounceRef.current = null;
        if (notesDraftRef.current !== lastSavedNotesRef.current) {
          onUpdateNotesRef.current(notesDraftRef.current);
        }
      }
    };
  }, []);

  const handleNotesChange = (val: string) => {
    setNotesDraft(val);
    notesDraftRef.current = val;
    if (notesDebounceRef.current) clearTimeout(notesDebounceRef.current);
    notesDebounceRef.current = setTimeout(() => {
      notesDebounceRef.current = null;
      if (val !== lastSavedNotesRef.current) {
        lastSavedNotesRef.current = val;
        onUpdateNotesRef.current(val);
      }
    }, 450);
  };

  const flushNotesNow = () => {
    if (notesDebounceRef.current) {
      clearTimeout(notesDebounceRef.current);
      notesDebounceRef.current = null;
    }
    if (notesDraftRef.current !== lastSavedNotesRef.current) {
      lastSavedNotesRef.current = notesDraftRef.current;
      onUpdateNotesRef.current(notesDraftRef.current);
    }
  };

  const closeAddForm = () => {
    setAddingCol(null);
    setDraftTitle('');
    setDraftNotes('');
  };

  const canSubmitDraft =
    draftTitle.trim().length > 0 && draftNotes.trim().length > 0 && !isAdding;

  const handleAddItem = async (category: MoscowCategory) => {
    if (!canSubmitDraft) return;
    const title = draftTitle.trim();
    const notes = draftNotes.trim();
    setBoardError(null);

    if (onAddItemApi) {
      setIsAdding(true);
      try {
        await onAddItemApi({ title, notes, category });
        closeAddForm();
      } catch (err) {
        setBoardError(
          err instanceof Error
            ? err.message
            : 'Gagal menambahkan poin prioritas.'
        );
      } finally {
        setIsAdding(false);
      }
      return;
    }

    closeAddForm();
    const newItem: MoscowItem = {
      id: `msc-${Date.now()}`,
      title,
      notes,
      sourceType: 'Manual',
      category,
      validationStatus: 'manual',
      evidenceIds: [],
      evidenceCount: 0,
    };
    onUpdateMoscowItems([newItem, ...moscowItems]);
  };

  const applyPatch = (id: string, payload: MoscowItemPatch) =>
    moscowItems.map((item) =>
      item.id === id
        ? {
            ...item,
            title: payload.title ?? item.title,
            notes: payload.notes === undefined ? item.notes : payload.notes,
            category: payload.category ?? item.category,
            impactLevel:
              payload.impactLevel === undefined
                ? item.impactLevel
                : payload.impactLevel || undefined,
            effortLevel:
              payload.effortLevel === undefined
                ? item.effortLevel
                : payload.effortLevel || undefined,
          }
        : item
    );

  const handleUpdateItem = (id: string, payload: MoscowItemPatch) => {
    const prevItems = moscowItems;
    setBoardError(null);
    onUpdateMoscowItems(applyPatch(id, payload));
    if (onUpdateItemApi) {
      void onUpdateItemApi(id, payload).catch((err) => {
        onUpdateMoscowItems(prevItems);
        setBoardError(
          err instanceof Error
            ? err.message
            : 'Gagal memperbarui poin prioritas.'
        );
      });
    }
    if (payload.category) {
      setMovedItemId(id);
      setTimeout(() => {
        setMovedItemId((prev) => (prev === id ? null : prev));
      }, 700);
    }
  };

  const startEdit = (item: MoscowItem) => {
    setEditingId(item.id);
    setEditTitle(item.title);
    setEditNotes(item.notes || '');
    setBoardError(null);
  };

  const cancelEdit = () => {
    setEditingId(null);
    setEditTitle('');
    setEditNotes('');
  };

  const handleSaveEdit = async (item: MoscowItem) => {
    const title = editTitle.trim();
    const notes = editNotes.trim();
    if (!title || !notes || isSavingEdit) return;
    if (title === item.title && notes === (item.notes || '').trim()) {
      cancelEdit();
      return;
    }
    const payload: MoscowItemPatch = { title, notes };
    const prevItems = moscowItems;
    setBoardError(null);
    onUpdateMoscowItems(applyPatch(item.id, payload));
    if (!onUpdateItemApi) {
      cancelEdit();
      return;
    }
    setIsSavingEdit(true);
    try {
      await onUpdateItemApi(item.id, payload);
      cancelEdit();
    } catch (err) {
      onUpdateMoscowItems(prevItems);
      setBoardError(
        err instanceof Error ? err.message : 'Gagal menyimpan perubahan poin.'
      );
    } finally {
      setIsSavingEdit(false);
    }
  };

  const handleDeleteItem = (id: string) => {
    const prevItems = moscowItems;
    setBoardError(null);
    if (editingId === id) cancelEdit();
    onUpdateMoscowItems(moscowItems.filter((item) => item.id !== id));
    if (onDeleteItemApi) {
      void onDeleteItemApi(id).catch((err) => {
        onUpdateMoscowItems(prevItems);
        setBoardError(
          err instanceof Error
            ? err.message
            : 'Gagal menghapus poin prioritas.'
        );
      });
    }
  };

  return (
    <div className="h-full overflow-y-auto bg-[#F4EFE2] print:bg-[#FBF8F0] print:overflow-visible animate-fade-slide">
      <div className="max-w-6xl mx-auto p-6 space-y-6 print:p-0 print:space-y-5">
        {/* Screen Header + Single Flow CTA */}
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#DFD7C5]">
          <div>
            <h2 className="text-lg font-bold tracking-[-0.02em] text-[#121224] inline-flex items-center gap-1.5">
              <span>Prioritas MoSCoW</span>
              <InfoTooltip
                text="Urutkan prioritas pengerjaan: Must-Have (wajib segera), Should-Have (penting berikutnya), Could-Have (opsional), hingga Won't-Have (ditunda dulu)"
                position="bottom"
              />
            </h2>
            <p className="text-xs text-[#5B5A6E] mt-0.5">
              Otomatis terisi dari AI Synthesis dan poin valid di Human Talk sebelum dirangkum ke Resume.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {onGenerateAi && (
              <AiActionControl
                settings={settings}
                mode={aiMode}
                onModeChange={onAiModeChange}
                onExecute={onGenerateAi}
                onOpenSettings={onOpenSettings}
                buttonLabel="Generate / Perbarui"
                loadingLabel="Memperbarui…"
                isLoading={isGeneratingAi}
                size="sm"
                variant="secondary"
              />
            )}
            <Button
              variant="primary"
              trailingIcon={<ArrowRight className="w-3.5 h-3.5" />}
              onClick={onGoToResume}
            >
              Lihat Resume
            </Button>
          </div>
        </div>

        {/* 4-Column Priority Board */}
        <section className="rounded-xl border border-[#DFD7C5] bg-[#FCFBF7] p-5 space-y-4 print:border-0 print:p-0">
          <h3 className="text-xs font-bold uppercase tracking-wider text-[#5B5A6E]">
            Papan Prioritas MoSCoW ({moscowItems.length} Poin)
          </h3>

          {boardError && (
            <div className="p-3 rounded-xl border border-rose-200 bg-rose-50 text-xs text-rose-800 flex items-center gap-2 print:hidden">
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
              <span>{boardError}</span>
            </div>
          )}

          {moscowItems.length === 0 && (
            <div className="p-4 rounded-xl border border-[#DFD7C5] bg-[#FCFBF7] text-xs text-[#5B5A6E] flex flex-wrap items-center justify-between gap-2">
              <span>
                Belum ada poin prioritas. Jalankan sintesis otomatis di AI Synthesis atau tambah langsung di salah satu kolom.
              </span>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3.5 print:grid-cols-2">
            {MOSCOW_COLUMNS.map((col) => {
              const colItems = moscowItems.filter(
                (m) => m.category === col.category
              );
              const isAddingCol = addingCol === col.category;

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
                    aria-expanded={isAddingCol}
                    disabled={isAdding}
                    onClick={() => {
                      if (isAddingCol) {
                        closeAddForm();
                        return;
                      }
                      setAddingCol(col.category);
                      setDraftTitle('');
                      setDraftNotes('');
                    }}
                    className="w-full inline-flex items-center justify-center gap-1.5 py-1.5 rounded-lg bg-[#FCFBF7] hover:bg-[#F4EFE2] border border-[#DFD7C5] text-[11px] font-semibold text-[#121224] cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed print:hidden"
                  >
                    <Plus
                      className={`w-3 h-3 text-[#121224] transition-transform ${
                        isAddingCol ? 'rotate-45' : ''
                      }`}
                    />
                    <span>{isAddingCol ? 'Tutup Form' : 'Tambah Poin'}</span>
                  </button>

                  {isAddingCol && (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        void handleAddItem(col.category);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') {
                          e.preventDefault();
                          closeAddForm();
                        }
                      }}
                      className="p-2.5 rounded-xl bg-[#FCFBF7] border border-[#DFD7C5] space-y-2 print:hidden"
                    >
                      <label className="block space-y-1">
                        <span className="text-[10.5px] font-semibold text-[#4A4754]">
                          Judul poin
                        </span>
                        <input
                          type="text"
                          autoFocus
                          required
                          maxLength={TITLE_MAX}
                          value={draftTitle}
                          onChange={(e) => setDraftTitle(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              const next = e.currentTarget.form?.querySelector('textarea');
                              next?.focus();
                            }
                          }}
                          placeholder="Contoh: Pengingat sesi fokus harian"
                          className="w-full px-2.5 py-1.5 rounded-lg bg-[#FCFBF7] border border-[#D5CCB8] text-xs focus:border-[#1D28F2] focus:outline-none"
                        />
                      </label>
                      <label className="block space-y-1">
                        <span className="text-[10.5px] font-semibold text-[#4A4754]">
                          Deskripsi / alasan
                        </span>
                        <textarea
                          required
                          rows={3}
                          maxLength={NOTES_MAX}
                          value={draftNotes}
                          onChange={(e) => {
                            setDraftNotes(e.target.value);
                            autoGrow(e.currentTarget, 220);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                              e.preventDefault();
                              void handleAddItem(col.category);
                            }
                          }}
                          placeholder="Masalah apa yang diselesaikan dan kenapa masuk prioritas ini?"
                          className="w-full px-2.5 py-1.5 rounded-lg bg-[#FCFBF7] border border-[#D5CCB8] text-xs leading-relaxed resize-none focus:border-[#1D28F2] focus:outline-none"
                        />
                      </label>
                      <p className="text-[10px] leading-snug text-[#5B5A6E]">
                        {!draftTitle.trim() || !draftNotes.trim()
                          ? 'Judul dan deskripsi wajib diisi.'
                          : 'Ctrl/⌘ + Enter untuk simpan.'}
                      </p>
                      <div className="flex items-center justify-end gap-1.5">
                        <div className="flex gap-1.5">
                          <button
                            type="button"
                            onClick={closeAddForm}
                            className="px-2 py-1 text-[11px] text-[#5B5A6E] cursor-pointer"
                          >
                            Batal
                          </button>
                          <button
                            type="submit"
                            disabled={!canSubmitDraft}
                            className="px-3 py-1 rounded-lg bg-[#1A1AFF] text-white text-[11px] font-bold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                          >
                            {isAdding ? 'Menyimpan...' : 'Simpan'}
                          </button>
                        </div>
                      </div>
                    </form>
                  )}

                  <div className="space-y-2">
                    {colItems.length === 0 ? (
                      <p className="text-[11px] text-[#5B5A6E] italic text-center py-4">
                        Belum ada poin
                      </p>
                    ) : (
                      colItems.map((item) => {
                        const sourceLabel = (() => {
                          const norm = normalizeMoscowSourceType(
                            item.sourceType,
                            item.sourcePointId
                          );
                          return norm === 'Manual' ? 'Input Manual' : norm;
                        })();
                        const isPendingValidation =
                          item.validationStatus === 'pending';
                        const isQuickWin =
                          item.impactLevel === 'High' &&
                          item.effortLevel === 'Small';
                        const evidenceCount = item.evidenceCount ?? 0;

                        return (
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
                            {(isPendingValidation || isQuickWin) && (
                              <div className="flex flex-wrap items-center gap-1.5">
                                {isPendingValidation && (
                                  <span className="px-2 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-[10px] font-semibold text-amber-800">
                                    Perlu Validasi
                                  </span>
                                )}
                                {isQuickWin && (
                                  <span className="px-2 py-0.5 rounded-full bg-[#EEF0FF] border border-[#CFD6FF] text-[10px] font-semibold text-[#1D28F2]">
                                    Quick Win
                                  </span>
                                )}
                              </div>
                            )}

                            {editingId === item.id ? (
                              <form
                                onSubmit={(e) => {
                                  e.preventDefault();
                                  void handleSaveEdit(item);
                                }}
                                onKeyDown={(e) => {
                                  if (e.key === 'Escape') {
                                    e.preventDefault();
                                    cancelEdit();
                                  }
                                }}
                                className="space-y-1.5 print:hidden"
                              >
                                <input
                                  type="text"
                                  autoFocus
                                  required
                                  maxLength={TITLE_MAX}
                                  aria-label="Judul poin"
                                  value={editTitle}
                                  onChange={(e) => setEditTitle(e.target.value)}
                                  className="w-full px-2 py-1 rounded-lg bg-[#FCFBF7] border border-[#D5CCB8] text-xs font-bold text-[#121224] focus:border-[#1D28F2] focus:outline-none"
                                />
                                <textarea
                                  required
                                  rows={3}
                                  maxLength={NOTES_MAX}
                                  aria-label="Deskripsi poin"
                                  value={editNotes}
                                  ref={(el) => autoGrow(el, 220)}
                                  onChange={(e) => {
                                    setEditNotes(e.target.value);
                                    autoGrow(e.currentTarget, 220);
                                  }}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                                      e.preventDefault();
                                      void handleSaveEdit(item);
                                    }
                                  }}
                                  placeholder="Deskripsi / alasan poin ini"
                                  className="w-full px-2 py-1 rounded-lg bg-[#FCFBF7] border border-[#D5CCB8] text-[10.5px] leading-relaxed text-[#121224] resize-none focus:border-[#1D28F2] focus:outline-none"
                                />
                                <div className="flex justify-end gap-1.5">
                                  <button
                                    type="button"
                                    onClick={cancelEdit}
                                    className="px-2 py-1 text-[11px] text-[#5B5A6E] cursor-pointer"
                                  >
                                    Batal
                                  </button>
                                  <button
                                    type="submit"
                                    disabled={
                                      isSavingEdit ||
                                      !editTitle.trim() ||
                                      !editNotes.trim()
                                    }
                                    className="px-3 py-1 rounded-lg bg-[#1A1AFF] text-white text-[11px] font-bold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                                  >
                                    {isSavingEdit ? 'Menyimpan...' : 'Simpan'}
                                  </button>
                                </div>
                              </form>
                            ) : (
                              <>
                                <div className="flex items-start justify-between gap-2">
                                  <p className="text-xs font-bold text-[#121224] leading-snug break-words min-w-0">
                                    {item.title}
                                  </p>
                                  <div className="flex items-center gap-1.5 shrink-0 print:hidden">
                                    <button
                                      type="button"
                                      onClick={() => startEdit(item)}
                                      aria-label={`Ubah ${item.title}`}
                                      title="Ubah judul & deskripsi"
                                      className="text-[#5B5A6E] hover:text-[#1D28F2] cursor-pointer"
                                    >
                                      <Pencil className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setPendingDelete(item)}
                                      aria-label={`Hapus ${item.title}`}
                                      title="Hapus poin"
                                      className="text-[#5B5A6E] hover:text-rose-600 cursor-pointer"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                </div>
                                {item.notes?.trim() ? (
                                  <p className="text-[10.5px] text-[#5B5A6E] whitespace-pre-line break-words">
                                    {item.notes}
                                  </p>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => startEdit(item)}
                                    className="w-full text-left text-[10.5px] italic text-amber-800 bg-amber-50 border border-dashed border-amber-200 rounded-md px-2 py-1 cursor-pointer hover:bg-amber-100 print:hidden"
                                  >
                                    Belum ada deskripsi. Klik untuk melengkapi.
                                  </button>
                                )}
                              </>
                            )}
                            {item.decisionNote && (
                              <p className="text-[10.5px] text-[#121224] bg-[#F4EFE2] border-l-2 border-[#1A1AFF] px-2 py-1 rounded-r-md">
                                Keputusan: {item.decisionNote}
                              </p>
                            )}

                            <div className="flex flex-wrap items-center justify-between gap-1.5 text-[10px] text-[#5B5A6E]">
                              <div className="inline-flex items-center gap-1.5 flex-wrap">
                                <span className="px-1.5 py-0.5 rounded-md bg-[#EFE9DA] border border-[#DFD7C5] font-semibold text-[#121224]">
                                  {sourceLabel}
                                </span>
                                {evidenceCount > 0 && (
                                  <span
                                    title={
                                      item.evidenceIds && item.evidenceIds.length > 0
                                        ? `Bukti terkait: ${item.evidenceIds.join(', ')}`
                                        : undefined
                                    }
                                    className="px-1.5 py-0.5 rounded-md bg-[#F4EFE2] border border-[#DFD7C5] font-mono font-semibold text-[#5B5A6E] tabular-nums"
                                  >
                                    {evidenceCount} kutipan
                                  </span>
                                )}
                              </div>
                            </div>

                            <div className="pt-2 border-t border-[#DFD7C5] space-y-1.5 print:hidden">
                              <div className="grid grid-cols-2 gap-1.5">
                                <select
                                  aria-label={`Impact untuk ${item.title}`}
                                  value={item.impactLevel || ''}
                                  onChange={(e) =>
                                    handleUpdateItem(item.id, {
                                      impactLevel:
                                        (e.target.value as MoscowImpactLevel) ||
                                        null,
                                    })
                                  }
                                  className="w-full px-2 py-1 rounded-lg border border-[#D5CCB8] bg-[#FCFBF7] text-[10.5px] font-medium text-[#121224] cursor-pointer"
                                >
                                  <option value="">Impact: -</option>
                                  <option value="High">Impact: Tinggi</option>
                                  <option value="Medium">Impact: Sedang</option>
                                  <option value="Low">Impact: Rendah</option>
                                </select>
                                <select
                                  aria-label={`Effort untuk ${item.title}`}
                                  value={item.effortLevel || ''}
                                  onChange={(e) =>
                                    handleUpdateItem(item.id, {
                                      effortLevel:
                                        (e.target.value as MoscowEffortLevel) ||
                                        null,
                                    })
                                  }
                                  className="w-full px-2 py-1 rounded-lg border border-[#D5CCB8] bg-[#FCFBF7] text-[10.5px] font-medium text-[#121224] cursor-pointer"
                                >
                                  <option value="">Effort: -</option>
                                  <option value="Small">Effort: Kecil</option>
                                  <option value="Medium">Effort: Sedang</option>
                                  <option value="Large">Effort: Besar</option>
                                </select>
                              </div>
                              <select
                                aria-label={`Kategori untuk ${item.title}`}
                                value={item.category}
                                onChange={(e) =>
                                  handleUpdateItem(item.id, {
                                    category: e.target.value as MoscowCategory,
                                  })
                                }
                                className="w-full px-2 py-1 rounded-lg border border-[#D5CCB8] bg-[#F4EFE2] text-[10.5px] font-semibold text-[#121224] cursor-pointer"
                              >
                                {MOSCOW_COLUMNS.map((c) => (
                                  <option key={c.category} value={c.category}>
                                    → {c.title}
                                  </option>
                                ))}
                              </select>
                            </div>
                          </motion.div>
                        );
                      })
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Catatan Riset Versi: part of the board so the decision context sits with its priorities */}
          <div className="pt-4 border-t border-[#DFD7C5] space-y-2.5 print-avoid-break">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="space-y-0.5">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#5B5A6E] flex items-center gap-1.5">
                  <FileEdit className="w-3.5 h-3.5 text-[#121224]" />
                  <span>CATATAN RISET VERSI · {version.label.toUpperCase()}</span>
                </h3>
                <p className="text-[11px] text-[#5B5A6E]">
                  Rangkuman kesimpulan diskusi dan konteks riset yang otomatis disertakan ke Resume.
                </p>
              </div>
              <span className="text-[11px] text-[#5B5A6E] print:hidden">
                Tersimpan otomatis
              </span>
            </div>
            <textarea
              ref={notesAreaRef}
              rows={4}
              value={notesDraft}
              onChange={(e) => handleNotesChange(e.target.value)}
              onBlur={flushNotesNow}
              placeholder="Tulis catatan keputusan produk, kesimpulan rapat, atau hal yang perlu dipantau pada versi berikutnya..."
              className="w-full min-h-[112px] rounded-xl border border-[#D5CCB8] bg-[#F4EFE2]/40 p-3.5 text-xs text-[#121224] leading-relaxed resize-none focus:outline-none focus:border-[#1D28F2] focus:ring-2 focus:ring-[#1D28F2]/15"
            />
          </div>
        </section>

        <Dialog
          open={pendingDelete !== null}
          onClose={() => setPendingDelete(null)}
          title="Hapus poin prioritas?"
          subtitle={pendingDelete ? `“${pendingDelete.title}” akan dihapus dari papan MoSCoW dan Resume.` : undefined}
          maxWidthClass="max-w-md"
          bodyClassName="px-6 py-4"
          footer={
            <>
              <Button variant="secondary" onClick={() => setPendingDelete(null)}>
                Batal
              </Button>
              <Button
                variant="destructive"
                onClick={() => {
                  if (pendingDelete) handleDeleteItem(pendingDelete.id);
                  setPendingDelete(null);
                }}
              >
                Hapus Poin
              </Button>
            </>
          }
        >
          <p className="text-xs leading-relaxed text-[#4A4754]">
            {pendingDelete?.sourcePointId
              ? 'Poin ini berasal dari AI Synthesis / Human Talk. Kutipan bukti tetap aman, tetapi poin bisa muncul lagi bila Anda menjalankan Generate / Perbarui.'
              : 'Poin manual yang dihapus tidak bisa dikembalikan.'}
          </p>
        </Dialog>
      </div>
    </div>
  );
}
