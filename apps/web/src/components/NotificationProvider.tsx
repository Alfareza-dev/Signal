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
  | 'settings_quota'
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
  read: boolean;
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
  const [notifications, setNotifications] = useState<AppNotificationItem[]>(() =>
    loadStoredNotifications('default')
  );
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
    setNotifications(loadStoredNotifications(scopeKey));
  }, [scopeKey]);

  const setWorkspaceScope = useCallback((nextScope: string) => {
    const clean = (nextScope || '').trim().toLowerCase() || 'default';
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
      const id = `notif-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const storedItem: AppNotificationItem = {
        id,
        type: input.type,
        title: input.title,
        message: input.message,
        source: input.source,
        actionLabel: input.actionLabel,
        actionTarget: input.actionTarget,
        createdAt: new Date().toLocaleTimeString('id-ID', {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        }),
        read: false,
      };

      if (input.onAction) {
        runtimeActionsRef.current.set(id, input.onAction);
      }

      setNotifications((prev) => {
        const next = [storedItem, ...prev].slice(0, MAX_NOTIFICATIONS);
        saveStoredNotifications(scopeKey, next);
        return next;
      });

      const toastItem: RuntimeNotificationToast = {
        ...storedItem,
        onAction: input.onAction,
      };
      setActiveToasts((prev) => [toastItem, ...prev].slice(0, 4));

      const duration =
        input.durationMs ??
        (input.type === 'error' || input.type === 'warning' ? 8500 : 4500);
      const timer = setTimeout(() => {
        dismissToast(id);
      }, duration);
      timersRef.current.set(id, timer);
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
  const [filterTab, setFilterTab] = useState<NotificationFilterTab>('all');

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

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        title="Log Notifikasi & Error"
        aria-label="Buka Log Notifikasi & Error"
        className="relative p-2 rounded-xl bg-[#FCFBF7] hover:bg-[#F4EFE2] border border-[#DFD7C5] hover:border-[#C7BDA8] text-[#121224] transition-colors cursor-pointer shrink-0"
      >
        <Bell className="w-4 h-4" />
        {unreadCount > 0 && (
          <span
            className={`absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-mono font-bold text-white flex items-center justify-center border border-[#EFE9DA] ${
              hasUrgentUnread ? 'bg-rose-600' : 'bg-[#1D28F2]'
            }`}
          >
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <>
          <div
            onClick={() => setOpen(false)}
            className="fixed inset-0 z-40"
            aria-hidden="true"
          />
          <div className="absolute right-0 top-full mt-2 w-[400px] max-w-[calc(100vw-2rem)] origin-top-right z-50 bg-[#FCFBF7] border border-[#DFD7C5] shadow-[0_16px_40px_rgba(18,18,36,0.14)] rounded-2xl overflow-hidden">
            <div className="px-4 py-3 border-b border-[#DFD7C5] bg-[#EFE9DA] space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-xs font-bold text-[#121224]">
                    Pusat Notifikasi
                  </h3>
                  <p className="text-[11px] text-[#5B5A6E]">
                    {notifications.length} catatan aktivitas tersimpan
                    {unreadCount > 0 ? ` · ${unreadCount} belum dibaca` : ''}
                  </p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {unreadCount > 0 && (
                    <button
                      type="button"
                      onClick={markAllRead}
                      title="Tandai Semua Dibaca"
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-[#DFD7C5] bg-[#FCFBF7] hover:bg-[#F4EFE2] text-[10.5px] font-semibold text-[#121224] cursor-pointer transition-colors"
                    >
                      <CheckCheck className="w-3 h-3 text-[#1D28F2]" />
                      <span>Tandai Semua Dibaca</span>
                    </button>
                  )}
                  {notifications.length > 0 && (
                    <button
                      type="button"
                      onClick={clearNotifications}
                      title="Bersihkan riwayat notifikasi"
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-[#DFD7C5] bg-[#FCFBF7] hover:bg-[#F4EFE2] text-[10.5px] font-semibold text-[#121224] cursor-pointer transition-colors"
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>Bersihkan</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Filter Tabs */}
              <div className="flex items-center gap-1.5">
                {(
                  [
                    { id: 'all', label: `Semua (${notifications.length})` },
                    { id: 'alerts', label: `Error & Peringatan (${alertCount})` },
                    { id: 'activity', label: `Aktivitas (${activityCount})` },
                  ] as const
                ).map((tab) => {
                  const active = filterTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setFilterTab(tab.id)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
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

            <div className="max-h-96 overflow-y-auto divide-y divide-[#DFD7C5]">
              {filteredNotifications.length === 0 ? (
                <div className="p-6 text-center text-xs text-[#5B5A6E]">
                  {notifications.length === 0
                    ? 'Belum ada log error, peringatan, atau aktivitas pada workspace ini.'
                    : 'Tidak ada notifikasi pada kategori ini.'}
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
                      className={`p-3.5 space-y-1.5 transition-colors ${
                        item.read
                          ? 'bg-[#FCFBF7]'
                          : 'bg-[#F4F6FF]/70 border-l-2 border-l-[#1D28F2]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-bold ${meta.badgeCls}`}
                        >
                          <Icon className="w-3 h-3" />
                          <span>{meta.label}</span>
                          {item.source ? ` · ${item.source}` : ''}
                        </span>
                        <span className="font-mono text-[10px] text-[#5B5A6E]">
                          {item.createdAt}
                        </span>
                      </div>
                      {item.title && (
                        <p className="text-xs font-bold text-[#121224]">
                          {item.title}
                        </p>
                      )}
                      <p className="text-xs text-[#4A4754] leading-relaxed">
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
                          className="text-[11px] font-bold text-[#1D28F2] hover:underline cursor-pointer"
                        >
                          {item.actionLabel}
                        </button>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
