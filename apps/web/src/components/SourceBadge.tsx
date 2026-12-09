'use client';

import React from 'react';
import { FileSpreadsheet } from 'lucide-react';
import { EmpathyQuadrant, FindingStatus, SourcePlatform } from '@/types/problemhub';

export function SourceIcon({
  source,
  className = 'w-4 h-4',
}: {
  source: SourcePlatform;
  className?: string;
}) {
  switch (source) {
    case 'X / Twitter':
      return (
        <svg
          viewBox="0 0 24 24"
          fill="#0F1419"
          className={className}
          aria-hidden="true"
        >
          <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
        </svg>
      );

    case 'Instagram':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <defs>
            <linearGradient id="ig-brand-grad" x1="2" y1="22" x2="22" y2="2" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#F58529" />
              <stop offset="35%" stopColor="#DD2A7B" />
              <stop offset="70%" stopColor="#8134AF" />
              <stop offset="100%" stopColor="#515BD4" />
            </linearGradient>
          </defs>
          <rect x="2" y="2" width="20" height="20" rx="5.5" fill="url(#ig-brand-grad)" />
          <rect
            x="6.2"
            y="6.2"
            width="11.6"
            height="11.6"
            rx="3.5"
            stroke="#FFFFFF"
            strokeWidth="1.6"
          />
          <circle cx="12" cy="12" r="2.7" stroke="#FFFFFF" strokeWidth="1.6" />
          <circle cx="15.8" cy="8.2" r="0.9" fill="#FFFFFF" />
        </svg>
      );

    case 'TikTok':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <rect x="2" y="2" width="20" height="20" rx="5.5" fill="#121224" />
          <path
            d="M14.2 6.5V14.3C14.2 15.8 13 17 11.5 17C10 17 8.8 15.8 8.8 14.3C8.8 12.8 10 11.6 11.5 11.6C11.8 11.6 12.1 11.7 12.3 11.8V9.6C12 9.5 11.8 9.5 11.5 9.5C8.9 9.5 6.8 11.6 6.8 14.3C6.8 16.9 8.9 19 11.5 19C14.1 19 16.2 16.9 16.2 14.3V10.1C17.1 10.8 18.2 11.2 19.3 11.2V9.1C17.6 9.1 16.2 7.9 16.2 6.5H14.2Z"
            fill="#FBF8F0"
          />
        </svg>
      );

    case 'Threads':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <rect x="2" y="2" width="20" height="20" rx="5.5" fill="#18181B" />
          <path
            d="M15.6 11.7C15.4 9.7 14.1 8.6 12.2 8.6C10.9 8.6 9.9 9.2 9.5 10.1L10.9 10.8C11.2 10.3 11.6 10 12.2 10C13.2 10 13.8 10.5 13.9 11.5C13.4 11.4 12.8 11.3 12.2 11.3C10.2 11.3 9 12.2 9 13.6C9 15 10.1 15.9 11.7 15.9C13.4 15.9 14.7 15 15.2 13.5C15.9 13.8 16.3 14.3 16.3 15C16.3 16.2 15 17.2 12.4 17.2C9.6 17.2 7.7 15.4 7.7 12.3C7.7 9.1 9.6 7.1 12.4 7.1C15.3 7.1 17.1 9 17.3 11.6L15.6 11.7ZM11.9 14.6C11 14.6 10.5 14.2 10.5 13.6C10.5 12.9 11.1 12.5 12.2 12.5C12.8 12.5 13.3 12.6 13.8 12.7C13.5 13.9 12.8 14.6 11.9 14.6Z"
            fill="#FBF8F0"
          />
        </svg>
      );

    case 'Facebook':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <rect x="2" y="2" width="20" height="20" rx="5.5" fill="#1877F2" />
          <path
            d="M13.55 20V13.1H15.85L16.2 10.4H13.55V8.68C13.55 7.9 13.77 7.36 14.9 7.36H16.32V4.95C16.07 4.92 15.23 4.84 14.25 4.84C12.2 4.84 10.8 6.09 10.8 8.4V10.4H8.48V13.1H10.8V20H13.55Z"
            fill="#FFFFFF"
          />
        </svg>
      );

    case 'Play Store':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <path
            d="M3.6 2.3C3.2 2.7 3 3.3 3 4.1V19.9C3 20.7 3.2 21.3 3.6 21.7L3.8 21.9L12.7 13V12.8V12.6L3.8 3.7L3.6 2.3Z"
            fill="#00D2FF"
          />
          <path
            d="M15.7 16L12.7 13V12.8V12.6L15.7 9.6L15.9 9.7L19.4 11.7C20.4 12.3 20.4 13.2 19.4 13.8L15.9 15.8L15.7 16Z"
            fill="#FFC900"
          />
          <path
            d="M15.9 15.8L12.7 12.8L3.6 21.7C4 22.1 4.6 22.1 5.4 21.7L15.9 15.8Z"
            fill="#FF3A44"
          />
          <path
            d="M15.9 9.7L5.4 3.8C4.6 3.4 4 3.4 3.6 3.8L12.7 12.8L15.9 9.7Z"
            fill="#00F076"
          />
        </svg>
      );

    case 'Jurnal (OpenAlex)':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <rect x="3" y="3" width="18" height="18" rx="4" fill="#B91C1C" />
          <path
            d="M7.5 7.5H11.5C12.3 7.5 13 8.1 13 9V16.5C12.4 16.1 11.7 15.9 11 15.9H7.5V7.5Z"
            fill="#FFFFFF"
            fillOpacity="0.95"
          />
          <path
            d="M16.5 7.5H12.5C11.7 7.5 11 8.1 11 9V16.5C11.6 16.1 12.3 15.9 13 15.9H16.5V7.5Z"
            fill="#FEE2E2"
          />
        </svg>
      );

    case 'CSV / Manual':
      return <FileSpreadsheet className={`${className} text-amber-600`} />;
  }
}

export function SourceBadge({ source }: { source: SourcePlatform }) {
  const styles: Record<SourcePlatform, string> = {
    'X / Twitter': 'bg-slate-100 text-slate-800 border-slate-200/80',
    Instagram: 'bg-pink-50 text-pink-700 border-pink-200/70',
    TikTok: 'bg-zinc-100 text-zinc-900 border-zinc-300/80',
    Threads: 'bg-stone-100 text-stone-800 border-stone-300/80',
    Facebook: 'bg-blue-50 text-blue-800 border-blue-200/80',
    'Play Store': 'bg-emerald-50 text-emerald-700 border-emerald-200/70',
    'Jurnal (OpenAlex)': 'bg-red-50 text-red-800 border-red-200/70',
    'CSV / Manual': 'bg-amber-50 text-amber-700 border-amber-200/70',
  };

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] font-medium ${styles[source]}`}
    >
      <SourceIcon source={source} className="w-3.5 h-3.5 shrink-0" />
      <span>{source}</span>
    </span>
  );
}

export function StatusIcon({
  status,
  className = 'w-4 h-4',
}: {
  status: FindingStatus;
  className?: string;
}) {
  switch (status) {
    case 'Raw / Perlu Triage':
      return (
        <svg viewBox="0 0 16 16" fill="none" className={`${className} text-[#5B5A6E]`} aria-hidden="true">
          <circle cx="8" cy="8" r="6" stroke="currentColor" strokeWidth="1.5" strokeDasharray="2.5 2" />
        </svg>
      );
    case 'Pain Point':
      return (
        <svg viewBox="0 0 16 16" fill="none" className={`${className} text-[#0000FF]`} aria-hidden="true">
          <circle cx="8" cy="8" r="6" stroke="currentColor" strokeWidth="1.5" />
          <path d="M8 2 A6 6 0 0 1 8 14 Z" fill="currentColor" />
        </svg>
      );
    case 'Workaround':
      return (
        <svg viewBox="0 0 16 16" fill="none" className={`${className} text-[#E9B949]`} aria-hidden="true">
          <circle cx="8" cy="8" r="6" stroke="currentColor" strokeWidth="1.5" />
          <path d="M8 2 A6 6 0 1 1 2 8 L8 8 Z" fill="currentColor" />
        </svg>
      );
    case 'Positif / Delighter':
      return (
        <svg viewBox="0 0 16 16" fill="none" className={`${className} text-emerald-500`} aria-hidden="true">
          <circle cx="8" cy="8" r="6" fill="currentColor" fillOpacity="0.18" stroke="currentColor" strokeWidth="1.5" />
          <path d="M5.2 8.2L7.1 10.1L11 6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case 'Noise / Archived':
      return (
        <svg viewBox="0 0 16 16" fill="none" className={`${className} text-[#5B5A6E]`} aria-hidden="true">
          <circle cx="8" cy="8" r="6" stroke="currentColor" strokeWidth="1.5" />
          <path d="M5.2 5.2L10.8 10.8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      );
  }
}

export function getLabelColorClass(label: string): string {
  const palette = [
    'bg-[#F8F8F6] text-[#1D28F2] border-[#1D28F2]/30',
    'bg-amber-50 text-amber-700 border-amber-200/60',
    'bg-purple-50 text-purple-700 border-purple-200/60',
    'bg-emerald-50 text-emerald-700 border-emerald-200/60',
    'bg-rose-50 text-rose-700 border-rose-200/60',
    'bg-amber-50 text-amber-700 border-amber-200/60',
  ];
  let hash = 0;
  for (let i = 0; i < label.length; i++) {
    hash = label.charCodeAt(i) + ((hash << 5) - hash);
  }
  return palette[Math.abs(hash) % palette.length];
}

export function getQuadrantBadgeClass(quadrant: EmpathyQuadrant): string {
  switch (quadrant) {
    case 'Says':
      return 'bg-orange-50 text-orange-700 border-orange-200/70';
    case 'Thinks':
      return 'bg-violet-50 text-violet-700 border-violet-200/70';
    case 'Feels':
      return 'bg-rose-50 text-rose-700 border-rose-200/70';
    case 'Does':
      return 'bg-emerald-50 text-emerald-700 border-emerald-200/70';
  }
}
