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
  neutral: 'bg-zinc-100 text-[#18181B] border-[#E4E4E7]',
  accent: 'bg-[#18181B] text-white border-[#18181B]',
  success: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  warning: 'bg-amber-50 text-amber-800 border-amber-200',
  danger: 'bg-rose-50 text-rose-700 border-rose-200',
  outline: 'bg-white text-[#52525B] border-[#E4E4E7]',
};

export function Badge({
  variant = 'neutral',
  className = '',
  children,
  ...rest
}: BadgeProps) {
  return (
    <span
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-semibold leading-tight ${BADGE_CLS[variant]} ${className}`}
      {...rest}
    >
      {children}
    </span>
  );
}
