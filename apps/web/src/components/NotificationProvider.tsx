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
  removeNotification: (id: string) => void;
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
      circleCls: 'bg-[#FEECEB] text-[#B42318] border border-[#F5C6BC]/80',
      iconCls: 'text-[#B42318]',
      label: 'Kendala Sistem',
    };
  }
  if (type === 'warning') {
    return {
      icon: AlertTriangle,
      badgeCls: 'bg-[#FDF6E7] text-[#5C3B09] border-[#E6C685]',
      circleCls: 'bg-[#FEF3C7] text-[#9A5B08] border border-[#F3D48A]/80',
      iconCls: 'text-[#9A5B08]',
      label: 'Peringatan',
    };
  }
  if (type === 'success') {
    return {
      icon: CheckCircle2,
      badgeCls: 'bg-[#EAF7EF] text-[#166534] border-[#BCE3CA]',
      circleCls: 'bg-[#E6F6EE] text-[#047857] border border-[#BDE5CE]/80',
      iconCls: 'text-[#047857]',
      label: 'Berhasil',
    };
  }
  return {
    icon: Info,
    badgeCls: 'bg-[#EEF0FF] text-[#1D28F2] border-[#CFD6FF]',
    circleCls: 'bg-[#EEF0FF] text-[#1D28F2] border border-[#D4DAFF]',
    iconCls: 'text-[#1D28F2]',
    label: 'Aktivitas',
  };
}

function formatRelativeNotificationTime(
  item: Pick<AppNotificationItem, 'createdAt' | 'updatedAtMs'>,
  nowMs: number
): string {
  if (
    typeof item.updatedAtMs !== 'number' ||
    !Number.isFinite(item.updatedAtMs)
  ) {
    return item.createdAt;
  }
  const diffMs = Math.max(0, nowMs - item.updatedAtMs);
  if (diffMs < 45_000) return 'Baru saja';
  const diffMins = Math.floor(diffMs / 60_000);
  if (diffMins < 60) return `${diffMins} mnt lalu`;
  const diffHours = Math.floor(diffMs / 3_600_000);
  if (diffHours < 24) return `${diffHours} jam lalu`;
  const diffDays = Math.floor(diffMs / 86_400_000);
  if (diffDays === 1) return 'Kemarin';
  if (diffDays < 7) return `${diffDays} hari lalu`;
  return new Date(item.updatedAtMs).toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'short',
  });
}

function getStorageKey(scopeKey: string) {
  const normalized = scopeKey.trim().toLowerCase() || 'guest';
  return `${STORAGE_KEY_PREFIX}:${normalized}`;
}

function loadStoredNotifications(scopeKey: string): AppNotificationItem[] {
  if (typeof window === 'undefined') return [];
  if (!scopeKey || scopeKey === 'guest') return [];
  try {
    const raw = localStorage.getItem(getStorageKey(scopeKey));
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
  const [scopeKey, setScopeKey] = useState<string>('guest');
  const scopeKeyRef = useRef<string>('guest');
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
    timersRef.current.forEach((timer) => clearTimeout(timer));
    timersRef.current.clear();
    runtimeActionsRef.current.clear();
    setActiveToasts([]);
    setNotifications(loadStoredNotifications(scopeKey));
  }, [scopeKey]);

  const setWorkspaceScope = useCallback((nextScope: string) => {
    const clean = (nextScope || '').trim().toLowerCase() || 'guest';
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

  const removeNotification = useCallback(
    (id: string) => {
      runtimeActionsRef.current.delete(id);
      setNotifications((prev) => {
        const next = prev.filter((n) => n.id !== id);
        saveStoredNotifications(scopeKey, next);
        return next;
      });
    },
    [scopeKey]
  );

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
      removeNotification,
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
      removeNotification,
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
    removeNotification,
    clearNotifications,
    triggerNotificationAction,
  } = useNotifications();
  const [open, setOpen] = useState(false);
  const [filterTab, setFilterTab] = useState<NotificationFilterTab>('all');
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const containerRef = useRef<HTMLDivElement>(null);
  const bellBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    setNowMs(Date.now());
    const interval = setInterval(() => setNowMs(Date.now()), 30_000);

    const handlePointerOutside = (e: MouseEvent | TouchEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        bellBtnRef.current?.focus();
      }
    };

    document.addEventListener('mousedown', handlePointerOutside);
    document.addEventListener('touchstart', handlePointerOutside);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      clearInterval(interval);
      document.removeEventListener('mousedown', handlePointerOutside);
      document.removeEventListener('touchstart', handlePointerOutside);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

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

  const filterTabs: Array<{
    id: NotificationFilterTab;
    label: string;
    count: number;
  }> = [
    { id: 'all', label: 'Semua', count: notifications.length },
    { id: 'alerts', label: 'Peringatan', count: alertCount },
    { id: 'activity', label: 'Aktivitas', count: activityCount },
  ];

  const emptyTitle =
    notifications.length === 0
      ? 'Belum ada notifikasi'
      : filterTab === 'alerts'
      ? 'Belum ada peringatan'
      : 'Belum ada aktivitas';

  const emptyDescription =
    notifications.length === 0
      ? 'Info penarikan data, sintesis AI, dan status koneksi akun akan muncul di sini.'
      : filterTab === 'alerts'
      ? 'Semua koneksi akun dan proses riset saat ini berjalan tanpa kendala.'
      : 'Riwayat penarikan data dan sintesis AI terbaru akan tercatat di sini.';

  return (
    <div ref={containerRef} className="relative inline-flex overflow-visible">
      <button
        ref={bellBtnRef}
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        title="Pusat Notifikasi"
        aria-label={
          unreadCount > 0
            ? `Pusat Notifikasi (${unreadCount} belum dibaca)`
            : 'Pusat Notifikasi'
        }
        aria-expanded={open}
        aria-haspopup="dialog"
        className={`relative overflow-visible p-2 min-h-[40px] min-w-[40px] sm:min-h-0 sm:min-w-0 inline-flex items-center justify-center rounded-xl border transition-all shrink-0 ${
          open
            ? 'bg-[#EEF0FF] border-[#1D28F2]/40 text-[#1D28F2] ring-2 ring-[#1D28F2]/15'
            : 'bg-[#FCFBF8] hover:bg-[#F3EFE4] border-[#DFD7C5] hover:border-[#C7BDA8] text-[#121224]'
        }`}
      >
        <Bell className="w-4 h-4" aria-hidden="true" />
        {unreadCount > 0 && (
          <span
            aria-hidden="true"
            className="absolute -top-1 -right-1 min-w-[17px] h-[17px] px-1 rounded-full bg-[#1D28F2] text-[10px] font-mono font-bold leading-none tabular-nums text-white flex items-center justify-center ring-2 ring-[#EFE9DA]"
          >
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Pusat Notifikasi"
          className="fixed inset-x-3 top-16 max-h-[calc(100dvh-5rem)] sm:inset-x-auto sm:absolute sm:right-0 sm:top-full sm:mt-2 sm:max-h-none z-50 sm:w-[400px] sm:max-w-[calc(100vw-2rem)] rounded-2xl bg-[#FCFBF8] border border-[#E2DCD0] shadow-[0_18px_42px_-12px_rgba(18,18,36,0.16),0_4px_12px_-2px_rgba(18,18,36,0.06)] flex flex-col overflow-hidden text-left"
        >
          {/* Header & Segmented Filter */}
          <div className="px-4 pt-3.5 pb-3 border-b border-[#ECE6D8] space-y-2.5 bg-[#FCFBF8]">
            <div className="flex items-center justify-between gap-2 min-w-0">
              <div className="flex items-center gap-2 min-w-0">
                <h3 className="text-[13.5px] font-semibold text-[#121224] tracking-tight whitespace-nowrap">
                  Pusat Notifikasi
                </h3>
                {unreadCount > 0 && (
                  <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-[#EEF0FF] text-[#1D28F2] text-[10.5px] font-semibold tabular-nums whitespace-nowrap shrink-0">
                    {unreadCount} baru
                  </span>
                )}
              </div>

              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={markAllRead}
                  className="inline-flex items-center gap-1 px-2 py-1 -mr-1.5 rounded-lg text-xs font-medium text-[#1D28F2] hover:bg-[#EEF0FF]/80 transition-colors whitespace-nowrap shrink-0"
                >
                  <CheckCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>Tandai dibaca</span>
                </button>
              )}
            </div>

            <div
              role="tablist"
              aria-label="Filter kategori notifikasi"
              className="grid grid-cols-3 gap-1 bg-[#F1EDE2] p-1 rounded-xl"
            >
              {filterTabs.map((tab) => {
                const active = filterTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setFilterTab(tab.id)}
                    className={`min-w-0 px-2 py-1.5 rounded-lg text-xs font-medium transition-all flex items-center justify-center gap-1.5 whitespace-nowrap ${
                      active
                        ? 'bg-white text-[#121224] shadow-xs'
                        : 'text-[#57524A] hover:text-[#121224]'
                    }`}
                  >
                    <span className="truncate">{tab.label}</span>
                    {tab.count > 0 && (
                      <span
                        className={`text-[10.5px] font-mono tabular-nums ${
                          active ? 'text-[#1D28F2]' : 'text-[#5B5A6E]'
                        }`}
                      >
                        {tab.count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Notification Items / Empty State */}
          <div className="w-full min-w-0 flex-1 min-h-0 max-h-[340px] overflow-y-auto overflow-x-hidden">
            {filteredNotifications.length === 0 ? (
              <div className="py-10 px-6 flex flex-col items-center justify-center text-center">
                <div className="w-11 h-11 rounded-full bg-[#F2EFE6] flex items-center justify-center mb-3 text-[#57524A]">
                  <Bell className="w-5 h-5" aria-hidden="true" />
                </div>
                <p className="text-[13px] font-semibold text-[#121224]">
                  {emptyTitle}
                </p>
                <p className="text-xs text-[#5B5A6E] leading-relaxed max-w-[260px] mt-1">
                  {emptyDescription}
                </p>
              </div>
            ) : (
              <ul className="divide-y divide-[#ECE6D8]/80">
                {filteredNotifications.map((item) => {
                  const meta = getKindMeta(item.type);
                  const Icon = meta.icon;
                  const resolvedTitle =
                    item.title?.trim() ||
                    (item.source ? `${meta.label} · ${item.source}` : meta.label);
                  const relativeTime = formatRelativeNotificationTime(item, nowMs);

                  return (
                    <li
                      key={item.id}
                      onClick={() => {
                        if (!item.read) markRead(item.id);
                      }}
                      className={`group relative flex items-start gap-3 px-4 py-3 transition-colors ${
                        item.read
                          ? 'bg-[#FCFBF8] hover:bg-[#F6F3EA]/80'
                          : 'bg-[#F4F6FF]/65 hover:bg-[#EEF1FF]/70 cursor-pointer'
                      }`}
                    >
                      <div
                        className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 mt-0.5 ${meta.circleCls}`}
                        aria-hidden="true"
                      >
                        <Icon className="w-4 h-4" />
                      </div>

                      <div className="flex-1 min-w-0">
                        <div className="flex items-start justify-between gap-2 min-w-0">
                          <p className="text-[12.5px] font-semibold text-[#121224] leading-snug break-words">
                            {resolvedTitle}
                          </p>

                          <div className="flex items-center gap-1.5 shrink-0 mt-0.5">
                            {!item.read && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  markRead(item.id);
                                }}
                                title="Tandai sudah dibaca"
                                aria-label={`Tandai ${resolvedTitle} sudah dibaca`}
                                className="p-1 -m-1 rounded-full flex items-center justify-center"
                              >
                                <span
                                  aria-hidden="true"
                                  className="w-2 h-2 rounded-full bg-[#1D28F2] shrink-0"
                                />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                removeNotification(item.id);
                              }}
                              title="Hapus notifikasi"
                              aria-label={`Hapus notifikasi ${resolvedTitle}`}
                              className="opacity-75 sm:opacity-0 sm:group-hover:opacity-100 focus-visible:opacity-100 p-1.5 sm:p-1 -m-1 rounded-md text-[#5B5A6E] hover:text-[#121224] hover:bg-[#EAE4D5] transition-opacity"
                            >
                              <X className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        </div>

                        <p className="text-xs text-[#4A4754] leading-relaxed line-clamp-2 break-words mt-0.5">
                          {item.message}
                        </p>

                        <div className="mt-1.5 flex items-center gap-2 flex-wrap text-[11px] text-[#5B5A6E]">
                          <span className="tabular-nums" title={item.createdAt}>
                            {relativeTime}
                          </span>
                          {item.source && item.title && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-medium text-[#57524A] truncate max-w-[140px]">
                                {item.source}
                              </span>
                            </>
                          )}
                          {item.actionLabel && (
                            <>
                              <span aria-hidden="true">·</span>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  triggerNotificationAction(item);
                                  setOpen(false);
                                }}
                                className="font-semibold text-[#1D28F2] hover:underline"
                              >
                                {item.actionLabel}
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          {/* Thin Footer */}
          <div className="border-t border-[#ECE6D8] bg-[#F7F4EC]/70 px-4 py-2.5 flex items-center justify-between gap-2">
            <span className="text-[11.5px] text-[#5B5A6E] tabular-nums">
              {notifications.length > 0
                ? `${notifications.length} catatan tersimpan`
                : '0 catatan'}
            </span>
            {notifications.length > 0 && (
              <button
                type="button"
                onClick={clearNotifications}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#57524A] hover:text-[#B42318] transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Bersihkan</span>
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
