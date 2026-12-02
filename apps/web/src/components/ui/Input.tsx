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
        <span className="absolute left-3.5 text-[#5B5A6E] pointer-events-none inline-flex">
          {leadingIcon}
        </span>
        <input
          className={`w-full bg-[#FBF8F0] border-[1.5px] border-[#121224] focus:border-[#1A1AFF] focus:ring-3 focus:ring-[#C9C8FF] rounded-xl pl-9 pr-3 py-2 text-xs text-[#121224] placeholder:text-[#6E6C80] focus:outline-none transition-all ${className}`}
          {...rest}
        />
      </div>
    );
  }
  return (
    <input
      className={`w-full bg-[#FBF8F0] border-[1.5px] border-[#121224] focus:border-[#1A1AFF] focus:ring-3 focus:ring-[#C9C8FF] rounded-xl px-3.5 py-2 text-xs text-[#121224] placeholder:text-[#6E6C80] focus:outline-none transition-all ${className}`}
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
      className={`w-full bg-[#FBF8F0] border-[1.5px] border-[#121224] focus:border-[#1A1AFF] focus:ring-3 focus:ring-[#C9C8FF] rounded-xl px-3.5 py-2.5 text-xs text-[#121224] placeholder:text-[#6E6C80] focus:outline-none transition-all ${className}`}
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
      className={`bg-[#FBF8F0] border-[1.5px] border-[#121224] focus:border-[#1A1AFF] focus:ring-3 focus:ring-[#C9C8FF] rounded-xl px-3 py-2 text-xs text-[#121224] font-medium focus:outline-none cursor-pointer transition-all ${className}`}
      {...rest}
    >
      {children}
    </select>
  );
}
