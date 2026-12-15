'use client';

import React from 'react';
import {
  getChannelReadiness,
  SourcePlatform,
  WorkspaceSettings,
} from '@signal/shared';
import { AlertTriangle, CheckCircle2, Clock, Sliders } from 'lucide-react';
import { SourceIcon } from './SourceBadge';

export const SCRAPABLE_CHANNELS: SourcePlatform[] = [
  'Play Store',
  'Jurnal (OpenAlex)',
  'X / Twitter',
  'Instagram',
  'TikTok',
  'Threads',
  'Facebook',
];

interface ChannelSelectorGuardProps {
  selectedSources: SourcePlatform[];
  onChange: (next: SourcePlatform[]) => void;
  settings: WorkspaceSettings;
  allowedSources?: SourcePlatform[];
  disabled?: boolean;
  isScanning?: boolean;
  onOpenSettings?: () => void;
}

export function ChannelSelectorGuard({
  selectedSources,
  onChange,
  settings,
  allowedSources,
  disabled = false,
  isScanning = false,
  onOpenSettings,
}: ChannelSelectorGuardProps) {
  const visibleChannels = allowedSources
    ? SCRAPABLE_CHANNELS.filter((src) => allowedSources.includes(src))
    : SCRAPABLE_CHANNELS;
  const readinessMap = visibleChannels.map((src) => ({
    source: src,
    ...getChannelReadiness(src, settings),
  }));

  const selectedUnready = readinessMap.filter(
    (item) => selectedSources.includes(item.source) && !item.ready
  );
  const readySources = readinessMap
    .filter((item) => item.ready)
    .map((item) => item.source);

  const toggleSource = (src: SourcePlatform) => {
    if (disabled) return;
    if (selectedSources.includes(src)) {
      onChange(selectedSources.filter((s) => s !== src));
    } else {
      onChange([...selectedSources, src]);
    }
  };

  return (
    <div className="space-y-2.5">
      <div className="grid grid-cols-1 gap-2">
        {readinessMap.map((item) => {
          const checked = selectedSources.includes(item.source);
          return (
            <label
              key={item.source}
              className={`flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl border transition-colors cursor-pointer ${
                checked
                  ? 'bg-[#F4F6FF] border border-[#CFD6FF]'
                  : 'bg-[#FCFBF7] border border-[#E5DEC9] hover:border-[#CFC6B2]'
              } ${disabled ? 'pointer-events-none opacity-60' : ''}`}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={disabled}
                  onChange={() => toggleSource(item.source)}
                  className="accent-[#1D28F2] w-3.5 h-3.5 rounded cursor-pointer shrink-0"
                />
                <span
                  className={`inline-flex items-center justify-center rounded-md p-0.5 shrink-0 ${
                    isScanning && checked && item.ready
                      ? 'animate-signal-channel-wave bg-[#EEF0FF] ring-1 ring-[#1D28F2]/25'
                      : ''
                  }`}
                >
                  <SourceIcon source={item.source} className="w-4 h-4 shrink-0" />
                </span>
                <span className="text-xs font-semibold text-[#121224] whitespace-nowrap">
                  {item.source}
                </span>
              </span>

              <span
                className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10.5px] font-semibold border shrink-0 whitespace-nowrap ${
                  item.ready
                    ? 'bg-[#EAF7EF] text-[#166534] border border-[#BCE3CA]'
                    : item.reason === 'rate_limited'
                    ? 'bg-sky-50 text-sky-800 border border-sky-200'
                    : 'bg-[#F4EFE2] text-[#6B645C] border border-[#DFD7C5]'
                }`}
              >
                {item.ready ? (
                  <CheckCircle2 className="w-3 h-3" />
                ) : item.reason === 'rate_limited' ? (
                  <Clock className="w-3 h-3" />
                ) : (
                  <AlertTriangle className="w-3 h-3" />
                )}
                <span>{item.badgeLabel}</span>
              </span>
            </label>
          );
        })}
      </div>

      {selectedUnready.length > 0 && (
        <div className="rounded-xl border border-[#E6C685] bg-[#FDF6E7] px-3.5 py-3 space-y-2.5 text-xs text-[#5C3B09]">
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-[#B47814] mt-0.5 shrink-0" />
            <p className="leading-relaxed">
              <span className="font-semibold">
                {selectedUnready.map((u) => u.source).join(', ')}
              </span>{' '}
              memerlukan login akun sehingga akan dilewati sementara. Hubungkan
              akun di Pengaturan untuk mengaktifkannya.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 pl-6">
            <button
              type="button"
              disabled={disabled || readySources.length === 0}
              onClick={() => onChange(readySources)}
              className="px-2.5 py-1.5 rounded-lg bg-[#FCFBF7] hover:bg-[#F4EFE2] border border-[#DFD7C5] text-[11px] font-semibold text-[#121224] cursor-pointer disabled:opacity-50 transition-colors"
            >
              Pilih Sumber Tersedia ({readySources.length})
            </button>
            {onOpenSettings && (
              <button
                type="button"
                onClick={onOpenSettings}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#FCFBF7] hover:bg-[#F4EFE2] border border-[#E6C685] text-[11px] font-semibold text-[#5C3B09] cursor-pointer transition-colors"
              >
                <Sliders className="w-3 h-3" />
                <span>Buka Pengaturan Sumber Data</span>
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
