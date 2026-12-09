'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  Bell,
  CheckCheck,
  CheckCircle2,
  Info,
  Trash2,
  X,
} from 'lucide-react';

export type NotificationKind = 'error' | 'warning' | 'success' | 'info';
export type NotificationFilterTab = 'all' | 'alerts' | 'activity';
export type NotificationActionTarget =
  | 'settings_channels'
  | 'settings_ai'
  | 'findings'
  | 'users';

export interface AppNotificationInput {
  type: NotificationKind;
  title?: string;
  message: string;
  source?: string;
  actionLabel?: string;
  actionTarget?: NotificationActionTarget;
  onAction?: () => void;
  durationMs?: number;
}

export interface AppNotificationItem {
  id: string;
  type: NotificationKind;
  title?: string;
  message: string;
  source?: string;
  actionLabel?: string;
  actionTarget?: NotificationActionTarget;
  createdAt: string;
  updatedAtMs?: number;
  read: boolean;
}

const DEDUP_WINDOW_MS = 60_000;

function buildNotificationDedupKey(input: {
  type: NotificationKind;
  title?: string;
  message: string;
  source?: string;
}): string {
  return [
    input.type,
    (input.source || '').trim().toLowerCase(),
    (input.title || '').trim().toLowerCase(),
    input.message.trim().toLowerCase(),
  ].join('::');
}

type PersistedNotification = Omit<AppNotificationItem, never>;

interface RuntimeNotificationToast extends AppNotificationItem {
  onAction?: () => void;
}

interface NotificationContextValue {
  notifications: AppNotificationItem[];
  unreadCount: number;
  notify: (input: AppNotificationInput) => void;
  markAllRead: () => void;
  markRead: (id: string) => void;
  clearNotifications: () => void;
  dismissToast: (id: string) => void;
  setWorkspaceScope: (scopeKey: string) => void;
  registerActionHandlers: (
    handlers: Partial<Record<NotificationActionTarget, () => void>>
  ) => void;
  triggerNotificationAction: (item: AppNotificationItem) => void;
}

const STORAGE_KEY_PREFIX = 'signal_notifications_history_v1';
const MAX_NOTIFICATIONS = 50;

const NotificationContext = createContext<NotificationContextValue | null>(null);

export function useNotifications(): NotificationContextValue {
  const ctx = useContext(NotificationContext);
  if (!ctx) {
    throw new Error('useNotifications must be used inside NotificationProvider');
  }
  return ctx;
}

function getKindMeta(type: NotificationKind) {
  if (type === 'error') {
    return {
      icon: AlertTriangle,
      badgeCls: 'bg-rose-50 text-rose-800 border-rose-200',
      iconCls: 'text-rose-600',
      label: 'Error',
    };
  }
  if (type === 'warning') {
    return {
      icon: AlertTriangle,
      badgeCls: 'bg-[#FDF6E7] text-[#5C3B09] border-[#E6C685]',
      iconCls: 'text-[#B47814]',
      label: 'Peringatan',
    };
  }
  if (type === 'success') {
    return {
      icon: CheckCircle2,
      badgeCls: 'bg-[#EAF7EF] text-[#166534] border-[#BCE3CA]',
      iconCls: 'text-emerald-600',
      label: 'Berhasil',
    };
  }
  return {
    icon: Info,
    badgeCls: 'bg-[#EEF0FF] text-[#1D28F2] border-[#CFD6FF]',
    iconCls: 'text-[#1D28F2]',
    label: 'Info',
  };
}

function getStorageKey(scopeKey: string) {
  const normalized = scopeKey.trim().toLowerCase() || 'default';
  return `${STORAGE_KEY_PREFIX}:${normalized}`;
}

function loadStoredNotifications(scopeKey: string): AppNotificationItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw =
      localStorage.getItem(getStorageKey(scopeKey)) ||
      (scopeKey === 'default'
        ? localStorage.getItem(STORAGE_KEY_PREFIX)
        : null);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (n): n is PersistedNotification =>
          Boolean(n && typeof n.id === 'string' && typeof n.message === 'string')
      )
      .slice(0, MAX_NOTIFICATIONS);
  } catch {
    return [];
  }
}

function saveStoredNotifications(
  scopeKey: string,
  items: AppNotificationItem[]
) {
  if (typeof window === 'undefined') return;
  try {
    const serializable: PersistedNotification[] = items
      .slice(0, MAX_NOTIFICATIONS)
      .map((item) => ({
        id: item.id,
        type: item.type,
        title: item.title,
        message: item.message,
        source: item.source,
        actionLabel: item.actionLabel,
        actionTarget: item.actionTarget,
        createdAt: item.createdAt,
        updatedAtMs: item.updatedAtMs,
        read: Boolean(item.read),
      }));
    localStorage.setItem(getStorageKey(scopeKey), JSON.stringify(serializable));
  } catch {
    // ignore storage quota errors
  }
}

export function NotificationProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [scopeKey, setScopeKey] = useState<string>('default');
  const scopeKeyRef = useRef<string>('default');
  const [notifications, setNotifications] = useState<AppNotificationItem[]>([]);
  const [activeToasts, setActiveToasts] = useState<RuntimeNotificationToast[]>(
    []
  );
  const timersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(
    new Map()
  );
  const runtimeActionsRef = useRef<Map<string, () => void>>(new Map());
  const registeredHandlersRef = useRef<
    Partial<Record<NotificationActionTarget, () => void>>
  >({});

  useEffect(() => {
    scopeKeyRef.current = scopeKey;
    setNotifications(loadStoredNotifications(scopeKey));
  }, [scopeKey]);

  const setWorkspaceScope = useCallback((nextScope: string) => {
    const clean = (nextScope || '').trim().toLowerCase() || 'default';
    scopeKeyRef.current = clean;
    setScopeKey((prev) => (prev === clean ? prev : clean));
  }, []);

  const registerActionHandlers = useCallback(
    (handlers: Partial<Record<NotificationActionTarget, () => void>>) => {
      registeredHandlersRef.current = {
        ...registeredHandlersRef.current,
        ...handlers,
      };
    },
    []
  );

  const dismissToast = useCallback((id: string) => {
    const existingTimer = timersRef.current.get(id);
    if (existingTimer) {
      clearTimeout(existingTimer);
      timersRef.current.delete(id);
    }
    setActiveToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const notify = useCallback(
    (input: AppNotificationInput) => {
      const nowMs = Date.now();
      const formattedTime = new Date(nowMs).toLocaleTimeString('id-ID', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });
      const dedupKey = buildNotificationDedupKey(input);
      const id = `notif-${nowMs}-${Math.random().toString(36).slice(2, 7)}`;

      setNotifications((prev) => {
        const matchIdx = prev.findIndex(
          (item) =>
            buildNotificationDedupKey(item) === dedupKey &&
            typeof item.updatedAtMs === 'number' &&
            nowMs - item.updatedAtMs <= DEDUP_WINDOW_MS
        );

        if (matchIdx >= 0) {
          const existing = prev[matchIdx];
          const updated: AppNotificationItem = {
            ...existing,
            createdAt: formattedTime,
            updatedAtMs: nowMs,
          };
          const next = [
            updated,
            ...prev.slice(0, matchIdx),
            ...prev.slice(matchIdx + 1),
          ].slice(0, MAX_NOTIFICATIONS);
          saveStoredNotifications(scopeKey, next);
          return next;
        }

        const storedItem: AppNotificationItem = {
          id,
          type: input.type,
          title: input.title,
          message: input.message,
          source: input.source,
          actionLabel: input.actionLabel,
          actionTarget: input.actionTarget,
          createdAt: formattedTime,
          updatedAtMs: nowMs,
          read: false,
        };
        if (input.onAction) {
          runtimeActionsRef.current.set(id, input.onAction);
        }
        const next = [storedItem, ...prev].slice(0, MAX_NOTIFICATIONS);
        saveStoredNotifications(scopeKey, next);
        return next;
      });

      setActiveToasts((prev) => {
        const toastMatchIdx = prev.findIndex(
          (t) =>
            buildNotificationDedupKey(t) === dedupKey &&
            typeof t.updatedAtMs === 'number' &&
            nowMs - t.updatedAtMs <= DEDUP_WINDOW_MS
        );
        if (toastMatchIdx >= 0) {
          return prev;
        }
        const toastItem: RuntimeNotificationToast = {
          id,
          type: input.type,
          title: input.title,
          message: input.message,
          source: input.source,
          actionLabel: input.actionLabel,
          actionTarget: input.actionTarget,
          createdAt: formattedTime,
          updatedAtMs: nowMs,
          read: false,
          onAction: input.onAction,
        };

        const duration =
          input.durationMs ?? (input.type === 'error' ? 7500 : 6000);
        const timer = setTimeout(() => {
          dismissToast(id);
        }, duration);
        timersRef.current.set(id, timer);

        const nextToasts = [toastItem, ...prev];
        if (nextToasts.length > 3) {
          for (const evicted of nextToasts.slice(3)) {
            const evictedTimer = timersRef.current.get(evicted.id);
            if (evictedTimer) {
              clearTimeout(evictedTimer);
              timersRef.current.delete(evicted.id);
            }
          }
        }
        return nextToasts.slice(0, 3);
      });
    },
    [dismissToast, scopeKey]
  );

  const markRead = useCallback(
    (id: string) => {
      setNotifications((prev) => {
        const next = prev.map((n) => (n.id === id ? { ...n, read: true } : n));
        saveStoredNotifications(scopeKey, next);
        return next;
      });
    },
    [scopeKey]
  );

  const markAllRead = useCallback(() => {
    setNotifications((prev) => {
      const next = prev.map((n) => ({ ...n, read: true }));
      saveStoredNotifications(scopeKey, next);
      return next;
    });
  }, [scopeKey]);

  const clearNotifications = useCallback(() => {
    runtimeActionsRef.current.clear();
    setNotifications([]);
    saveStoredNotifications(scopeKey, []);
  }, [scopeKey]);

  const triggerNotificationAction = useCallback(
    (item: AppNotificationItem) => {
      markRead(item.id);
      const directFn = runtimeActionsRef.current.get(item.id);
      if (directFn) {
        directFn();
        return;
      }
      if (item.actionTarget) {
        const handler = registeredHandlersRef.current[item.actionTarget];
        handler?.();
      }
    },
    [markRead]
  );

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications]
  );

  const value = useMemo(
    () => ({
      notifications,
      unreadCount,
      notify,
      markAllRead,
      markRead,
      clearNotifications,
      dismissToast,
      setWorkspaceScope,
      registerActionHandlers,
      triggerNotificationAction,
    }),
    [
      notifications,
      unreadCount,
      notify,
      markAllRead,
      markRead,
      clearNotifications,
      dismissToast,
      setWorkspaceScope,
      registerActionHandlers,
      triggerNotificationAction,
    ]
  );

  return (
    <NotificationContext.Provider value={value}>
      {children}

      {/* Global Toast Stack */}
      <div
        aria-live="polite"
        className="fixed bottom-5 right-5 z-[60] flex flex-col gap-2.5 max-w-sm w-[calc(100vw-2.5rem)] pointer-events-none"
      >
        {activeToasts.map((toast) => {
          const meta = getKindMeta(toast.type);
          const Icon = meta.icon;
          const hasAction = Boolean(
            toast.actionLabel &&
              (toast.onAction ||
                (toast.actionTarget &&
                  registeredHandlersRef.current[toast.actionTarget]))
          );
          return (
            <div
              key={toast.id}
              className="pointer-events-auto rounded-xl bg-[#FCFBF7] text-[#121224] border border-[#DFD7C5] shadow-[0_16px_40px_rgba(18,18,36,0.14)] p-3.5 flex items-start gap-2.5"
            >
              <Icon className={`w-4 h-4 mt-0.5 shrink-0 ${meta.iconCls}`} />
              <div className="flex-1 min-w-0 space-y-1">
                {toast.title && (
                  <p className="text-xs font-bold text-[#121224] leading-snug">
                    {toast.title}
                  </p>
                )}
                <p className="text-xs text-[#5B5A6E] leading-relaxed break-words">
                  {toast.message}
                </p>
                {hasAction && (
                  <button
                    type="button"
                    onClick={() => {
                      triggerNotificationAction(toast);
                      dismissToast(toast.id);
                    }}
                    className="inline-flex items-center gap-1 text-[11.5px] font-bold text-[#1D28F2] hover:underline cursor-pointer pt-0.5"
                  >
                    {toast.actionLabel}
                  </button>
                )}
              </div>
              <button
                type="button"
                aria-label="Tutup notifikasi"
                onClick={() => dismissToast(toast.id)}
                className="p-1 rounded-md text-[#5B5A6E] hover:text-[#121224] hover:bg-[#F4EFE2] cursor-pointer shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          );
        })}
      </div>
    </NotificationContext.Provider>
  );
}

export function NotificationCenterBell() {
  const {
    notifications,
    unreadCount,
    markAllRead,
    markRead,
    clearNotifications,
    triggerNotificationAction,
  } = useNotifications();
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [filterTab, setFilterTab] = useState<NotificationFilterTab>('all');
  const bellBtnRef = useRef<HTMLButtonElement>(null);
  const [popoverPos, setPopoverPos] = useState<{ top: number; right: number }>({
    top: 56,
    right: 16,
  });

  useEffect(() => {
    setMounted(true);
  }, []);

  const updatePopoverPosition = useCallback(() => {
    const btn = bellBtnRef.current;
    if (!btn || typeof window === 'undefined') return;
    const rect = btn.getBoundingClientRect();
    setPopoverPos({
      top: Math.round(rect.bottom + 8),
      right: Math.max(12, Math.round(window.innerWidth - rect.right)),
    });
  }, []);

  useEffect(() => {
    if (!open) return;
    updatePopoverPosition();
    const onResizeOrScroll = () => updatePopoverPosition();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('resize', onResizeOrScroll);
    window.addEventListener('scroll', onResizeOrScroll, true);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('resize', onResizeOrScroll);
      window.removeEventListener('scroll', onResizeOrScroll, true);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, updatePopoverPosition]);

  const hasUrgentUnread = notifications.some(
    (n) => !n.read && (n.type === 'error' || n.type === 'warning')
  );

  const alertCount = useMemo(
    () =>
      notifications.filter((n) => n.type === 'error' || n.type === 'warning')
        .length,
    [notifications]
  );
  const activityCount = useMemo(
    () =>
      notifications.filter((n) => n.type === 'success' || n.type === 'info')
        .length,
    [notifications]
  );

  const filteredNotifications = useMemo(() => {
    if (filterTab === 'alerts') {
      return notifications.filter(
        (n) => n.type === 'error' || n.type === 'warning'
      );
    }
    if (filterTab === 'activity') {
      return notifications.filter(
        (n) => n.type === 'success' || n.type === 'info'
      );
    }
    return notifications;
  }, [notifications, filterTab]);

  const popoverNode =
    open && mounted
      ? createPortal(
          <>
            <div
              onClick={() => setOpen(false)}
              className="fixed inset-0 z-40 bg-[#121224]/10"
              aria-hidden="true"
            />
            <div
              role="dialog"
              aria-label="Pusat Notifikasi"
              style={{ top: popoverPos.top, right: popoverPos.right }}
              className="fixed z-50 w-[360px] max-w-[calc(100vw-24px)] border-[1.5px] border-[#BFB29B] rounded-2xl bg-[#FCFBF7] shadow-[0_22px_50px_-10px_rgba(18,18,36,0.24),0_4px_14px_-2px_rgba(18,18,36,0.08)] flex flex-col overflow-hidden text-left"
            >
              {/* Header 2 Baris */}
              <div className="bg-[#EFE9DA] border-b border-[#D5CBB8] px-3.5 py-2.5 rounded-t-2xl space-y-2">
                {/* Baris 1 */}
                <div className="flex items-center justify-between gap-2 w-full min-w-0">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <h3 className="text-xs font-semibold text-[#121224] whitespace-nowrap">
                      Pusat Notifikasi
                    </h3>
                    {unreadCount > 0 && (
                      <span className="inline-flex items-center px-1.5 py-0.5 rounded-full bg-[#1D28F2]/10 text-[#1D28F2] text-[10px] font-semibold whitespace-nowrap shrink-0">
                        {unreadCount} baru
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {unreadCount > 0 && (
                      <button
                        type="button"
                        onClick={markAllRead}
                        title="Tandai semua dibaca"
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#1D28F2] hover:underline whitespace-nowrap cursor-pointer"
                      >
                        <CheckCheck className="w-3 h-3 shrink-0" />
                        <span>Tandai dibaca</span>
                      </button>
                    )}
                    {notifications.length > 0 && (
                      <button
                        type="button"
                        onClick={clearNotifications}
                        title="Bersihkan riwayat notifikasi"
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#57524A] hover:text-[#121224] hover:underline whitespace-nowrap cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3 shrink-0" />
                        <span>Bersihkan</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Baris 2: Filter Tabs */}
                <div className="flex items-center justify-between gap-1.5 w-full min-w-0">
                  {(
                    [
                      { id: 'all', label: `Semua (${notifications.length})` },
                      {
                        id: 'alerts',
                        label: `Peringatan (${alertCount})`,
                      },
                      { id: 'activity', label: `Aktivitas (${activityCount})` },
                    ] as const
                  ).map((tab) => {
                    const active = filterTab === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setFilterTab(tab.id)}
                        className={`flex-1 min-w-0 px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer whitespace-nowrap text-center truncate ${
                          active
                            ? 'bg-[#1D28F2] text-white border-[#1D28F2] shadow-xs'
                            : 'bg-[#FCFBF7] text-[#4A4754] border-[#DFD7C5] hover:bg-[#F4EFE2] hover:text-[#121224]'
                        }`}
                      >
                        {tab.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Area Scroll */}
              <div className="w-full min-w-0 max-h-[280px] overflow-y-auto overflow-x-hidden divide-y divide-[#E6DEC8]">
                {filteredNotifications.length === 0 ? (
                  <div className="py-8 px-4 text-center text-xs text-[#6B645C]">
                    {notifications.length === 0
                      ? 'Belum ada catatan notifikasi'
                      : filterTab === 'alerts'
                      ? 'Tidak ada peringatan saat ini'
                      : 'Belum ada catatan aktivitas saat ini'}
                  </div>
                ) : (
                  filteredNotifications.map((item) => {
                    const meta = getKindMeta(item.type);
                    const Icon = meta.icon;
                    return (
                      <div
                        key={item.id}
                        onClick={() => {
                          if (!item.read) markRead(item.id);
                        }}
                        className={`w-full min-w-0 block text-left px-3.5 py-2.5 space-y-1 transition-colors cursor-pointer ${
                          item.read
                            ? 'bg-[#FCFBF7]'
                            : 'border-l-[3px] border-l-[#1D28F2] bg-[#F5F7FF]/70'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 w-full min-w-0">
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-bold min-w-0 max-w-full ${meta.badgeCls}`}
                          >
                            <Icon className="w-3 h-3 shrink-0" />
                            <span className="truncate">
                              {meta.label}
                              {item.source ? ` · ${item.source}` : ''}
                            </span>
                          </span>
                          <span className="font-mono text-[10px] text-[#5B5A6E] shrink-0">
                            {item.createdAt}
                          </span>
                        </div>
                        {item.title && (
                          <p className="text-xs font-semibold leading-relaxed break-words text-[#121224]">
                            {item.title}
                          </p>
                        )}
                        <p className="text-[11px] leading-snug break-words text-[#57524A]">
                          {item.message}
                        </p>
                        {item.actionLabel && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              triggerNotificationAction(item);
                              setOpen(false);
                            }}
                            className="inline-block text-left text-[11px] font-semibold text-[#1D28F2] hover:underline cursor-pointer"
                          >
                            {item.actionLabel}
                          </button>
                        )}
                      </div>
                    );
                  })
                )}
              </div>

              {/* Footer Penutup */}
              <div className="bg-[#EFE9DA]/60 border-t border-[#D5CBB8] px-3.5 py-2 text-[11px] text-[#6B645C] rounded-b-2xl flex items-center justify-between gap-2">
                <span>{notifications.length} catatan tersimpan</span>
                {unreadCount > 0 && <span>Klik item untuk menandai dibaca</span>}
              </div>
            </div>
          </>,
          document.body
        )
      : null;

  return (
    <div className="relative overflow-visible">
      <button
        ref={bellBtnRef}
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        title="Log Notifikasi & Error"
        aria-label="Buka Log Notifikasi & Error"
        aria-expanded={open}
        className="relative overflow-visible p-2 rounded-xl bg-[#FCFBF7] hover:bg-[#F4EFE2] border border-[#DFD7C5] hover:border-[#C7BDA8] text-[#121224] transition-colors cursor-pointer shrink-0"
      >
        <Bell className="w-4 h-4" />
        {unreadCount > 0 && (
          <span
            className={`absolute -top-1.5 -right-1.5 min-w-[20px] h-5 px-1.5 rounded-full text-[10px] font-mono font-bold text-white flex items-center justify-center border border-[#EFE9DA] ${
              hasUrgentUnread ? 'bg-rose-600' : 'bg-[#1D28F2]'
            }`}
          >
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      {popoverNode}
    </div>
  );
}
