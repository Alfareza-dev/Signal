'use client';

import { useEffect, useState } from 'react';
import { Check, Pencil, Tag, X } from 'lucide-react';

interface ProjectBrandBarProps {
  brandKeywords: string;
  onSave: (value: string) => void | Promise<void>;
}

/**
 * Shows and edits the project's "Produk / brand target". The worker keeps a social post only
 * when it names one of these aliases, so the value has a direct effect on data quality.
 */
export function ProjectBrandBar({ brandKeywords, onSave }: ProjectBrandBarProps) {
  const [isEditing, setIsEditing] = useState(false);
  const [draft, setDraft] = useState(brandKeywords);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (!isEditing) setDraft(brandKeywords);
  }, [brandKeywords, isEditing]);

  const aliases = brandKeywords
    .split(/[,;\n]+/)
    .map((a) => a.trim())
    .filter(Boolean);

  const handleSave = async () => {
    setIsSaving(true);
    try {
      await onSave(draft.trim());
      setIsEditing(false);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="mb-4 rounded-xl border border-[#DFD7C5] bg-[#FCFBF7] px-3.5 py-2.5">
      {isEditing ? (
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void handleSave();
          }}
        >
          <label
            htmlFor="project-brand-input"
            className="text-xs font-semibold text-[#121224] shrink-0"
          >
            Produk / brand
          </label>
          <input
            id="project-brand-input"
            autoFocus
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setIsEditing(false);
            }}
            placeholder="Contoh: DANA, @danawallet"
            className="flex-1 min-w-[200px] h-8 bg-white border border-[#D5CCB8] rounded-lg px-2.5 text-xs text-[#121224] placeholder:text-[#6B645C] focus:border-[#1D28F2] focus:ring-2 focus:ring-[#1D28F2]/15 focus:outline-none"
          />
          <button
            type="submit"
            disabled={isSaving}
            className="inline-flex items-center gap-1 h-8 px-3 rounded-lg bg-[#1D28F2] hover:bg-[#1620C9] text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
          >
            <Check className="w-3.5 h-3.5" aria-hidden="true" />
            Simpan
          </button>
          <button
            type="button"
            onClick={() => setIsEditing(false)}
            className="inline-flex items-center gap-1 h-8 px-3 rounded-lg border border-[#DFD7C5] text-xs font-semibold text-[#121224] hover:bg-[#EFE9DA] cursor-pointer"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
            Batal
          </button>
          <p className="basis-full text-[11px] text-[#6B645C]">
            Berlaku untuk penarikan data berikutnya. Postingan media sosial yang tidak menyebut
            nama ini akan dilewati.
          </p>
        </form>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <Tag className="w-3.5 h-3.5 text-[#5B5A6E]" aria-hidden="true" />
          <span className="text-xs font-semibold text-[#121224]">Produk / brand:</span>
          {aliases.length > 0 ? (
            aliases.map((alias) => (
              <span
                key={alias}
                className="text-[11px] font-medium text-[#121224] bg-[#F1ECE0] border border-[#E4DCC9] rounded-md px-1.5 py-0.5"
              >
                {alias}
              </span>
            ))
          ) : (
            <span className="text-xs text-[#6B645C]">
              Belum diisi. Hasil media sosial bisa memuat brand lain.
            </span>
          )}
          <button
            type="button"
            onClick={() => setIsEditing(true)}
            className="ml-auto inline-flex items-center gap-1 text-xs font-semibold text-[#1D28F2] hover:underline underline-offset-2 cursor-pointer"
          >
            <Pencil className="w-3 h-3" aria-hidden="true" />
            {aliases.length > 0 ? 'Ubah' : 'Isi brand'}
          </button>
        </div>
      )}
    </div>
  );
}
