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
    'bg-[#1D28F2] hover:bg-[#1520D6] text-white border border-[#1D28F2]',
  secondary:
    'bg-[#FCFBF7] hover:bg-[#EFE9DA] text-[#121224] border border-[#DFD7C5]',
  ghost:
    'bg-transparent hover:bg-[#F4EFE2] text-[#5B5A6E] hover:text-[#121224] border border-transparent',
  destructive:
    'bg-rose-600 hover:bg-rose-700 text-white border border-rose-700',
  soft: 'bg-[#F4EFE2] hover:bg-[#DCDBFF]/60 text-[#121224] border border-[#DFD7C5]',
};

const SIZE_CLS: Record<ButtonSize, string> = {
  sm: 'h-8 px-3 text-[11px] gap-1.5 rounded-xl',
  md: 'h-9 px-3.5 text-xs gap-1.5 rounded-xl',
  lg: 'h-11 px-4 text-[13px] gap-2 rounded-xl',
  icon: 'h-9 w-9 p-0 rounded-xl justify-center',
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
