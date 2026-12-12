'use client';

import React, { useEffect, useState } from 'react';
import {
  Calendar,
  ExternalLink,
  Plus,
  Tag,
  User,
  X,
} from 'lucide-react';
import {
  EmpathyQuadrant,
  Finding,
  FindingStatus,
} from '@/types/problemhub';
import {
  getFindingDisplayStatusLabel,
  getQuadrantDisplayLabel,
  isFindingIncludedInAnalysis,
} from '@signal/shared';
import { InfoTooltip } from '@/components/ui';
import {
  getLabelColorClass,
  getQuadrantBadgeClass,
  SourceBadge,
  StatusIcon,
} from './SourceBadge';

interface FindingDrawerProps {
  finding: Finding | null;
  allProjectLabels: string[];
  onClose: () => void;
  onUpdateFinding: (findingId: string, updates: Partial<Finding>) => void;
}

const STATUSES: FindingStatus[] = [
  'Raw / Perlu Triage',
  'Pain Point',
  'Workaround',
  'Positif / Delighter',
  'Noise / Archived',
];

const QUADRANTS: { value: EmpathyQuadrant; label: string }[] = [
  { value: 'Says', label: getQuadrantDisplayLabel('Says') },
  { value: 'Thinks', label: getQuadrantDisplayLabel('Thinks') },
  { value: 'Feels', label: getQuadrantDisplayLabel('Feels') },
  { value: 'Does', label: getQuadrantDisplayLabel('Does') },
];

export function FindingDrawer({
  finding,
  allProjectLabels,
  onClose,
  onUpdateFinding,
}: FindingDrawerProps) {
  const [newLabel, setNewLabel] = useState('');

  useEffect(() => {
    setNewLabel('');
  }, [finding?.id]);

  useEffect(() => {
    if (!finding) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [finding, onClose]);

  if (!finding) return null;

  const handleAddLabel = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newLabel.trim();
    if (trimmed && !finding.labels.includes(trimmed)) {
      onUpdateFinding(finding.id, {
        labels: [...finding.labels, trimmed],
      });
    }
    setNewLabel('');
  };

  const toggleSuggestedLabel = (label: string) => {
    if (finding.labels.includes(label)) {
      onUpdateFinding(finding.id, {
        labels: finding.labels.filter((l) => l !== label),
      });
    } else {
      onUpdateFinding(finding.id, {
        labels: [...finding.labels, label],
      });
    }
  };

  const suggestedLabels = allProjectLabels.filter(
    (l) => !finding.labels.includes(l)
  );

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex justify-end bg-[#121224]/30 backdrop-blur-[1px]"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md bg-[#F4EFE2] h-full border-l border-[#DFD7C5] shadow-[0_16px_40px_rgba(18,18,36,0.14)] flex flex-col animate-in slide-in-from-right duration-150"
      >
        <div className="px-5 py-3.5 border-b border-[#DFD7C5] bg-[#EFE9DA] flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span className="text-xs font-mono font-semibold text-[#5B5A6E] bg-[#EFE9DA] px-2 py-0.5 rounded">
              {finding.id}
            </span>
            <SourceBadge source={finding.source} />
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup panel detail"
            className="p-1.5 rounded-md text-[#5B5A6E] hover:text-[#121224] hover:bg-[#EAE5D6] transition-colors"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-6">
          <div>
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#5B5A6E] block mb-2">
              Kutipan Lengkap Pengguna
            </span>
            <div className="p-4 rounded-xl bg-[#FCFBF7] border border-[#DFD7C5] text-[13.5px] leading-relaxed text-[#121224]">
              "{finding.quote}"
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 text-xs">
            <div className="p-3 rounded-xl border border-[#DFD7C5] bg-[#FCFBF7]">
              <div className="flex items-center gap-1.5 text-[#5B5A6E] mb-1">
                <User className="w-3.5 h-3.5" aria-hidden="true" />
                <span className="text-[11px] font-medium">Penulis / Sumber</span>
              </div>
              <p className="font-medium text-[#121224] truncate">{finding.author}</p>
            </div>

            <div className="p-3 rounded-xl border border-[#DFD7C5] bg-[#FCFBF7]">
              <div className="flex items-center gap-1.5 text-[#5B5A6E] mb-1">
                <Calendar className="w-3.5 h-3.5" aria-hidden="true" />
                <span className="text-[11px] font-medium">Tanggal Diambil</span>
              </div>
              <p className="font-medium text-[#121224]">{finding.createdAt}</p>
            </div>
          </div>

          <div>
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#5B5A6E] block mb-1.5">
              Link Referensi
            </span>
            <a
              href={finding.referenceUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-xs text-[#1A1AFF] hover:underline break-all"
            >
              <ExternalLink className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{finding.referenceUrl}</span>
            </a>
          </div>

          <div>
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#5B5A6E] block mb-2">
              Label Sentimen
            </span>
            <div className="grid grid-cols-2 gap-2">
              {STATUSES.map((status) => {
                const active = finding.status === status;
                return (
                  <button
                    key={status}
                    onClick={() => onUpdateFinding(finding.id, { status })}
                    className={`flex items-center gap-2 px-3 py-2 rounded-lg border text-xs font-medium text-left transition-colors cursor-pointer ${
                      active
                        ? 'border-[#1D28F2] bg-[#1D28F2] text-white'
                        : 'border-[#DFD7C5] bg-[#FCFBF7] text-[#5B5A6E] hover:bg-[#EFE9DA]'
                    }`}
                  >
                    <StatusIcon status={status} className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate flex-1">
                      {getFindingDisplayStatusLabel(status)}
                    </span>
                    {status === 'Workaround' && (
                      <InfoTooltip
                        text="Cara pengguna mengakali kendala saat fitur utama bermasalah"
                        position="top"
                      />
                    )}
                  </button>
                );
              })}
            </div>

            {finding.status !== 'Noise / Archived' && (
              <label className="mt-3 flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl border border-[#DFD7C5] bg-[#FCFBF7] hover:border-[#1D28F2]/50 cursor-pointer">
                <span className="text-xs font-semibold text-[#121224]">
                  Sertakan menjadi bahan analisa
                </span>
                <input
                  type="checkbox"
                  checked={isFindingIncludedInAnalysis(finding)}
                  onChange={(e) =>
                    onUpdateFinding(finding.id, {
                      isIncludedInAnalysis: e.target.checked,
                    })
                  }
                  className="w-4 h-4 accent-[#1D28F2] cursor-pointer"
                />
              </label>
            )}
          </div>

          <div>
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#5B5A6E] block mb-2">
              Kuadran Empathy Map
            </span>
            {finding.source === 'Jurnal (OpenAlex)' ? (
              <div
                title="Literatur sekunder dipisahkan dari 4 kuadran suara pengguna"
                className="p-3 rounded-xl bg-[#FCFBF7] border border-[#DFD7C5] text-xs text-[#121224]"
              >
                <span className="font-bold block mb-0.5">Validasi Akademik</span>
                <span className="text-[11px] text-[#5B5A6E]">
                  Literatur sekunder (OpenAlex) dipisahkan dari 4 kuadran suara pengguna langsung.
                </span>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                {QUADRANTS.map((q) => {
                  const active = finding.quadrant === q.value;
                  return (
                    <button
                      type="button"
                      key={q.value}
                      onClick={() =>
                        onUpdateFinding(finding.id, {
                          quadrant: active ? undefined : q.value,
                        })
                      }
                      className={`px-3 py-2 rounded-lg border text-xs font-medium text-left transition-colors ${
                        active
                          ? getQuadrantBadgeClass(q.value)
                          : 'border-[#DFD7C5] bg-[#FCFBF7] text-[#5B5A6E] hover:bg-[#EFE9DA]'
                      }`}
                    >
                      {q.label}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div>
            <div className="flex items-center gap-1.5 mb-2">
              <Tag className="w-3.5 h-3.5 text-[#5B5A6E]" aria-hidden="true" />
              <label
                htmlFor="finding-new-label"
                className="text-[11px] font-semibold uppercase tracking-wider text-[#5B5A6E]"
              >
                Label / Tema Kualitatif
              </label>
            </div>

            <div className="flex flex-wrap gap-1.5 mb-3">
              {finding.labels.length === 0 ? (
                <span className="text-xs text-[#5B5A6E] italic">
                  Belum ada label tema.
                </span>
              ) : (
                finding.labels.map((label) => (
                  <span
                    key={label}
                    className={`inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium border ${getLabelColorClass(
                      label
                    )}`}
                  >
                    <span>{label}</span>
                    <button
                      type="button"
                      aria-label={`Hapus label ${label}`}
                      onClick={() =>
                        onUpdateFinding(finding.id, {
                          labels: finding.labels.filter((l) => l !== label),
                        })
                      }
                      className="hover:opacity-75"
                    >
                      <X className="w-3 h-3" aria-hidden="true" />
                    </button>
                  </span>
                ))
              )}
            </div>

            <form onSubmit={handleAddLabel} className="flex gap-2">
              <input
                id="finding-new-label"
                type="text"
                value={newLabel}
                onChange={(e) => setNewLabel(e.target.value)}
                placeholder="Tambah label baru..."
                className="flex-1 bg-[#FCFBF7] border border-[#D5CCB8] rounded-md px-3 py-1.5 text-xs text-[#121224] placeholder:text-[#5B5A6E] focus:outline-none focus:border-[#1D28F2] focus:ring-2 focus:ring-[#1D28F2]/15"
              />
              <button
                type="submit"
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-md bg-[#1D28F2] text-white text-xs font-medium hover:bg-[#1520D6] transition-colors cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Tambah</span>
              </button>
            </form>

            {suggestedLabels.length > 0 && (
              <div className="mt-3">
                <p className="text-[11px] text-[#5B5A6E] mb-1.5">
                  Tema lain di project ini:
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {suggestedLabels.map((lbl) => (
                    <button
                      key={lbl}
                      onClick={() => toggleSuggestedLabel(lbl)}
                      className="px-2 py-0.5 rounded border border-dashed border-[#D5CCB8] text-[11px] text-[#5B5A6E] hover:bg-[#EFE9DA] hover:border-[#B5AD99] transition-colors"
                    >
                      + {lbl}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
