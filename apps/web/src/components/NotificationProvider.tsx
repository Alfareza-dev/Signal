'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  AlertTriangle,
  Bell,
  CheckCircle2,
  Info,
  Trash2,
  X,
} from 'lucide-react';

export type NotificationKind = 'error' | 'warning' | 'success' | 'info';

export interface AppNotificationInput {
  type: NotificationKind;
  title?: string;
  message: string;
  source?: string;
  actionLabel?: string;
  onAction?: () => void;
  durationMs?: number;
}

export interface AppNotificationItem extends AppNotificationInput {
  id: string;
  createdAt: string;
  read: boolean;
}

interface NotificationContextValue {
  notifications: AppNotificationItem[];
  unreadCount: number;
  notify: (input: AppNotificationInput) => void;
  markAllRead: () => void;
  clearNotifications: () => void;
  dismissToast: (id: string) => void;
}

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
      badgeCls: 'bg-rose-100 text-rose-800 border-rose-300',
      iconCls: 'text-rose-600',
      label: 'Error',
    };
  }
  if (type === 'warning') {
    return {
      icon: AlertTriangle,
      badgeCls: 'bg-amber-100 text-amber-800 border-amber-300',
      iconCls: 'text-amber-600',
      label: 'Peringatan',
    };
  }
  if (type === 'success') {
    return {
      icon: CheckCircle2,
      badgeCls: 'bg-emerald-100 text-emerald-800 border-emerald-300',
      iconCls: 'text-emerald-600',
      label: 'Berhasil',
    };
  }
  return {
    icon: Info,
    badgeCls: 'bg-[#EDEBFF] text-[#1A1AFF] border-[#1A1AFF]/30',
    iconCls: 'text-[#1A1AFF]',
    label: 'Info',
  };
}

export function NotificationProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [notifications, setNotifications] = useState<AppNotificationItem[]>([]);
  const [activeToasts, setActiveToasts] = useState<AppNotificationItem[]>([]);
  const timersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(
    new Map()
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
      const item: AppNotificationItem = {
        ...input,
        id,
        createdAt: new Date().toLocaleTimeString('id-ID', {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        }),
        read: false,
      };

      setNotifications((prev) => [item, ...prev].slice(0, 50));
      setActiveToasts((prev) => [item, ...prev].slice(0, 4));

      const duration =
        input.durationMs ??
        (input.type === 'error' || input.type === 'warning' ? 8500 : 4500);
      const timer = setTimeout(() => {
        dismissToast(id);
      }, duration);
      timersRef.current.set(id, timer);
    },
    [dismissToast]
  );

  const markAllRead = useCallback(() => {
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
  }, []);

  const clearNotifications = useCallback(() => {
    setNotifications([]);
  }, []);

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
      clearNotifications,
      dismissToast,
    }),
    [
      notifications,
      unreadCount,
      notify,
      markAllRead,
      clearNotifications,
      dismissToast,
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
          return (
            <div
              key={toast.id}
              className="pointer-events-auto rounded-xl bg-[#FAF6F0] text-[#18181B] border-[1.5px] border-[#18181B] shadow-[4px_4px_0px_0px_#18181B] p-3.5 flex items-start gap-2.5"
            >
              <Icon className={`w-4 h-4 mt-0.5 shrink-0 ${meta.iconCls}`} />
              <div className="flex-1 min-w-0 space-y-1">
                {toast.title && (
                  <p className="text-xs font-bold text-[#18181B] leading-snug">
                    {toast.title}
                  </p>
                )}
                <p className="text-xs text-[#3F3F46] leading-relaxed break-words">
                  {toast.message}
                </p>
                {toast.actionLabel && toast.onAction && (
                  <button
                    type="button"
                    onClick={() => {
                      toast.onAction?.();
                      dismissToast(toast.id);
                    }}
                    className="inline-flex items-center gap-1 text-[11.5px] font-bold text-[#1A1AFF] hover:underline cursor-pointer pt-0.5"
                  >
                    {toast.actionLabel}
                  </button>
                )}
              </div>
              <button
                type="button"
                aria-label="Tutup notifikasi"
                onClick={() => dismissToast(toast.id)}
                className="p-1 rounded-md text-[#5B5A6E] hover:text-[#18181B] hover:bg-[#EAE5D6] cursor-pointer shrink-0"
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
  const { notifications, unreadCount, markAllRead, clearNotifications } =
    useNotifications();
  const [open, setOpen] = useState(false);

  const hasUrgentUnread = notifications.some(
    (n) => !n.read && (n.type === 'error' || n.type === 'warning')
  );

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => {
          const next = !open;
          setOpen(next);
          if (next) markAllRead();
        }}
        title="Log Notifikasi & Error"
        aria-label="Buka Log Notifikasi & Error"
        className="relative p-2 rounded-xl bg-[#FAF6F0] hover:bg-[#EAE5D6] border-[1.5px] border-[#18181B] text-[#18181B] transition-colors cursor-pointer shrink-0"
      >
        <Bell className="w-4 h-4" />
        {unreadCount > 0 && (
          <span
            className={`absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-mono font-bold text-white flex items-center justify-center border border-[#18181B] ${
              hasUrgentUnread ? 'bg-rose-600' : 'bg-[#1A1AFF]'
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
          <div className="absolute right-0 mt-2 w-80 sm:w-96 z-50 rounded-2xl bg-[#FAF6F0] border-[1.5px] border-[#18181B] shadow-[4px_4px_0px_0px_#18181B] overflow-hidden">
            <div className="px-4 py-3 border-b-[1.5px] border-[#18181B] bg-[#F4EFE2] flex items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-bold text-[#18181B]">
                  Log Notifikasi &amp; Error
                </h3>
                <p className="text-[11px] text-[#5B5A6E]">
                  {notifications.length} catatan aktivitas terbaru
                </p>
              </div>
              {notifications.length > 0 && (
                <button
                  type="button"
                  onClick={clearNotifications}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-[#18181B]/30 bg-[#FAF6F0] hover:bg-[#EAE5D6] text-[11px] font-semibold text-[#18181B] cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" />
                  <span>Bersihkan</span>
                </button>
              )}
            </div>

            <div className="max-h-96 overflow-y-auto divide-y divide-[#18181B]/15">
              {notifications.length === 0 ? (
                <div className="p-6 text-center text-xs text-[#5B5A6E]">
                  Belum ada log error atau peringatan pada sesi ini.
                </div>
              ) : (
                notifications.map((item) => {
                  const meta = getKindMeta(item.type);
                  const Icon = meta.icon;
                  return (
                    <div key={item.id} className="p-3.5 space-y-1.5">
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
                        <p className="text-xs font-bold text-[#18181B]">
                          {item.title}
                        </p>
                      )}
                      <p className="text-xs text-[#3F3F46] leading-relaxed">
                        {item.message}
                      </p>
                      {item.actionLabel && item.onAction && (
                        <button
                          type="button"
                          onClick={() => {
                            item.onAction?.();
                            setOpen(false);
                          }}
                          className="text-[11px] font-bold text-[#1A1AFF] hover:underline cursor-pointer"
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
