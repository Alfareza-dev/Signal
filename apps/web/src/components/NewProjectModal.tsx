'use client';

import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';

interface NewProjectModalProps {
  isOpen: boolean;
  onClose: () => void;
  onCreateProject: (name: string, description: string) => void | Promise<void>;
}

export function NewProjectModal({
  isOpen,
  onClose,
  onCreateProject,
}: NewProjectModalProps) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) {
      setIsSubmitting(false);
      setSubmitError(null);
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSubmitting) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, isSubmitting, onClose]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || isSubmitting) return;
    setIsSubmitting(true);
    setSubmitError(null);
    try {
      await onCreateProject(name.trim(), description.trim());
      setName('');
      setDescription('');
      onClose();
    } catch (err) {
      setSubmitError(
        err instanceof Error ? err.message : 'Gagal membuat project baru.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      onClick={() => !isSubmitting && onClose()}
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#121224]/35 backdrop-blur-[1px] p-4"
    >
        <div
          onClick={(e) => e.stopPropagation()}
          className="w-full max-w-md bg-[#F4EFE2] rounded-2xl border border-[#DFD7C5] shadow-[0_16px_40px_rgba(18,18,36,0.14)] overflow-hidden"
        >
        <div className="px-5 py-3.5 border-b border-[#DFD7C5] bg-[#EFE9DA] flex items-center justify-between">
          <h2 className="disp text-sm font-bold text-[#121224]">
            Buat Project Riset Baru
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup dialog"
            className="p-1.5 rounded-lg text-[#5B5A6E] hover:text-[#121224] hover:bg-[#EAE5D6] transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <div>
            <label
              htmlFor="new-project-name"
              className="block text-xs font-semibold text-[#121224] mb-1.5"
            >
              Nama Project
            </label>
            <input
              id="new-project-name"
              type="text"
              autoFocus
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Contoh: Riset Onboarding Kurir"
              className="w-full bg-[#FCFBF7] border border-[#D5CCB8] rounded-xl px-3.5 py-2 text-xs text-[#121224] placeholder:text-[#5B5A6E] focus:border-[#1D28F2] focus:ring-2 focus:ring-[#1D28F2]/15 focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="new-project-desc"
              className="block text-xs font-semibold text-[#121224] mb-1.5"
            >
              Deskripsi Singkat (Opsional)
            </label>
            <textarea
              id="new-project-desc"
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Fokus eksplorasi masalah dan segmen pengguna..."
              className="w-full bg-[#FCFBF7] border border-[#D5CCB8] rounded-xl px-3.5 py-2 text-xs text-[#121224] placeholder:text-[#5B5A6E] focus:border-[#1D28F2] focus:ring-2 focus:ring-[#1D28F2]/15 focus:outline-none resize-none"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            {submitError && (
              <p className="text-xs font-medium text-rose-700 mr-auto">
                {submitError}
              </p>
            )}
            <button
              type="button"
              disabled={isSubmitting}
              onClick={onClose}
              className="px-3.5 py-2 rounded-xl border border-[#DFD7C5] bg-[#FCFBF7] text-xs font-semibold text-[#121224] hover:bg-[#EFE9DA] transition-colors cursor-pointer disabled:opacity-50"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="px-4 py-2 rounded-xl bg-[#1D28F2] hover:bg-[#1620C9] text-white text-xs font-semibold shadow-sm transition-colors cursor-pointer disabled:opacity-60"
            >
              {isSubmitting ? 'Menyimpan...' : 'Buat Project'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
