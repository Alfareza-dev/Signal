'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2, MonitorPlay, ShieldCheck, Square, Timer } from 'lucide-react';
import { API_BASE_URL, apiFetch, DATA_MODE, getAuthToken } from '@/lib/apiClient';
import { parseSseFrames } from '@/lib/realtime';
import {
  REMOTE_LOGIN_TERMINAL_STATES,
  RemoteLoginInputEvent,
  RemoteLoginKey,
  RemoteLoginStartResponseDto,
  RemoteLoginState,
  RemoteLoginStreamEvent,
  SocialPlatformKey,
  SocialScraperAccountDto,
  WorkspaceSettings,
} from '@/types/problemhub';

export interface RemoteBrowserLoginPanelProps {
  platform: SocialPlatformKey;
  platformName: string;
  accountId?: string;
  label?: string;
  onBusyChange: (busy: boolean) => void;
  onConnected: (
    settings: WorkspaceSettings,
    accounts: SocialScraperAccountDto[] | undefined
  ) => void;
  onClose: () => void;
}

const SPECIAL_KEYS: Record<string, RemoteLoginKey> = {
  Enter: 'Enter',
  Backspace: 'Backspace',
  Delete: 'Delete',
  Tab: 'Tab',
  Escape: 'Escape',
  ArrowLeft: 'ArrowLeft',
  ArrowRight: 'ArrowRight',
  ArrowUp: 'ArrowUp',
  ArrowDown: 'ArrowDown',
  Home: 'Home',
  End: 'End',
};

const STATE_LABEL: Record<RemoteLoginState, string> = {
  queued: 'Menunggu antrean browser server...',
  starting: 'Membuka browser server...',
  live: 'Browser siap. Login langsung di layar.',
  capturing: 'Login terdeteksi, menyimpan sesi...',
  connected: 'Akun terhubung.',
  cancelled: 'Dibatalkan.',
  timeout: 'Waktu habis.',
  error: 'Terjadi kesalahan.',
};

const MOUSE_BUTTONS = ['left', 'middle', 'right'] as const;

export function RemoteBrowserLoginPanel({
  platform,
  platformName,
  accountId,
  label,
  onBusyChange,
  onConnected,
  onClose,
}: RemoteBrowserLoginPanelProps) {
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [state, setState] = useState<RemoteLoginState | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [expiresAt, setExpiresAt] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [hasFrame, setHasFrame] = useState(false);
  const [isStarting, setIsStarting] = useState(false);

  const imgRef = useRef<HTMLImageElement>(null);
  const surfaceRef = useRef<HTMLDivElement>(null);
  const frameSizeRef = useRef({ width: 1024, height: 768 });
  const sessionRef = useRef<string | null>(null);
  const streamAbortRef = useRef<AbortController | null>(null);
  const queueRef = useRef<RemoteLoginInputEvent[]>([]);
  const flushingRef = useRef(false);
  const flushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pressedRef = useRef(false);
  const lastMoveRef = useRef(0);
  const onConnectedRef = useRef(onConnected);
  onConnectedRef.current = onConnected;

  const isActive =
    sessionId !== null && (state === null || !REMOTE_LOGIN_TERMINAL_STATES.has(state));

  useEffect(() => {
    onBusyChange(isActive || isStarting);
  }, [isActive, isStarting, onBusyChange]);

  useEffect(() => {
    if (!expiresAt) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [expiresAt]);

  const flush = useCallback(async () => {
    flushTimerRef.current = null;
    const id = sessionRef.current;
    if (!id || flushingRef.current || queueRef.current.length === 0) return;
    flushingRef.current = true;
    const events = queueRef.current.splice(0, 40);
    try {
      await apiFetch(`/settings/social-remote-login/${id}/input`, {
        method: 'POST',
        body: JSON.stringify({ events }),
      });
    } catch {
      // Dropped input is visible on the stream; the user simply retries.
    } finally {
      flushingRef.current = false;
      if (queueRef.current.length > 0) void flush();
    }
  }, []);

  const enqueue = useCallback(
    (ev: RemoteLoginInputEvent) => {
      if (!sessionRef.current) return;
      const q = queueRef.current;
      const last = q[q.length - 1];
      if (ev.type === 'text' && last?.type === 'text' && last.text.length + ev.text.length <= 500) {
        last.text += ev.text;
      } else {
        q.push(ev);
      }
      if (!flushTimerRef.current) {
        flushTimerRef.current = setTimeout(() => void flush(), 40);
      }
    },
    [flush]
  );

  const stopStream = useCallback(() => {
    streamAbortRef.current?.abort();
    streamAbortRef.current = null;
  }, []);

  const handleEvent = useCallback(
    async (ev: RemoteLoginStreamEvent) => {
      if (ev.type === 'frame') {
        frameSizeRef.current = { width: ev.width, height: ev.height };
        if (imgRef.current) {
          imgRef.current.src = `data:image/jpeg;base64,${ev.data}`;
        }
        setHasFrame(true);
        return;
      }
      setState(ev.state);
      if (ev.message) setMessage(ev.message);
      if (ev.expiresAt) setExpiresAt(Date.parse(ev.expiresAt));
      if (REMOTE_LOGIN_TERMINAL_STATES.has(ev.state)) {
        sessionRef.current = null;
        setExpiresAt(null);
        stopStream();
      }
      if (ev.state === 'connected') {
        const [latest, accounts] = await Promise.all([
          apiFetch<WorkspaceSettings>('/settings'),
          apiFetch<SocialScraperAccountDto[]>('/settings/social-accounts').catch(
            () => undefined
          ),
        ]);
        onConnectedRef.current(latest, accounts);
      }
    },
    [stopStream]
  );

  const openStream = useCallback(
    async (id: string) => {
      const controller = new AbortController();
      streamAbortRef.current = controller;
      try {
        const res = await fetch(
          `${API_BASE_URL}/settings/social-remote-login/${id}/stream`,
          {
            headers: {
              Accept: 'text/event-stream',
              Authorization: `Bearer ${getAuthToken() ?? ''}`,
            },
            signal: controller.signal,
            cache: 'no-store',
          }
        );
        if (!res.ok || !res.body) throw new Error('stream');
        const reader = res.body.getReader();
        const decoder = new TextDecoder('utf-8');
        let buffer = '';
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          buffer = parseSseFrames(buffer, (text) => {
            try {
              void handleEvent(JSON.parse(text) as RemoteLoginStreamEvent);
            } catch {
              // ignore malformed frame
            }
          });
        }
      } catch {
        if (controller.signal.aborted) return;
      }
      if (!controller.signal.aborted && sessionRef.current === id) {
        sessionRef.current = null;
        setState('error');
        setMessage('Koneksi ke browser server terputus. Silakan mulai ulang.');
      }
    },
    [handleEvent]
  );

  const cancelSession = useCallback(() => {
    const id = sessionRef.current;
    if (!id) return;
    void apiFetch(`/settings/social-remote-login/${id}/cancel`, {
      method: 'POST',
    }).catch(() => undefined);
  }, []);

  // Closing the modal or switching tabs ends the server browser.
  useEffect(() => {
    return () => {
      cancelSession();
      sessionRef.current = null;
      stopStream();
      if (flushTimerRef.current) clearTimeout(flushTimerRef.current);
    };
  }, [cancelSession, stopStream]);

  const start = async () => {
    if (DATA_MODE === 'local') {
      setState('error');
      setMessage('Mode luring aktif. Hubungkan aplikasi ke server Signal terlebih dahulu.');
      return;
    }
    setIsStarting(true);
    setHasFrame(false);
    setMessage(null);
    setExpiresAt(null);
    if (imgRef.current) imgRef.current.removeAttribute('src');
    try {
      const res = await apiFetch<RemoteLoginStartResponseDto>(
        '/settings/social-remote-login',
        {
          method: 'POST',
          body: JSON.stringify({ platform, accountId, label: label || undefined }),
        }
      );
      frameSizeRef.current = { ...res.viewport };
      sessionRef.current = res.sessionId;
      queueRef.current = [];
      setSessionId(res.sessionId);
      setState('queued');
      void openStream(res.sessionId);
      setTimeout(() => surfaceRef.current?.focus(), 50);
    } catch (err) {
      setState('error');
      setMessage(err instanceof Error ? err.message : 'Gagal memulai browser server.');
    } finally {
      setIsStarting(false);
    }
  };

  const toRemote = (clientX: number, clientY: number) => {
    const img = imgRef.current;
    if (!img) return null;
    const rect = img.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return null;
    const { width, height } = frameSizeRef.current;
    return {
      x: Math.round(((clientX - rect.left) / rect.width) * width),
      y: Math.round(((clientY - rect.top) / rect.height) * height),
    };
  };

  const onMouseDown = (e: React.MouseEvent) => {
    if (state !== 'live') return;
    e.preventDefault();
    surfaceRef.current?.focus();
    const p = toRemote(e.clientX, e.clientY);
    if (!p) return;
    pressedRef.current = true;
    enqueue({
      type: 'mouse',
      action: 'down',
      ...p,
      button: MOUSE_BUTTONS[e.button] ?? 'left',
      clickCount: Math.min(3, Math.max(1, e.detail || 1)),
    });
  };

  const onMouseUp = (e: React.MouseEvent) => {
    if (state !== 'live' || !pressedRef.current) return;
    pressedRef.current = false;
    const p = toRemote(e.clientX, e.clientY);
    if (!p) return;
    enqueue({
      type: 'mouse',
      action: 'up',
      ...p,
      button: MOUSE_BUTTONS[e.button] ?? 'left',
      clickCount: Math.min(3, Math.max(1, e.detail || 1)),
    });
  };

  // Moves are only forwarded while a button is held (drag/slider CAPTCHAs).
  const onMouseMove = (e: React.MouseEvent) => {
    if (state !== 'live' || !pressedRef.current) return;
    const t = Date.now();
    if (t - lastMoveRef.current < 40) return;
    lastMoveRef.current = t;
    const p = toRemote(e.clientX, e.clientY);
    if (p) enqueue({ type: 'mouse', action: 'move', ...p, button: 'left' });
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (state !== 'live') return;
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === 'v') return; // handled by onPaste
    if (mod && e.key.toLowerCase() === 'a') {
      e.preventDefault();
      enqueue({ type: 'key', key: 'ControlOrMeta+a' });
      return;
    }
    if (e.key === 'Tab' && e.shiftKey) {
      e.preventDefault();
      enqueue({ type: 'key', key: 'Shift+Tab' });
      return;
    }
    const special = SPECIAL_KEYS[e.key];
    if (special) {
      e.preventDefault();
      if (e.key === 'Escape') e.stopPropagation();
      enqueue({ type: 'key', key: special });
      return;
    }
    if (e.key.length === 1 && !mod) {
      e.preventDefault();
      enqueue({ type: 'text', text: e.key });
    }
  };

  const onPaste = (e: React.ClipboardEvent) => {
    if (state !== 'live') return;
    e.preventDefault();
    const text = e.clipboardData.getData('text/plain').slice(0, 500);
    if (text) enqueue({ type: 'text', text });
  };

  // Native listener so preventDefault works (React wheel handlers are passive).
  useEffect(() => {
    const el = surfaceRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!sessionRef.current) return;
      e.preventDefault();
      const p = toRemote(e.clientX, e.clientY);
      if (!p) return;
      enqueue({
        type: 'wheel',
        ...p,
        deltaX: Math.max(-2000, Math.min(2000, e.deltaX)),
        deltaY: Math.max(-2000, Math.min(2000, e.deltaY)),
      });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [enqueue, sessionId]);

  const secondsLeft = expiresAt ? Math.max(0, Math.round((expiresAt - now) / 1000)) : null;
  const terminal = state !== null && REMOTE_LOGIN_TERMINAL_STATES.has(state);
  const showSurface = sessionId !== null && !terminal;

  return (
    <div className="space-y-4">
      {!showSurface && (
        <div className="p-3.5 rounded-xl bg-[#EEF0FF] border border-[#CFD6FF] text-xs text-[#121224] leading-relaxed">
          <p className="font-bold text-[#1D28F2]">Login di Browser Server, tanpa ekstensi</p>
          <p className="text-[11.5px] text-[#4A4754] mt-1">
            Server membuka laman login resmi <strong>{platformName}</strong> dan menampilkannya di sini. Anda
            mengetik password dan menyelesaikan verifikasi (OTP/CAPTCHA) sendiri. Begitu login berhasil,
            Signal hanya menyimpan sesi terenkripsi, lalu browser ditutup. Sesi berlaku maksimal 3 menit.
          </p>
        </div>
      )}

      {state && message && (terminal || !showSurface) && (
        <div
          className={`p-3.5 rounded-xl border text-xs leading-relaxed ${
            state === 'connected'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : state === 'cancelled'
              ? 'bg-[#F4EFE2] border-[#DFD7C5] text-[#4A4754]'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          {message}
        </div>
      )}

      {showSurface && (
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-[#4A4754]">
            <span className="inline-flex items-center gap-1.5">
              {state === 'live' ? (
                <span className="w-2 h-2 rounded-full bg-emerald-500" />
              ) : (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#1D28F2]" />
              )}
              {(state && STATE_LABEL[state]) || 'Menyiapkan...'}
            </span>
            {secondsLeft !== null && (
              <span className="inline-flex items-center gap-1 font-mono">
                <Timer className="w-3.5 h-3.5" />
                {Math.floor(secondsLeft / 60)}:{String(secondsLeft % 60).padStart(2, '0')}
              </span>
            )}
          </div>
          <div
            ref={surfaceRef}
            tabIndex={0}
            role="application"
            aria-label={`Layar login ${platformName} di browser server`}
            onMouseDown={onMouseDown}
            onMouseUp={onMouseUp}
            onMouseMove={onMouseMove}
            onMouseLeave={() => {
              pressedRef.current = false;
            }}
            onContextMenu={(e) => e.preventDefault()}
            onKeyDown={onKeyDown}
            onPaste={onPaste}
            className="relative w-full aspect-[4/3] rounded-xl border border-[#DFD7C5] bg-white overflow-hidden outline-none focus:ring-2 focus:ring-[#1D28F2]/40 cursor-default select-none"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              ref={imgRef}
              alt=""
              draggable={false}
              className={`w-full h-full object-contain ${hasFrame ? '' : 'invisible'}`}
            />
            {!hasFrame && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-xs text-[#5B5A6E]">
                <Loader2 className="w-5 h-5 animate-spin text-[#1D28F2]" />
                <span>{message || 'Menyiapkan browser server...'}</span>
              </div>
            )}
          </div>
          <p className="text-[11px] text-[#5B5A6E]">
            Klik layar untuk fokus, lalu ketik seperti biasa. Tempel (Ctrl/Cmd+V) juga didukung. Password tidak
            disimpan Signal, dan hanya Anda yang melihat layar ini.
          </p>
        </div>
      )}

      {!showSurface && (
      <div className="p-3.5 rounded-xl bg-[#F4EFE2] border border-[#DFD7C5] flex items-start gap-2.5">
        <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
        <p className="text-[11.5px] text-[#5B5A6E] leading-relaxed">
          Password Anda diketik langsung ke laman {platformName} dan <strong>tidak disimpan</strong> oleh Signal.
          Hanya Anda yang dapat melihat layar ini.
        </p>
      </div>
      )}

      <div className="flex items-center justify-end gap-2.5 pt-1">
        {showSurface ? (
          <button
            type="button"
            onClick={() => {
              cancelSession();
              setMessage('Membatalkan...');
            }}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#FCFBF7] hover:bg-[#EFE9DA] border border-[#DFD7C5] text-xs font-bold text-[#121224] cursor-pointer transition-colors"
          >
            <Square className="w-3.5 h-3.5" />
            <span>Batalkan</span>
          </button>
        ) : (
          <>
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-xl bg-[#FCFBF7] hover:bg-[#EFE9DA] border border-[#DFD7C5] text-xs font-bold text-[#121224] cursor-pointer transition-colors"
            >
              Tutup
            </button>
            <button
              type="button"
              onClick={start}
              disabled={isStarting}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#1D28F2] hover:bg-[#1520D6] text-white text-xs font-bold cursor-pointer disabled:opacity-60 transition-colors"
            >
              {isStarting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <MonitorPlay className="w-3.5 h-3.5" />
              )}
              <span>{terminal ? 'Mulai Ulang' : 'Buka Browser Server'}</span>
            </button>
          </>
        )}
      </div>
    </div>
  );
}
