'use client';

import React from 'react';
import { Cpu, Loader2, Settings2 } from 'lucide-react';
import { AiExecutionOverrideMode, WorkspaceSettings } from '@/types/problemhub';
import {
  getAiModeTooltips,
  getSelectedAiModelBadge,
} from '@/lib/workspaceDefaults';

interface AiActionControlProps {
  settings?: WorkspaceSettings;
  mode?: AiExecutionOverrideMode;
  onModeChange?: (next: AiExecutionOverrideMode) => void;
  onExecute: (mode: AiExecutionOverrideMode) => void | Promise<void>;
  onOpenSettings?: () => void;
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
  onExecute,
  onOpenSettings,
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
  const modelBadge = getSelectedAiModelBadge(settings, 'external');

  const btnSizeCls =
    size === 'sm' ? 'px-3 py-1 text-xs min-h-[28px]' : 'px-3.5 py-1.5 text-xs min-h-[30px]';

  const btnToneCls = isLoading
    ? 'bg-blue-50/90 text-blue-700 border border-blue-200/80 font-medium cursor-wait'
    : variant === 'primary'
    ? 'bg-[#1D28F2] hover:bg-[#1520D6] text-white font-semibold border border-transparent cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed'
    : 'bg-[#EFE9DA] hover:bg-[#E5DDC8] text-[#121224] font-semibold border border-[#DFD8C8]/70 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed';

  return (
    <div className="inline-flex flex-wrap items-center gap-1 rounded-full border border-[#DFD8C8] bg-[#FCFBF8] p-1 shadow-xs">
      {showModelBadge && (
        <>
          {modelBadge.isUnconfigured && onOpenSettings ? (
            <button
              type="button"
              onClick={onOpenSettings}
              title="Klik untuk mengatur API Key atau Endpoint LLM Eksternal"
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border bg-amber-50 hover:bg-amber-100 border-amber-200 text-[11px] font-semibold text-amber-800 max-w-[260px] truncate cursor-pointer transition-colors"
            >
              <Settings2 className="w-3 h-3 shrink-0" aria-hidden="true" />
              <span className="truncate">Atur LLM Eksternal →</span>
            </button>
          ) : (
            <span
              title={tooltips.external}
              className={`hidden sm:inline-flex items-center px-2.5 py-1 rounded-full font-mono text-[11px] font-medium max-w-[280px] truncate ${
                modelBadge.isUnconfigured
                  ? 'bg-amber-50/90 border border-amber-200 text-amber-800'
                  : 'bg-[#F3F5FF] text-[#1D28F2]'
              }`}
            >
              {modelBadge.label}
            </span>
          )}
          <span
            aria-hidden="true"
            className="hidden sm:block h-4 w-px bg-[#E5DEC9] mx-0.5 shrink-0"
          />
        </>
      )}

      <button
        type="button"
        disabled={disabled || isLoading}
        onClick={() => void onExecute('external')}
        title={title || tooltips.external}
        className={`inline-flex items-center gap-1.5 rounded-full transition-colors whitespace-nowrap ${btnSizeCls} ${btnToneCls}`}
      >
        {isLoading ? (
          <Loader2
            className="w-3.5 h-3.5 animate-spin text-blue-600 shrink-0"
            aria-hidden="true"
          />
        ) : (
          <Cpu
            className={`w-3.5 h-3.5 shrink-0 ${
              variant === 'primary' ? 'text-white' : 'text-[#1D28F2]'
            }`}
            aria-hidden="true"
          />
        )}
        <span>{isLoading ? loadingLabel : buttonLabel}</span>
      </button>

      {extraActions && (
        <>
          <span
            aria-hidden="true"
            className="hidden sm:block h-4 w-px bg-[#E5DEC9] mx-0.5 shrink-0"
          />
          {extraActions}
        </>
      )}
    </div>
  );
}
