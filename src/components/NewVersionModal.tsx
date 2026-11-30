'use client';

import React, { useEffect, useState } from 'react';
import { GitBranch, Layers, Sparkles } from 'lucide-react';
import { Button, Dialog, Input, Textarea } from '@/components/ui';

interface NewVersionModalProps {
  isOpen: boolean;
  onClose: () => void;
  nextLabel: string;
  projectName: string;
  activeVersionLabel: string;
  activeKeywordsCount: number;
  onCreateVersion: (payload: {
    label: string;
    notes: string;
    mode: 'empty' | 'continue_keywords';
  }) => void;
}

export function NewVersionModal({
  isOpen,
  onClose,
  nextLabel,
  projectName,
  activeVersionLabel,
  activeKeywordsCount,
  onCreateVersion,
}: NewVersionModalProps) {
  const [versionName, setVersionName] = useState(nextLabel);
  const [notes, setNotes] = useState('');
  const [mode, setMode] = useState<'empty' | 'continue_keywords'>(
    'continue_keywords'
  );

  useEffect(() => {
    if (isOpen) {
      setVersionName(nextLabel);
      setNotes('');
    }
  }, [isOpen, nextLabel]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onCreateVersion({
      label: versionName.trim() || nextLabel,
      notes: notes.trim() || `Iterasi riset ${versionName.trim() || nextLabel}`,
      mode,
    });
    onClose();
  };

  return (
    <Dialog
      open={isOpen}
      onClose={onClose}
      title={`Buat Versi Baru (${nextLabel})`}
      subtitle={projectName}
      maxWidthClass="max-w-md"
    >
      <form onSubmit={handleSubmit} className="p-6 space-y-4">
        <div>
          <label className="block text-xs font-semibold text-[#111111] mb-1.5">
            Nama / Fokus Versi
          </label>
          <Input
            type="text"
            required
            value={versionName}
            onChange={(e) => setVersionName(e.target.value)}
            placeholder={`Misal: ${nextLabel} — Uji Fitur Split Bill`}
            leadingIcon={<GitBranch className="w-3.5 h-3.5" />}
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-[#111111] mb-1.5">
            Deskripsi Singkat
          </label>
          <Textarea
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Misal: Fokus validasi pasca-rilis fitur transparansi biaya admin..."
            className="resize-none"
          />
        </div>

        <div className="space-y-2">
          <label className="block text-xs font-semibold text-[#111111]">
            Mode Awal Versi
          </label>

          <button
            type="button"
            onClick={() => setMode('empty')}
            className={`w-full text-left p-3 rounded-xl border transition-colors cursor-pointer ${
              mode === 'empty'
                ? 'border-[#18181B] bg-zinc-50'
                : 'border-[#E4E4E7] bg-white hover:bg-zinc-50'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#111111]">
                Mulai Kosong
              </span>
              <span
                className={`w-3.5 h-3.5 rounded-full border ${
                  mode === 'empty'
                    ? 'border-4 border-[#18181B]'
                    : 'border-[#E4E4E7]'
                }`}
              />
            </div>
            <p className="text-[11px] text-[#52525B] mt-0.5">
              Versi baru bersih untuk menambah keyword dan temuan dari awal.
            </p>
          </button>

          <button
            type="button"
            onClick={() => setMode('continue_keywords')}
            className={`w-full text-left p-3 rounded-xl border transition-colors cursor-pointer ${
              mode === 'continue_keywords'
                ? 'border-[#18181B] bg-zinc-50'
                : 'border-[#E4E4E7] bg-white hover:bg-zinc-50'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#111111] inline-flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5 text-[#52525B]" />
                <span>
                  Lanjutkan Keyword dari {activeVersionLabel} ({activeKeywordsCount} kw)
                </span>
              </span>
              <span
                className={`w-3.5 h-3.5 rounded-full border ${
                  mode === 'continue_keywords'
                    ? 'border-4 border-[#18181B]'
                    : 'border-[#E4E4E7]'
                }`}
              />
            </div>
            <p className="text-[11px] text-[#52525B] mt-0.5">
              Menyalin daftar keyword &amp; jadwal aktif tanpa perlu mengetik ulang.
            </p>
          </button>
        </div>

        <div className="flex items-center justify-end gap-2 pt-2">
          <Button variant="ghost" onClick={onClose}>
            Batal
          </Button>
          <Button
            type="submit"
            variant="primary"
            leadingIcon={<Sparkles className="w-3.5 h-3.5" />}
          >
            Buat Versi
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
