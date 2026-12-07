'use client';

import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';

interface NewProjectModalProps {
  isOpen: boolean;
  onClose: () => void;
  onCreateProject: (name: string, description: string) => void;
}

export function NewProjectModal({
  isOpen,
  onClose,
  onCreateProject,
}: NewProjectModalProps) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    onCreateProject(name.trim(), description.trim());
    setName('');
    setDescription('');
    onClose();
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/25 backdrop-blur-[1px] p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md bg-[#FBF8F0] rounded-2xl border-[1.5px] border-[#121224] shadow-[5px_5px_0_#121224] overflow-hidden"
      >
        <div className="px-5 py-3.5 border-b-[1.5px] border-[#121224] bg-[#F4EFE2] flex items-center justify-between">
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
              className="w-full bg-[#FBF8F0] border-[1.5px] border-[#121224] rounded-xl px-3.5 py-2 text-xs text-[#121224] placeholder:text-[#5B5A6E] focus:outline-none focus:border-[#1A1AFF]"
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
              className="w-full bg-[#FBF8F0] border-[1.5px] border-[#121224] rounded-xl px-3.5 py-2 text-xs text-[#121224] placeholder:text-[#5B5A6E] focus:outline-none focus:border-[#1A1AFF] resize-none"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 rounded-xl border-[1.5px] border-[#121224] text-xs font-semibold text-[#5B5A6E] hover:text-[#121224] hover:bg-[#EAE5D6] transition-colors cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              className="px-4 py-2 rounded-xl bg-[#1A1AFF] hover:bg-[#0F0FD6] text-[#FBF8F0] text-xs font-semibold border-[1.5px] border-[#121224] shadow-[2px_2px_0_#121224] transition-colors cursor-pointer"
            >
              Buat Project
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
