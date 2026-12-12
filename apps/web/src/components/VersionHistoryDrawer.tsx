'use client';

import React, { useEffect, useState } from 'react';
import {
  Check,
  GitBranch,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react';
import { ResearchVersion } from '@/types/problemhub';
import { getEffectiveMoscowItems } from '@/lib/workspaceDefaults';
import {
  Badge,
  Button,
  Dialog,
  Drawer,
  Input,
  Textarea,
} from '@/components/ui';

interface VersionHistoryDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  projectName: string;
  versions: ResearchVersion[];
  activeVersionId: string;
  onSelectVersion: (versionId: string) => void;
  onUpdateVersion: (
    versionId: string,
    updates: { label: string; notes: string }
  ) => void;
  onDeleteVersion: (versionId: string) => void | Promise<void>;
  onOpenNewVersionModal: () => void;
}

export function VersionHistoryDrawer({
  isOpen,
  onClose,
  projectName,
  versions,
  activeVersionId,
  onSelectVersion,
  onUpdateVersion,
  onDeleteVersion,
  onOpenNewVersionModal,
}: VersionHistoryDrawerProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editLabel, setEditLabel] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [confirmDeleteVersion, setConfirmDeleteVersion] =
    useState<ResearchVersion | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  useEffect(() => {
    if (!isOpen) {
      setEditingId(null);
      setConfirmDeleteVersion(null);
      setIsDeleting(false);
    }
  }, [isOpen]);

  const startEdit = (v: ResearchVersion) => {
    setEditingId(v.id);
    setEditLabel(v.label);
    setEditNotes(v.notes || '');
  };

  const saveEdit = (versionId: string) => {
    if (!editLabel.trim()) return;
    onUpdateVersion(versionId, {
      label: editLabel.trim(),
      notes: editNotes.trim(),
    });
    setEditingId(null);
  };

  return (
    <>
    <Drawer
      open={isOpen}
      onClose={onClose}
      title="Kelola & Riwayat Versi"
      subtitle={`${projectName} · ${versions.length} versi tersimpan`}
      widthClass="max-w-lg"
      footer={
        <div className="w-full flex items-center justify-between gap-2">
          <Button
            variant="secondary"
            leadingIcon={<Plus className="w-3.5 h-3.5" />}
            onClick={() => {
              onClose();
              onOpenNewVersionModal();
            }}
          >
            Buat Versi Baru
          </Button>
          <Button variant="primary" onClick={onClose}>
            Selesai
          </Button>
        </div>
      }
    >
      <div className="p-5 space-y-4">
        {versions
          .slice()
          .reverse()
          .map((version) => {
            const isActive = version.id === activeVersionId;
            const kwCount = version.keywords?.length ?? 0;
            const validCount = version.findings.filter(
              (f) =>
                f.status === 'Pain Point' ||
                f.status === 'Workaround' ||
                f.status === 'Positif / Delighter'
            ).length;
            const aiPoints = (version.extractedPoints || []).filter(
              (p) => p.validationStatus !== 'manual'
            );
            const accurateCount = aiPoints.filter(
              (p) => p.validationStatus === 'accurate'
            ).length;
            const accuracyPct =
              aiPoints.length > 0
                ? Math.round((accurateCount / aiPoints.length) * 100)
                : null;
            const moscowCount = getEffectiveMoscowItems(version).length;
            const isEditing = editingId === version.id;

            return (
              <div
                key={version.id}
                className={`rounded-xl border p-4 space-y-3 transition-colors ${
                  isActive
                    ? 'bg-[#FCFBF7] border-[#1D28F2] shadow-sm'
                    : 'bg-[#FCFBF7] border-[#DFD7C5]'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2 flex-wrap min-w-0">
                    <Badge variant={isActive ? 'accent' : 'neutral'}>
                      <GitBranch className="w-3 h-3" />
                      <span>{version.label}</span>
                    </Badge>
                    <span className="text-[11px] font-mono text-[#5B5A6E]">
                      {version.createdAt}
                    </span>
                    {isActive && <Badge variant="success">Aktif</Badge>}
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => startEdit(version)}
                      title="Edit Nama & Catatan Versi"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </Button>
                    {versions.length > 1 && (
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => setConfirmDeleteVersion(version)}
                        title="Hapus Versi"
                        aria-label={`Hapus versi ${version.label}`}
                        className="hover:text-rose-600"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </Button>
                    )}
                  </div>
                </div>

                {isEditing ? (
                  <div className="space-y-2 p-3 rounded-lg bg-[#F4EFE2] border border-[#DFD7C5]">
                    <Input
                      value={editLabel}
                      onChange={(e) => setEditLabel(e.target.value)}
                      placeholder="Nama / Label Versi"
                    />
                    <Textarea
                      rows={2}
                      value={editNotes}
                      onChange={(e) => setEditNotes(e.target.value)}
                      placeholder="Catatan versi..."
                      className="resize-none"
                    />
                    <div className="flex justify-end gap-1.5">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setEditingId(null)}
                      >
                        Batal
                      </Button>
                      <Button
                        variant="primary"
                        size="sm"
                        leadingIcon={<Check className="w-3 h-3" />}
                        onClick={() => saveEdit(version.id)}
                      >
                        Simpan
                      </Button>
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-[#5B5A6E] leading-relaxed">
                    {version.notes || 'Tidak ada catatan versi.'}
                  </p>
                )}

                {/* Comparison Stats Grid */}
                <div className="grid grid-cols-4 gap-2 pt-1">
                  <div className="p-2 rounded-lg bg-[#F4EFE2] border border-[#DFD7C5]">
                    <p className="text-[10px] text-[#5B5A6E]">Keyword</p>
                    <p className="text-xs font-mono font-bold text-[#121224] tabular-nums">
                      {kwCount}
                    </p>
                  </div>
                  <div className="p-2 rounded-lg bg-[#F4EFE2] border border-[#DFD7C5]">
                    <p className="text-[10px] text-[#5B5A6E]">Valid</p>
                    <p className="text-xs font-mono font-bold text-[#121224] tabular-nums">
                      {validCount}
                    </p>
                  </div>
                  <div className="p-2 rounded-lg bg-[#F4EFE2] border border-[#DFD7C5]">
                    <p className="text-[10px] text-[#5B5A6E]">Akurasi AI</p>
                    <p className="text-xs font-mono font-bold text-[#121224] tabular-nums">
                      {accuracyPct !== null ? `${accuracyPct}%` : '-'}
                    </p>
                  </div>
                  <div className="p-2 rounded-lg bg-[#F4EFE2] border border-[#DFD7C5]">
                    <p className="text-[10px] text-[#5B5A6E]">Prioritas</p>
                    <p className="text-xs font-mono font-bold text-[#121224] tabular-nums">
                      {moscowCount}
                    </p>
                  </div>
                </div>

                {!isActive && (
                  <div className="pt-1">
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        onSelectVersion(version.id);
                        onClose();
                      }}
                      className="w-full"
                    >
                      Pindah ke Versi Ini
                    </Button>
                  </div>
                )}
              </div>
            );
          })}
      </div>
    </Drawer>

    <Dialog
      open={confirmDeleteVersion !== null}
      onClose={() => {
        setIsDeleting(false);
        setConfirmDeleteVersion(null);
      }}
      maxWidthClass="max-w-sm"
      title={`Hapus versi "${confirmDeleteVersion?.label ?? ''}"?`}
      subtitle="Seluruh keyword, temuan, dan prioritas pada versi ini akan ikut terhapus."
      footer={
        <>
          <Button
            variant="secondary"
            onClick={() => {
              setIsDeleting(false);
              setConfirmDeleteVersion(null);
            }}
          >
            Batal
          </Button>
          <Button
            variant="destructive"
            disabled={isDeleting}
            onClick={async () => {
              if (!confirmDeleteVersion) return;
              setIsDeleting(true);
              try {
                await onDeleteVersion(confirmDeleteVersion.id);
                setConfirmDeleteVersion(null);
              } catch {
                // Keep dialog closed or let parent toast handle it
                setConfirmDeleteVersion(null);
              } finally {
                setIsDeleting(false);
              }
            }}
          >
            {isDeleting ? 'Menghapus...' : 'Hapus Versi'}
          </Button>
        </>
      }
    >
      <p className="text-xs text-[#5B5A6E]">
        Tindakan ini tidak dapat dibatalkan setelah versi dihapus.
      </p>
    </Dialog>
    </>
  );
}
