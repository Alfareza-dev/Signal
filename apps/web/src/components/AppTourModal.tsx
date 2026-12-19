'use client';

import React, { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Compass,
  FileText,
  FolderPlus,
  KeyRound,
  Layers,
  ListChecks,
  MessageSquare,
  Plug,
  Plus,
  Sliders,
  Tags,
  X,
} from 'lucide-react';

export const APP_TOUR_STORAGE_KEY = 'signal_app_tour_completed_v1';

export type AppTourMode = 'onboarding' | 'workspace';

export type AppTourWorkspaceTab =
  | 'Keyword'
  | 'Hasil Temuan'
  | 'Empathy Map'
  | 'AI Synthesis'
  | 'Human Talk'
  | 'MoSCoW'
  | 'Resume';

export interface AppTourNavigationTarget {
  adminView: 'settings' | 'threshold' | null;
  settingsSection?: 'ai-engine' | 'scraping-worker';
  tab?: AppTourWorkspaceTab;
  openSidebar?: boolean;
}

type PreferredPlacement = 'right' | 'bottom' | 'left' | 'top';

interface TourStep {
  id: string;
  tag: string;
  title: string;
  description: string;
  tip: string;
  targets: string[];
  preferredPlacement: PreferredPlacement;
  nav: AppTourNavigationTarget;
  Icon: React.ComponentType<{ className?: string; 'aria-hidden'?: boolean }>;
}

const ONBOARDING_STEPS: TourStep[] = [
  {
    id: 'onboarding-settings',
    tag: 'Persiapan 1 dari 3 · Koneksi & AI',
    title: 'Siapkan AI Eksternal & Sumber Data',
    description:
      'Buka menu Pengaturan untuk mengisi API Key atau Endpoint AI Eksternal (dipakai untuk pelabelan otomatis, Empathy Map, AI Synthesis, & Human Talk) serta menyambungkan extension Signal Connector.',
    tip: 'Filter lokal MiniLM & anti-spam otomatis aktif di server, sedangkan AI Eksternal wajib diisi untuk analisis mendalam.',
    targets: ['[data-tour="sidebar-settings"]'],
    preferredPlacement: 'right',
    nav: {
      adminView: 'settings',
      settingsSection: 'ai-engine',
      openSidebar: true,
    },
    Icon: Plug,
  },
  {
    id: 'onboarding-threshold',
    tag: 'Persiapan 2 dari 3 · Kurasi Awal',
    title: 'Atur Bobot & Filter Noise',
    description:
      'Menu Aturan & Bobot Penilaian menentukan skor relevansi tiap temuan, mendeteksi @mention langsung, serta menyaring kata kunci promosi atau spam sebelum masuk ke bahan analisa.',
    tip: 'Sesuaikan daftar kata noise sesuai industri agar data yang lolos kurasi lebih bersih.',
    targets: ['[data-tour="sidebar-threshold"]'],
    preferredPlacement: 'right',
    nav: {
      adminView: 'threshold',
      openSidebar: true,
    },
    Icon: Sliders,
  },
  {
    id: 'onboarding-create-project',
    tag: 'Persiapan 3 dari 3 · Mulai Riset',
    title: 'Buat Project Riset Pertama',
    description:
      'Setelah konfigurasi siap, klik tombol ini untuk membuat project baru, memilih kanal data (Play Store, X, TikTok, Instagram, Threads, Facebook, OpenAlex), dan langsung menarik opini pengguna.',
    tip: 'Setelah masuk ke dalam project, Anda bisa membuka "? Panduan" lagi kapan saja untuk tur langkah demi langkah tiap tab analisis.',
    targets: [
      '[data-tour="empty-new-project-btn"]',
      '[data-tour="header-new-project-btn"]',
      '[data-tour="sidebar-new-project"]',
    ],
    preferredPlacement: 'bottom',
    nav: {
      adminView: null,
      openSidebar: false,
    },
    Icon: FolderPlus,
  },
];

const WORKSPACE_STEPS: TourStep[] = [
  {
    id: 'workspace-keyword',
    tag: 'Alur 1 dari 7 · Penarikan Data',
    title: 'Tab Keyword & Penarikan Multi-Kanal',
    description:
      'Tambahkan keyword pencarian, link aplikasi Play Store, atau @akun target lalu tarik data langsung dari kanal aktif. Anda juga bisa memantau progres dan log penarikan per sumber di sini.',
    tip: 'Gunakan tombol "Tambah Keyword" untuk menambah topik riset baru atau menjadwalkan penarikan berkala.',
    targets: ['[data-tour="keyword-primary-action"]', '[data-tour="tab-keyword"]'],
    preferredPlacement: 'bottom',
    nav: {
      adminView: null,
      tab: 'Keyword',
      openSidebar: false,
    },
    Icon: KeyRound,
  },
  {
    id: 'workspace-findings',
    tag: 'Alur 2 dari 7 · Kurasi Sentimen',
    title: 'Tab Hasil Temuan & Bahan Analisa',
    description:
      'Pilah temuan menjadi Pain Point, Workaround, atau Positif. Gunakan menu "Aksi & AI" untuk Saring Noise instan maupun Labeli Otomatis AI, lalu centang "Sertakan ke Analisa" pada kutipan terpilih.',
    tip: 'Hanya temuan yang dicentang "Sertakan ke Analisa" yang diteruskan ke Empathy Map, AI Synthesis, MoSCoW, dan Resume.',
    targets: ['[data-tour="findings-primary-action"]', '[data-tour="tab-findings"]'],
    preferredPlacement: 'bottom',
    nav: {
      adminView: null,
      tab: 'Hasil Temuan',
      openSidebar: false,
    },
    Icon: Tags,
  },
  {
    id: 'workspace-empathy',
    tag: 'Alur 3 dari 7 · Peta Empati',
    title: 'Tab Empathy Map (Says, Thinks, Feels, Does)',
    description:
      'Kelompokkan kutipan pengguna ke empat kuadran empati untuk memahami gejala, dugaan, emosi, dan tindakan pengguna secara menyeluruh.',
    tip: 'Klik "Auto-Isi Kuadran" untuk memetakan temuan aktif secara bertahap lewat AI Eksternal.',
    targets: ['[data-tour="empathy-primary-action"]', '[data-tour="tab-empathy"]'],
    preferredPlacement: 'bottom',
    nav: {
      adminView: null,
      tab: 'Empathy Map',
      openSidebar: false,
    },
    Icon: Layers,
  },
  {
    id: 'workspace-synthesis',
    tag: 'Alur 4 dari 7 · Pengelompokan & Ringkasan',
    title: 'Tab AI Synthesis',
    description:
      'Sistem mengelompokkan temuan berdekatan secara otomatis menjadi klaster topik. Pilih klaster yang relevan lalu jalankan "Generate Sintesis AI" untuk menyusun ringkasan masalah dan kandidat poin.',
    tip: 'Anda juga bisa membuat klaster manual atau menggabungkan topik sebelum disintesis oleh AI.',
    targets: ['[data-tour="synthesis-primary-action"]', '[data-tour="tab-synthesis"]'],
    preferredPlacement: 'bottom',
    nav: {
      adminView: null,
      tab: 'AI Synthesis',
      openSidebar: false,
    },
    Icon: Layers,
  },
  {
    id: 'workspace-humantalk',
    tag: 'Alur 5 dari 7 · Validasi Peneliti',
    title: 'Tab Human Talk & Cek Bukti',
    description:
      'Tinjau akurasi poin hasil sintesis AI bersama tim, cek kutipan bukti asli per poin, lakukan diskusi dengan asisten AI, atau setujui perubahan kategori prioritas secara manual.',
    tip: 'Pertahankan kontrol penuh peneliti: setiap poin bisa diedit, divalidasi, atau ditautkan ulang ke bukti temuan.',
    targets: ['[data-tour="tab-humantalk"]'],
    preferredPlacement: 'bottom',
    nav: {
      adminView: null,
      tab: 'Human Talk',
      openSidebar: false,
    },
    Icon: MessageSquare,
  },
  {
    id: 'workspace-moscow',
    tag: 'Alur 6 dari 7 · Prioritas Rencana',
    title: 'Tab Prioritas MoSCoW',
    description:
      'Susun poin hasil validasi ke dalam empat kolom keputusan: Must-Have, Should-Have, Could-Have, dan Won\'t-Have agar tim produk tahu apa yang harus dikerjakan lebih dulu.',
    tip: 'Anda dapat memindahkan kartu antar kolom atau menambahkan item rencana manual sesuai roadmap tim.',
    targets: ['[data-tour="tab-moscow"]'],
    preferredPlacement: 'bottom',
    nav: {
      adminView: null,
      tab: 'MoSCoW',
      openSidebar: false,
    },
    Icon: ListChecks,
  },
  {
    id: 'workspace-resume',
    tag: 'Alur 7 dari 7 · Laporan Akhir',
    title: 'Tab Resume & Ekspor Laporan',
    description:
      'Lihat ringkasan eksekutif seluruh temuan, grafik distribusi sentimen, Empathy Map, hingga prioritas MoSCoW, lalu cetak atau ekspor sebagai dokumen PDF maupun Markdown.',
    tip: 'Gunakan tombol "? Panduan" di bilah atas kapan saja bila ingin mengulang tur interaktif ini.',
    targets: ['[data-tour="tab-resume"]'],
    preferredPlacement: 'bottom',
    nav: {
      adminView: null,
      tab: 'Resume',
      openSidebar: false,
    },
    Icon: FileText,
  },
];

interface SpotlightRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

interface PopoverCoords {
  top: number;
  left: number;
  /** Set when the card must shrink to fit beside the target without covering it. */
  maxHeight?: number;
}

const SPOTLIGHT_PADDING = 8;
const VIEWPORT_MARGIN = 16;
const POPOVER_GAP = 14;

function findVisibleTargetElement(selectors: string[]): HTMLElement | null {
  if (typeof document === 'undefined') return null;
  for (const selector of selectors) {
    const matches = Array.from(document.querySelectorAll<HTMLElement>(selector));
    for (const el of matches) {
      if (el.getClientRects().length === 0) continue;
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        return el;
      }
    }
  }
  return null;
}

function isRectInViewport(r: DOMRect): boolean {
  return r.bottom > 0 && r.top < window.innerHeight;
}

/**
 * Scroll the target into view. When the card cannot sit beside the target
 * (narrow viewport or a wide target), park the target near the top so the
 * card fits below it instead of being clamped on top of the highlight.
 */
function scrollTargetIntoView(
  el: HTMLElement,
  popWidth: number,
  behavior: ScrollBehavior
): void {
  const r = el.getBoundingClientRect();
  const sideFits =
    r.width + SPOTLIGHT_PADDING * 2 + POPOVER_GAP + popWidth + VIEWPORT_MARGIN * 2 <=
    window.innerWidth;
  if (!sideFits) {
    el.style.scrollMarginTop = '88px';
  }
  el.scrollIntoView({
    behavior,
    block: sideFits ? 'center' : 'start',
    inline: 'center',
  });
}

function clamp(val: number, min: number, max: number): number {
  if (max <= min) return min;
  return Math.min(Math.max(val, min), max);
}

function computePopoverCoords(
  spot: SpotlightRect | null,
  popWidth: number,
  popHeight: number,
  viewportW: number,
  viewportH: number,
  preferred: PreferredPlacement
): PopoverCoords {
  const maxLeft = Math.max(VIEWPORT_MARGIN, viewportW - popWidth - VIEWPORT_MARGIN);
  const maxTop = Math.max(VIEWPORT_MARGIN, viewportH - popHeight - VIEWPORT_MARGIN);

  if (!spot) {
    return {
      left: clamp(Math.round((viewportW - popWidth) / 2), VIEWPORT_MARGIN, maxLeft),
      top: clamp(Math.round((viewportH - popHeight) / 2), VIEWPORT_MARGIN, maxTop),
    };
  }

  const order: PreferredPlacement[] = [
    preferred,
    'bottom',
    'right',
    'left',
    'top',
  ].filter((p, idx, arr) => arr.indexOf(p) === idx) as PreferredPlacement[];

  const spotRight = spot.left + spot.width;
  const spotBottom = spot.top + spot.height;
  const spotCenterX = spot.left + spot.width / 2;
  const spotCenterY = spot.top + spot.height / 2;

  for (const placement of order) {
    if (
      placement === 'right' &&
      spotRight + POPOVER_GAP + popWidth + VIEWPORT_MARGIN <= viewportW
    ) {
      return {
        left: Math.round(spotRight + POPOVER_GAP),
        top: clamp(Math.round(spotCenterY - popHeight / 2), VIEWPORT_MARGIN, maxTop),
      };
    }
    if (
      placement === 'left' &&
      spot.left - POPOVER_GAP - popWidth >= VIEWPORT_MARGIN
    ) {
      return {
        left: Math.round(spot.left - POPOVER_GAP - popWidth),
        top: clamp(Math.round(spotCenterY - popHeight / 2), VIEWPORT_MARGIN, maxTop),
      };
    }
    if (
      placement === 'bottom' &&
      spotBottom >= 0 &&
      spotBottom + POPOVER_GAP + popHeight + VIEWPORT_MARGIN <= viewportH
    ) {
      return {
        left: clamp(Math.round(spotCenterX - popWidth / 2), VIEWPORT_MARGIN, maxLeft),
        top: Math.round(spotBottom + POPOVER_GAP),
      };
    }
    if (
      placement === 'top' &&
      spot.top <= viewportH &&
      spot.top - POPOVER_GAP - popHeight >= VIEWPORT_MARGIN
    ) {
      return {
        left: clamp(Math.round(spotCenterX - popWidth / 2), VIEWPORT_MARGIN, maxLeft),
        top: Math.round(spot.top - POPOVER_GAP - popHeight),
      };
    }
  }

  // Fallback when target is tall/near edge: place below or above with strict viewport clamping
  const preferBelow = viewportH - spotBottom >= spot.top;
  const MIN_CARD_HEIGHT = 220;
  const spaceBelow = viewportH - spotBottom - POPOVER_GAP - VIEWPORT_MARGIN;
  const spaceAbove = spot.top - POPOVER_GAP - VIEWPORT_MARGIN;
  const space = preferBelow ? spaceBelow : spaceAbove;
  if (spot.top < viewportH && spotBottom > 0 && space >= MIN_CARD_HEIGHT) {
    // Shrink the card (its body scrolls) rather than cover the highlight.
    return {
      left: clamp(Math.round(spotCenterX - popWidth / 2), VIEWPORT_MARGIN, maxLeft),
      top: preferBelow
        ? Math.round(spotBottom + POPOVER_GAP)
        : Math.round(Math.max(VIEWPORT_MARGIN, spot.top - POPOVER_GAP - popHeight)),
      maxHeight: Math.floor(space),
    };
  }
  const rawTop = preferBelow
    ? spotBottom + POPOVER_GAP
    : spot.top - POPOVER_GAP - popHeight;

  return {
    left: clamp(Math.round(spotCenterX - popWidth / 2), VIEWPORT_MARGIN, maxLeft),
    top: clamp(Math.round(rawTop), VIEWPORT_MARGIN, maxTop),
  };
}

interface AppTourModalProps {
  isOpen: boolean;
  mode: AppTourMode;
  onClose: () => void;
  onComplete: () => void;
  onStartNewProject?: () => void;
  onNavigateStep?: (target: AppTourNavigationTarget) => void;
}

export function AppTourModal({
  isOpen,
  mode,
  onClose,
  onComplete,
  onStartNewProject,
  onNavigateStep,
}: AppTourModalProps) {
  const steps = mode === 'onboarding' ? ONBOARDING_STEPS : WORKSPACE_STEPS;
  const [stepIdx, setStepIdx] = useState(0);
  const [spotRect, setSpotRect] = useState<SpotlightRect | null>(null);
  const [popoverCoords, setPopoverCoords] = useState<PopoverCoords>({
    top: 80,
    left: 24,
  });

  const maskId = useId();
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const activeTargetRef = useRef<HTMLElement | null>(null);
  const lastScrolledTargetRef = useRef<string | null>(null);
  const onNavigateStepRef = useRef(onNavigateStep);
  onNavigateStepRef.current = onNavigateStep;

  const safeStepIdx = Math.min(stepIdx, Math.max(0, steps.length - 1));
  const step = steps[safeStepIdx] || steps[0];
  const StepIcon = step.Icon;
  const isLast = safeStepIdx === steps.length - 1;

  // Reset step index whenever tour opens or switches mode
  useEffect(() => {
    if (isOpen) {
      setStepIdx(0);
      lastScrolledTargetRef.current = null;
    }
  }, [isOpen, mode]);

  // Measure target rect + compute clamped popover coordinates
  const measureAndPosition = useCallback(() => {
    if (!isOpen || typeof window === 'undefined') return;

    const el = findVisibleTargetElement(step.targets);
    activeTargetRef.current = el;

    let nextSpot: SpotlightRect | null = null;
    if (el) {
      const r = el.getBoundingClientRect();
      nextSpot = {
        top: Math.max(4, Math.round(r.top - SPOTLIGHT_PADDING)),
        left: Math.max(4, Math.round(r.left - SPOTLIGHT_PADDING)),
        width: Math.round(r.width + SPOTLIGHT_PADDING * 2),
        height: Math.round(r.height + SPOTLIGHT_PADDING * 2),
      };
    }

    setSpotRect(nextSpot);

    const popEl = popoverRef.current;
    const popWidth = popEl?.offsetWidth || Math.min(368, window.innerWidth - 32);
    // Natural height, not the possibly shrunk one: a shrunk card would
    // otherwise "fit" next time, grow back and cover the target again.
    const popHeight = popEl
      ? Array.from(popEl.children).reduce(
          (sum, child) => sum + (child as HTMLElement).scrollHeight,
          0
        ) + 2 || popEl.offsetHeight
      : 290;

    setPopoverCoords(
      computePopoverCoords(
        nextSpot,
        popWidth,
        popHeight,
        window.innerWidth,
        window.innerHeight,
        step.preferredPlacement
      )
    );
  }, [isOpen, step]);

  // Trigger parent auto-navigation & smoothly scroll newly mounted target into view
  useEffect(() => {
    if (!isOpen) return;

    onNavigateStepRef.current?.(step.nav);

    let rafId = 0;
    let cancelled = false;
    let attempts = 0;
    const maxAttempts = 40; // ~650ms across frames for tab/view transitions

    const locateTarget = () => {
      if (cancelled) return;
      const el = findVisibleTargetElement(step.targets);
      if (el) {
        if (lastScrolledTargetRef.current !== step.id) {
          lastScrolledTargetRef.current = step.id;
          scrollTargetIntoView(el, popoverRef.current?.offsetWidth || 380, 'smooth');
        }
        measureAndPosition();
        // Re-measure after the smooth scroll settles. A tab switch can reset
        // the scroll position mid-animation and leave the target off screen,
        // so jump to it directly if that happened.
        // Re-query each time: the tab's content can re-mount once its data
        // loads, leaving the element found above detached from the page.
        for (const delayMs of [260, 700, 1400]) {
          setTimeout(() => {
            if (cancelled) return;
            const current = findVisibleTargetElement(step.targets);
            if (current && !isRectInViewport(current.getBoundingClientRect())) {
              scrollTargetIntoView(current, popoverRef.current?.offsetWidth || 380, 'auto');
            }
            measureAndPosition();
          }, delayMs);
        }
        return;
      }
      attempts += 1;
      if (attempts < maxAttempts) {
        rafId = window.requestAnimationFrame(locateTarget);
      } else {
        measureAndPosition();
      }
    };

    rafId = window.requestAnimationFrame(locateTarget);
    return () => {
      cancelled = true;
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [isOpen, step, measureAndPosition]);

  // Track layout / scroll / viewport changes continuously while tour is open
  useLayoutEffect(() => {
    if (!isOpen || typeof window === 'undefined') return;
    measureAndPosition();

    const onViewportChange = () => measureAndPosition();
    window.addEventListener('resize', onViewportChange);
    window.addEventListener('scroll', onViewportChange, true);

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => measureAndPosition());
      if (popoverRef.current) resizeObserver.observe(popoverRef.current);
      if (activeTargetRef.current) resizeObserver.observe(activeTargetRef.current);
    }

    return () => {
      window.removeEventListener('resize', onViewportChange);
      window.removeEventListener('scroll', onViewportChange, true);
      resizeObserver?.disconnect();
    };
  }, [isOpen, safeStepIdx, measureAndPosition]);

  // Keyboard navigation (Esc / ArrowRight / ArrowLeft)
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        if (isLast) {
          onComplete();
        } else {
          setStepIdx((prev) => Math.min(steps.length - 1, prev + 1));
        }
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setStepIdx((prev) => (prev > 0 ? prev - 1 : prev));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, isLast, steps.length, onClose, onComplete]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[70] pointer-events-none"
      aria-live="polite"
    >
      {/* SVG Backdrop with rounded spotlight cutout */}
      <svg
        className="fixed inset-0 w-full h-full pointer-events-auto"
        onClick={onClose}
        aria-hidden="true"
      >
        <defs>
          <mask id={maskId}>
            <rect x="0" y="0" width="100%" height="100%" fill="white" />
            {spotRect && (
              <rect
                x={spotRect.left}
                y={spotRect.top}
                width={spotRect.width}
                height={spotRect.height}
                rx={14}
                ry={14}
                fill="black"
              />
            )}
          </mask>
        </defs>
        <rect
          x="0"
          y="0"
          width="100%"
          height="100%"
          fill="rgba(18, 18, 36, 0.56)"
          mask={`url(#${maskId})`}
        />
      </svg>

      {/* Spotlight highlight frame */}
      {spotRect && (
        <div
          aria-hidden="true"
          style={{
            top: spotRect.top,
            left: spotRect.left,
            width: spotRect.width,
            height: spotRect.height,
          }}
          className="fixed pointer-events-none rounded-[14px] border-2 border-[#1D28F2] shadow-[0_0_0_4px_rgba(29,40,242,0.24)] transition-[top,left,width,height] duration-200 ease-out"
        />
      )}

      {/* Floating Tooltip / Popover Card */}
      <div
        ref={popoverRef}
        role="dialog"
        aria-modal="true"
        aria-label={`Panduan Signal: ${step.title}`}
        onClick={(e) => e.stopPropagation()}
        style={{
          top: popoverCoords.top,
          left: popoverCoords.left,
          ...(popoverCoords.maxHeight ? { maxHeight: popoverCoords.maxHeight } : {}),
        }}
        className="fixed z-[75] pointer-events-auto flex flex-col w-[356px] sm:w-[380px] max-w-[calc(100vw-32px)] max-h-[calc(100dvh-32px)] bg-[#FCFBF7] border border-[#DFD7C5] rounded-2xl shadow-[0_22px_50px_rgba(18,18,36,0.24)] overflow-hidden transition-[top,left] duration-200 ease-out"
      >
        {/* Header */}
        <div className="shrink-0 px-4 py-3 bg-[#EFE9DA] border-b border-[#DFD7C5] flex items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="inline-flex items-center justify-center w-8 h-8 rounded-xl bg-[#1D28F2] text-white shrink-0 shadow-xs">
              <StepIcon className="w-4 h-4" aria-hidden={true} />
            </span>
            <div className="min-w-0">
              <p className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[#1D28F2] truncate">
                {step.tag}
              </p>
              <div className="flex items-center gap-1.5 text-xs font-bold text-[#121224]">
                <Compass className="w-3.5 h-3.5 text-[#5B5A6E] shrink-0" aria-hidden={true} />
                <span className="truncate">
                  {mode === 'onboarding' ? 'Panduan Persiapan Akun' : 'Tur Alur Kerja Riset'}
                </span>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup panduan"
            className="p-1.5 rounded-xl border border-[#DFD7C5] bg-[#FCFBF7] hover:bg-[#F4EFE2] text-[#4A4754] hover:text-[#121224] transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Body */}
        <div className="min-h-0 overflow-y-auto p-4 sm:p-5 space-y-3.5">
          {/* Step Progress Pills */}
          <div className="flex items-center gap-1.5">
            {steps.map((s, idx) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setStepIdx(idx)}
                aria-label={`Langkah ${idx + 1}: ${s.title}`}
                className={`h-1.5 rounded-full transition-all cursor-pointer ${
                  idx === safeStepIdx
                    ? 'flex-1 bg-[#1D28F2]'
                    : idx < safeStepIdx
                    ? 'w-5 bg-[#1D28F2]/40'
                    : 'w-5 bg-[#DFD7C5]'
                }`}
              />
            ))}
          </div>

          <div className="space-y-1.5">
            <h3 className="disp text-base font-bold text-[#121224] tracking-tight leading-snug">
              {step.title}
            </h3>
            <p className="text-[12.5px] text-[#4A4754] leading-relaxed">
              {step.description}
            </p>
          </div>

          <div className="p-3 rounded-xl bg-[#F4EFE2] border border-[#DFD7C5] text-[11.5px] text-[#121224] leading-relaxed">
            <span className="font-semibold text-[#1D28F2]">Tips: </span>
            <span className="text-[#4A4754]">{step.tip}</span>
          </div>
        </div>

        {/* Footer */}
        <div className="shrink-0 px-4 py-3 bg-[#EFE9DA] border-t border-[#DFD7C5] flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={onClose}
            className="text-xs font-medium text-[#5B5A6E] hover:text-[#121224] cursor-pointer transition-colors"
          >
            Lewati Panduan
          </button>

          <div className="flex items-center gap-1.5">
            {safeStepIdx > 0 && (
              <button
                type="button"
                onClick={() => setStepIdx((i) => Math.max(0, i - 1))}
                aria-label="Langkah sebelumnya"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-[#D5CCB8] bg-[#FCFBF7] hover:bg-[#F4EFE2] text-xs font-semibold text-[#121224] cursor-pointer transition-colors"
              >
                <ChevronLeft className="w-3.5 h-3.5" aria-hidden={true} />
                <span>Sebelumnya</span>
              </button>
            )}

            {isLast && mode === 'onboarding' ? (
              <>
                <button
                  type="button"
                  onClick={onComplete}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-[#D5CCB8] bg-[#FCFBF7] hover:bg-[#F4EFE2] text-xs font-semibold text-[#121224] cursor-pointer transition-colors"
                >
                  <span>Selesai</span>
                </button>
                {onStartNewProject && (
                  <button
                    type="button"
                    onClick={onStartNewProject}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#1D28F2] hover:bg-[#1520D6] text-white text-xs font-semibold cursor-pointer transition-colors shadow-xs"
                  >
                    <Plus className="w-3.5 h-3.5" aria-hidden={true} />
                    <span>Buat Project Sekarang</span>
                  </button>
                )}
              </>
            ) : (
              <button
                type="button"
                onClick={() => {
                  if (isLast) {
                    onComplete();
                  } else {
                    setStepIdx((i) => Math.min(steps.length - 1, i + 1));
                  }
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[#1D28F2] hover:bg-[#1520D6] text-white text-xs font-semibold cursor-pointer transition-colors shadow-xs"
              >
                {isLast ? (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5" aria-hidden={true} />
                    <span>Selesai</span>
                  </>
                ) : (
                  <>
                    <span>Lanjut</span>
                    <ChevronRight className="w-3.5 h-3.5" aria-hidden={true} />
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
