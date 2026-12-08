'use client';

import React from 'react';

export type BadgeVariant =
  | 'neutral'
  | 'accent'
  | 'success'
  | 'warning'
  | 'danger'
  | 'outline';

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?: BadgeVariant;
}

const BADGE_CLS: Record<BadgeVariant, string> = {
  neutral: 'bg-[#FCFBF7] text-[#121224] border-[#DFD7C5]',
  accent: 'bg-[#1D28F2] text-white border-[#1D28F2]',
  success: 'bg-[#DCDBFF]/70 text-[#1D28F2] border-[#1D28F2]/30',
  warning: 'bg-[#FDF6E7] text-[#5C3B09] border-[#E6C685]',
  danger: 'bg-rose-50 text-rose-800 border-rose-200',
  outline: 'bg-[#FCFBF7] text-[#5B5A6E] border-[#DFD7C5]',
};

export function Badge({
  variant = 'neutral',
  className = '',
  children,
  ...rest
}: BadgeProps) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border-[1.2px] font-mono text-[11px] font-medium leading-tight ${BADGE_CLS[variant]} ${className}`}
      {...rest}
    >
      {children}
    </span>
  );
}
