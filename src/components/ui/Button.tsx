'use client';

import React from 'react';
import { Loader2 } from 'lucide-react';

export type ButtonVariant =
  | 'primary'
  | 'secondary'
  | 'ghost'
  | 'destructive'
  | 'soft';
export type ButtonSize = 'sm' | 'md' | 'lg' | 'icon';

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  leadingIcon?: React.ReactNode;
  trailingIcon?: React.ReactNode;
}

const VARIANT_CLS: Record<ButtonVariant, string> = {
  primary:
    'bg-[#18181B] hover:bg-[#27272A] text-white border border-transparent shadow-xs',
  secondary:
    'bg-white hover:bg-zinc-50 text-[#18181B] border border-[#E4E4E7] hover:border-[#18181B]/40 shadow-2xs',
  ghost:
    'bg-transparent hover:bg-zinc-100 text-[#52525B] hover:text-[#18181B] border border-transparent',
  destructive:
    'bg-rose-600 hover:bg-rose-700 text-white border border-transparent shadow-xs',
  soft: 'bg-zinc-100 hover:bg-zinc-200 text-[#18181B] border border-[#E4E4E7]',
};

const SIZE_CLS: Record<ButtonSize, string> = {
  sm: 'h-7 px-2.5 text-[11px] gap-1.5 rounded-lg',
  md: 'h-8.5 px-3.5 text-xs gap-1.5 rounded-lg',
  lg: 'h-10 px-4 text-xs gap-2 rounded-lg',
  icon: 'h-8 w-8 p-0 rounded-lg justify-center',
};

export function Button({
  variant = 'secondary',
  size = 'md',
  loading = false,
  leadingIcon,
  trailingIcon,
  className = '',
  disabled,
  children,
  type = 'button',
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={`inline-flex items-center justify-center font-semibold transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus:outline-none focus-visible:ring-2 focus-visible:ring-[#18181B]/20 ${VARIANT_CLS[variant]} ${SIZE_CLS[size]} ${className}`}
      {...rest}
    >
      {loading ? (
        <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
      ) : (
        leadingIcon && <span className="shrink-0 inline-flex">{leadingIcon}</span>
      )}
      {children}
      {trailingIcon && (
        <span className="shrink-0 inline-flex">{trailingIcon}</span>
      )}
    </button>
  );
}
