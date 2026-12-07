'use client';

import React, { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';

export interface DialogProps {
  open: boolean;
  onClose: () => void;
  title?: React.ReactNode;
  subtitle?: React.ReactNode;
  maxWidthClass?: string;
  bodyClassName?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
}

export function Dialog({
  open,
  onClose,
  title,
  subtitle,
  maxWidthClass = 'max-w-lg',
  bodyClassName = 'p-6',
  children,
  footer,
}: DialogProps) {
  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#121224]/45 backdrop-blur-[2px] p-4 sm:p-6"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full ${maxWidthClass} bg-[#FBF8F0] rounded-[20px] border-[1.5px] border-[#121224] shadow-[6px_6px_0_#121224] overflow-hidden flex flex-col max-h-[90vh]`}
      >
        {(title || subtitle) && (
          <div className="px-6 py-4 border-b-[1.5px] border-[#121224] bg-[#F4EFE2] flex items-start justify-between gap-4 shrink-0">
            <div className="min-w-0 space-y-1">
              {title && (
                <h3 className="text-[15px] leading-snug font-bold text-[#121224] disp">
                  {title}
                </h3>
              )}
              {subtitle && (
                <p className="text-xs leading-relaxed text-[#5B5A6E]">
                  {subtitle}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup dialog"
              className="w-8 h-8 rounded-xl text-[#5B5A6E] hover:text-[#121224] hover:bg-[#EAE5D6] flex items-center justify-center transition-colors cursor-pointer shrink-0 -mr-1 -mt-0.5"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        <div className={`flex-1 overflow-y-auto overscroll-contain ${bodyClassName}`}>
          {children}
        </div>

        {footer && (
          <div className="px-6 py-4 border-t-[1.5px] border-[#121224] bg-[#F4EFE2] flex flex-wrap items-center justify-end gap-2.5 shrink-0">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}

export interface DrawerProps {
  open: boolean;
  onClose: () => void;
  title?: React.ReactNode;
  subtitle?: React.ReactNode;
  widthClass?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
}

export function Drawer({
  open,
  onClose,
  title,
  subtitle,
  widthClass = 'max-w-lg',
  children,
  footer,
}: DrawerProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/25 backdrop-blur-[1px]">
      <div className="flex-1" onClick={onClose} />
      <aside
        className={`w-full ${widthClass} bg-[#FBF8F0] h-full border-l-[1.5px] border-[#121224] shadow-[-6px_0_0_rgba(18,18,36,0.12)] flex flex-col overflow-hidden`}
      >
        {(title || subtitle) && (
          <div className="px-6 py-4 border-b-[1.5px] border-[#121224] bg-[#F4EFE2] flex items-center justify-between gap-3 shrink-0">
            <div className="min-w-0">
              {title && (
                <h3 className="text-sm font-bold text-[#121224] disp truncate">
                  {title}
                </h3>
              )}
              {subtitle && (
                <p className="text-xs text-[#5B5A6E] truncate mt-0.5">
                  {subtitle}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup panel"
              className="p-1.5 rounded-xl text-[#5B5A6E] hover:text-[#121224] hover:bg-[#EAE5D6] transition-colors cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        <div className="flex-1 overflow-y-auto">{children}</div>

        {footer && (
          <div className="px-6 py-3.5 border-t-[1.5px] border-[#121224] bg-[#F4EFE2] flex items-center justify-end gap-2 shrink-0">
            {footer}
          </div>
        )}
      </aside>
    </div>
  );
}

export function DropdownMenu({
  trigger,
  children,
  align = 'left',
}: {
  trigger: (open: boolean, toggle: () => void) => React.ReactNode;
  children: (close: () => void) => React.ReactNode;
  align?: 'left' | 'right';
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handleClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener('mousedown', handleClick);
    return () => window.removeEventListener('mousedown', handleClick);
  }, [open]);

  return (
    <div ref={ref} className="relative inline-block">
      {trigger(open, () => setOpen((v) => !v))}
      {open && (
        <div
          className={`absolute top-full mt-1.5 z-40 min-w-[260px] bg-[#FBF8F0] rounded-[16px] border-[1.5px] border-[#121224] shadow-[4px_4px_0_#121224] overflow-hidden ${
            align === 'right' ? 'right-0' : 'left-0'
          }`}
        >
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  );
}

export function Tooltip({
  content,
  children,
}: {
  content: string;
  children: React.ReactNode;
}) {
  return (
    <span title={content} className="inline-flex">
      {children}
    </span>
  );
}
