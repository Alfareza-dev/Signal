'use client';

import React from 'react';
import {
  getChannelReadiness,
  SourcePlatform,
  WorkspaceSettings,
} from '@signal/shared';
import { AlertTriangle, CheckCircle2, Sliders } from 'lucide-react';
import { SourceIcon } from './SourceBadge';

export const SCRAPABLE_CHANNELS: SourcePlatform[] = [
  'Play Store',
  'Jurnal (OpenAlex)',
  'X / Twitter',
  'Instagram',
  'TikTok',
  'Threads',
];

interface ChannelSelectorGuardProps {
  selectedSources: SourcePlatform[];
  onChange: (next: SourcePlatform[]) => void;
  settings: WorkspaceSettings;
  disabled?: boolean;
  onOpenSettings?: () => void;
}

export function ChannelSelectorGuard({
  selectedSources,
  onChange,
  settings,
  disabled = false,
  onOpenSettings,
}: ChannelSelectorGuardProps) {
  const readinessMap = SCRAPABLE_CHANNELS.map((src) => ({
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
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        {readinessMap.map((item) => {
          const checked = selectedSources.includes(item.source);
          return (
            <label
              key={item.source}
              className={`flex items-center justify-between gap-2 px-3 py-2 rounded-xl border-[1.5px] transition-colors cursor-pointer ${
                checked
                  ? 'bg-[#FAF6F0] border-[#18181B]'
                  : 'bg-[#F4EFE2] border-[#18181B]/25 opacity-80 hover:opacity-100'
              } ${disabled ? 'pointer-events-none opacity-60' : ''}`}
            >
              <span className="flex items-center gap-2 min-w-0">
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={disabled}
                  onChange={() => toggleSource(item.source)}
                  className="accent-[#1A1AFF] w-3.5 h-3.5 rounded cursor-pointer shrink-0"
                />
                <SourceIcon source={item.source} className="w-3.5 h-3.5 shrink-0" />
                <span className="text-xs font-semibold text-[#18181B] truncate">
                  {item.source}
                </span>
              </span>

              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border shrink-0 ${
                  item.ready
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                    : item.reason === 'disabled'
                    ? 'bg-zinc-100 text-zinc-700 border-zinc-300'
                    : 'bg-amber-50 text-amber-800 border-amber-300'
                }`}
              >
                {item.ready ? (
                  <CheckCircle2 className="w-2.5 h-2.5" />
                ) : (
                  <AlertTriangle className="w-2.5 h-2.5" />
                )}
                <span>{item.badgeLabel}</span>
              </span>
            </label>
          );
        })}
      </div>

      {selectedUnready.length > 0 && (
        <div className="rounded-xl border-[1.5px] border-amber-400 bg-amber-50 px-3.5 py-2.5 space-y-2 text-xs text-amber-950">
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-700 mt-0.5 shrink-0" />
            <p className="leading-relaxed">
              Kanal{' '}
              <span className="font-semibold">
                {selectedUnready.map((u) => u.source).join(', ')}
              </span>{' '}
              berstatus <strong>Belum Terhubung / Nonaktif</strong> dan akan
              dilewati saat scraping sebelum sesi/cookie dihubungkan di
              Pengaturan.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 pl-6">
            <button
              type="button"
              disabled={disabled || readySources.length === 0}
              onClick={() => onChange(readySources)}
              className="px-2.5 py-1 rounded-lg bg-[#FAF6F0] hover:bg-[#EAE5D6] border border-[#18181B] text-[11px] font-bold text-[#18181B] cursor-pointer disabled:opacity-50"
            >
              Pilih Kanal yang Siap Saja ({readySources.length})
            </button>
            {onOpenSettings && (
              <button
                type="button"
                onClick={onOpenSettings}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white hover:bg-amber-100 border border-amber-400 text-[11px] font-semibold text-amber-900 cursor-pointer"
              >
                <Sliders className="w-3 h-3" />
                <span>Buka Pengaturan Kanal →</span>
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
