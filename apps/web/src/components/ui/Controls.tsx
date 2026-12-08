'use client';

import React from 'react';

export interface SwitchProps {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled?: boolean;
  ariaLabel?: string;
}

export function Switch({
  checked,
  onCheckedChange,
  disabled = false,
  ariaLabel,
}: SwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={() => onCheckedChange(!checked)}
      className={`relative inline-flex h-6 w-11 shrink-0 rounded-full border border-[#DFD7C5] transition-colors cursor-pointer disabled:opacity-50 ${
        checked ? 'bg-[#1D28F2] border-[#1D28F2]' : 'bg-[#EFE9DA]'
      }`}
    >
      <span
        className={`inline-block h-4.5 w-4.5 mt-[1px] ml-[1px] rounded-full bg-[#FCFBF7] border border-[#DFD7C5] transform transition-transform ${
          checked ? 'translate-x-5' : 'translate-x-0'
        }`}
      />
    </button>
  );
}

export interface SliderProps {
  min: number;
  max: number;
  step?: number;
  value: number;
  onChange: (value: number) => void;
  className?: string;
}

export function Slider({
  min,
  max,
  step = 1,
  value,
  onChange,
  className = '',
}: SliderProps) {
  return (
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={(e) => onChange(parseFloat(e.target.value))}
      className={`w-full accent-[#1A1AFF] cursor-pointer ${className}`}
    />
  );
}

export interface TabOption<T extends string> {
  id: T;
  label: string;
  count?: number;
}

export function Tabs<T extends string>({
  options,
  value,
  onChange,
  className = '',
}: {
  options: TabOption<T>[];
  value: T;
  onChange: (val: T) => void;
  className?: string;
}) {
  return (
    <div
      className={`inline-flex items-center rounded-full bg-[#EFE9DA] border border-[#DFD7C5] p-1 gap-0.5 ${className}`}
    >
      {options.map((opt) => {
        const active = opt.id === value;
        return (
          <button
            key={opt.id}
            type="button"
            onClick={() => onChange(opt.id)}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold transition-all cursor-pointer ${
              active
                ? 'bg-[#1D28F2] text-white'
                : 'text-[#121224] hover:bg-[#FCFBF7]/70'
            }`}
          >
            <span>{opt.label}</span>
            {opt.count !== undefined && (
              <span
                className={`text-[10.5px] font-mono tabular-nums ${
                  active ? 'text-[#FBF8F0]/75' : 'text-[#5B5A6E]'
                }`}
              >
                {opt.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
