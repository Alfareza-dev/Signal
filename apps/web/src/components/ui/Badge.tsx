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
  neutral: 'bg-[#FBF8F0] text-[#121224] border-[#121224]',
  accent: 'bg-[#1A1AFF] text-[#FBF8F0] border-[#1A1AFF]',
  success: 'bg-[#E3E2FB] text-[#1A1AFF] border-[#1A1AFF]',
  warning: 'bg-amber-50 text-amber-900 border-amber-700/40',
  danger: 'bg-rose-50 text-rose-800 border-rose-700/40',
  outline: 'bg-[#FBF8F0] text-[#5B5A6E] border-[#B9B6CC]',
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
