'use client';

import React from 'react';

export interface InputProps
  extends React.InputHTMLAttributes<HTMLInputElement> {
  leadingIcon?: React.ReactNode;
}

export function Input({
  leadingIcon,
  className = '',
  ...rest
}: InputProps) {
  if (leadingIcon) {
    return (
      <div className="relative flex items-center w-full">
        <span className="absolute left-3 text-[#52525B] pointer-events-none inline-flex">
          {leadingIcon}
        </span>
        <input
          className={`w-full bg-white border border-[#E4E4E7] focus:border-[#18181B] rounded-lg pl-9 pr-3 py-2 text-xs text-[#111111] placeholder:text-zinc-400 focus:outline-none transition-colors ${className}`}
          {...rest}
        />
      </div>
    );
  }
  return (
    <input
      className={`w-full bg-white border border-[#E4E4E7] focus:border-[#18181B] rounded-lg px-3 py-2 text-xs text-[#111111] placeholder:text-zinc-400 focus:outline-none transition-colors ${className}`}
      {...rest}
    />
  );
}

export function Textarea({
  className = '',
  ...rest
}: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      className={`w-full bg-white border border-[#E4E4E7] focus:border-[#18181B] rounded-lg px-3 py-2 text-xs text-[#111111] placeholder:text-zinc-400 focus:outline-none transition-colors ${className}`}
      {...rest}
    />
  );
}

export function Select({
  className = '',
  children,
  ...rest
}: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      className={`bg-white border border-[#E4E4E7] focus:border-[#18181B] rounded-lg px-3 py-2 text-xs text-[#111111] font-medium focus:outline-none cursor-pointer transition-colors ${className}`}
      {...rest}
    >
      {children}
    </select>
  );
}
