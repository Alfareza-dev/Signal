'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Info } from 'lucide-react';

interface InfoTooltipProps {
  text: string;
  label?: string;
  position?: 'top' | 'bottom';
  className?: string;
}

export function InfoTooltip({
  text,
  label = 'Penjelasan istilah',
  position = 'top',
  className = '',
}: InfoTooltipProps) {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number } | null>(
    null
  );
  const rootRef = useRef<HTMLSpanElement>(null);

  const updateCoords = useCallback(() => {
    if (!rootRef.current || typeof window === 'undefined') return;
    const rect = rootRef.current.getBoundingClientRect();
    const halfWidth = 112;
    const clampedLeft = Math.min(
      window.innerWidth - halfWidth - 12,
      Math.max(halfWidth + 12, rect.left + rect.width / 2)
    );
    const resolvedTop =
      position === 'bottom' ? rect.bottom + 8 : rect.top - 8;
    setCoords({ top: resolvedTop, left: clampedLeft });
  }, [position]);

  useEffect(() => {
    if (!open) return;
    updateCoords();
    const onDocClick = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    const onScrollOrResize = () => updateCoords();
    document.addEventListener('mousedown', onDocClick);
    window.addEventListener('keydown', onKey);
    window.addEventListener('scroll', onScrollOrResize, true);
    window.addEventListener('resize', onScrollOrResize);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', onScrollOrResize, true);
      window.removeEventListener('resize', onScrollOrResize);
    };
  }, [open, updateCoords]);

  return (
    <span
      ref={rootRef}
      className={`relative inline-flex items-center align-middle ${className}`}
      onMouseEnter={() => {
        updateCoords();
        setOpen(true);
      }}
      onMouseLeave={() => setOpen(false)}
      onClick={(e) => e.stopPropagation()}
    >
      <span
        role="button"
        tabIndex={0}
        aria-label={label}
        aria-expanded={open}
        title={text}
        onClick={(e) => {
          e.stopPropagation();
          updateCoords();
          setOpen((v) => !v);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            e.stopPropagation();
            updateCoords();
            setOpen((v) => !v);
          }
        }}
        onFocus={() => {
          updateCoords();
          setOpen(true);
        }}
        onBlur={() => setOpen(false)}
        className="inline-flex items-center justify-center w-4 h-4 rounded-full text-current opacity-75 hover:opacity-100 focus:opacity-100 focus:outline-none cursor-help transition-opacity"
      >
        <Info className="w-3.5 h-3.5" aria-hidden="true" />
      </span>

      {open &&
        coords &&
        typeof document !== 'undefined' &&
        createPortal(
          <span
            role="tooltip"
            style={{
              position: 'fixed',
              top: coords.top,
              left: coords.left,
              transform:
                position === 'bottom'
                  ? 'translate(-50%, 0)'
                  : 'translate(-50%, -100%)',
            }}
            className="pointer-events-none z-[9999] w-56 px-2.5 py-2 rounded-lg bg-[#121224] text-[#FCFBF7] border border-[#2B2B44] shadow-[0_10px_24px_rgba(18,18,36,0.28)] text-[11px] font-normal leading-relaxed text-left whitespace-normal"
          >
            {text}
          </span>,
          document.body
        )}
    </span>
  );
}
