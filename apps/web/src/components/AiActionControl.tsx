'use client';

import React from 'react';
import { Cpu, Loader2 } from 'lucide-react';
import { AiExecutionOverrideMode, WorkspaceSettings } from '@/types/problemhub';
import {
  getAiModeTooltips,
  getSelectedAiModelBadge,
} from '@/lib/workspaceDefaults';

interface AiActionControlProps {
  settings?: WorkspaceSettings;
  mode: AiExecutionOverrideMode;
  onModeChange: (next: AiExecutionOverrideMode) => void;
  onExecute: (mode: AiExecutionOverrideMode) => void | Promise<void>;
  buttonLabel: string;
  loadingLabel?: string;
  isLoading?: boolean;
  disabled?: boolean;
  variant?: 'primary' | 'secondary';
  size?: 'sm' | 'md';
  title?: string;
  showModelBadge?: boolean;
  extraActions?: React.ReactNode;
}

export function AiActionControl({
  settings,
  mode,
  onModeChange,
  onExecute,
  buttonLabel,
  loadingLabel = 'Memproses…',
  isLoading = false,
  disabled = false,
  variant = 'primary',
  size = 'md',
  title,
  showModelBadge = false,
  extraActions,
}: AiActionControlProps) {
  const tooltips = getAiModeTooltips(settings);
  const modelBadge = getSelectedAiModelBadge(settings, mode);

  const btnSizeCls =
    size === 'sm' ? 'px-2.5 py-1.5 text-xs' : 'px-3 py-1.5 text-xs';
  const toggleSizeCls =
    size === 'sm' ? 'px-2 py-1 text-[11px]' : 'px-2.5 py-1 text-[11px]';

  const btnToneCls =
    variant === 'primary'
      ? 'bg-[#1D28F2] hover:bg-[#1520D6] text-white border border-transparent'
      : 'bg-[#EFE9DA] hover:bg-[#E5DDC8] text-[#121224] border border-[#D5CCB8]';

  return (
    <div className="inline-flex flex-wrap items-center gap-1.5 rounded-xl border border-[#DFD7C5] bg-[#FCFBF7] p-1">
      <div
        role="group"
        aria-label="Pilih mesin AI"
        className="inline-flex items-center rounded-lg bg-[#EFE9DA] border border-[#DFD7C5] p-0.5"
      >
        <button
          type="button"
          disabled={isLoading}
          aria-pressed={mode === 'local'}
          onClick={() => onModeChange('local')}
          title={tooltips.local}
          className={`${toggleSizeCls} rounded-[7px] font-semibold transition-all cursor-pointer disabled:opacity-60 whitespace-nowrap ${
            mode === 'local'
              ? 'bg-[#121224] text-[#FCFBF7] shadow-xs'
              : 'text-[#5B5A6E] hover:text-[#121224] hover:bg-[#E6DEC8]/60'
          }`}
        >
          AI Lokal
        </button>
        <button
          type="button"
          disabled={isLoading}
          aria-pressed={mode === 'external'}
          onClick={() => onModeChange('external')}
          title={tooltips.external}
          className={`${toggleSizeCls} rounded-[7px] font-semibold transition-all cursor-pointer disabled:opacity-60 whitespace-nowrap ${
            mode === 'external'
              ? 'bg-[#1D28F2] text-white shadow-xs'
              : 'text-[#5B5A6E] hover:text-[#121224] hover:bg-[#E6DEC8]/60'
          }`}
        >
          AI Eksternal
        </button>
      </div>

      {showModelBadge && (
        <span
          title={mode === 'local' ? tooltips.local : tooltips.external}
          className={`hidden sm:inline-flex items-center px-2 py-1 rounded-lg border font-mono text-[10.5px] font-medium max-w-[230px] truncate ${
            mode === 'external'
              ? modelBadge.isUnconfigured
                ? 'bg-amber-50 border-amber-200 text-amber-800'
                : 'bg-[#EEF0FF] border-[#CFD6FF] text-[#1D28F2]'
              : 'bg-[#F4EFE2] border-[#DFD7C5] text-[#5B5A6E]'
          }`}
        >
          {modelBadge.label}
        </span>
      )}

      <button
        type="button"
        disabled={disabled || isLoading}
        onClick={() => void onExecute(mode)}
        title={title || (mode === 'local' ? tooltips.local : tooltips.external)}
        className={`inline-flex items-center gap-1.5 rounded-lg font-semibold transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap ${btnSizeCls} ${btnToneCls}`}
      >
        {isLoading ? (
          <Loader2
            className={`w-3.5 h-3.5 animate-spin ${
              variant === 'primary' ? 'text-white' : 'text-[#1D28F2]'
            }`}
            aria-hidden="true"
          />
        ) : (
          <Cpu
            className={`w-3.5 h-3.5 ${
              variant === 'primary' ? 'text-white' : 'text-[#1D28F2]'
            }`}
            aria-hidden="true"
          />
        )}
        <span>{isLoading ? loadingLabel : buttonLabel}</span>
      </button>

      {extraActions}
    </div>
  );
}
