import type { SocialPlatformKey } from './types';

/**
 * "Login di Browser Server" (remote login): the worker opens the platform's
 * login page in a headless Chrome, streams CDP screencast frames to the user
 * and replays their clicks/keystrokes. The user types the password and solves
 * 2FA/CAPTCHA themselves; only the resulting session cookies are kept.
 */

export const REMOTE_LOGIN_JOB_NAME = 'remote-login-session';
/** How long the live browser stays open waiting for the user to finish. */
export const REMOTE_LOGIN_SESSION_TIMEOUT_MS = 180_000;
/** How long a session may wait for a free Playwright slot before giving up. */
export const REMOTE_LOGIN_QUEUE_TIMEOUT_MS = 120_000;
/** Redis TTL of the session ownership record (queue wait + session + slack). */
export const REMOTE_LOGIN_META_TTL_SECONDS = 420;
export const REMOTE_LOGIN_VIEWPORT = { width: 1024, height: 768 } as const;
export const REMOTE_LOGIN_MAX_TEXT_LENGTH = 512;

export const REMOTE_LOGIN_URLS: Record<SocialPlatformKey, string> = {
  twitter: 'https://x.com/i/flow/login',
  instagram: 'https://www.instagram.com/accounts/login/',
  tiktok: 'https://www.tiktok.com/login',
  threads: 'https://www.threads.net/login',
  facebook: 'https://www.facebook.com/login',
};

/**
 * Hosts the remote browser may navigate its top-level page to. Includes the
 * platform itself plus the SSO providers its login page links to. Anything
 * else (and every private/loopback address) is blocked so the server-side
 * browser cannot be steered at internal services.
 */
const SSO_HOSTS = ['accounts.google.com', 'appleid.apple.com', 'gstatic.com', 'google.com'];
const REMOTE_LOGIN_ALLOWED_HOSTS: Record<SocialPlatformKey, string[]> = {
  twitter: ['x.com', 'twitter.com', 'twimg.com', ...SSO_HOSTS],
  instagram: ['instagram.com', 'facebook.com', 'fbcdn.net', 'cdninstagram.com', ...SSO_HOSTS],
  tiktok: ['tiktok.com', 'tiktokv.com', 'tiktokcdn.com', 'byteoversea.com', ...SSO_HOSTS],
  threads: ['threads.net', 'threads.com', 'instagram.com', 'facebook.com', ...SSO_HOSTS],
  facebook: ['facebook.com', 'fb.com', 'fbcdn.net', 'messenger.com', ...SSO_HOSTS],
};

export function remoteLoginOutChannel(sessionId: string): string {
  return `signal:remote-login:${sessionId}:out`;
}

export function remoteLoginInChannel(sessionId: string): string {
  return `signal:remote-login:${sessionId}:in`;
}

export function remoteLoginMetaKey(sessionId: string): string {
  return `signal:remote-login:${sessionId}:meta`;
}

/** Last status/frame, replayed to a stream that subscribes late. */
export function remoteLoginLastStatusKey(sessionId: string): string {
  return `signal:remote-login:${sessionId}:status`;
}

export function remoteLoginLastFrameKey(sessionId: string): string {
  return `signal:remote-login:${sessionId}:frame`;
}

export function remoteLoginUserLockKey(userId: string): string {
  return `signal:remote-login:user:${userId}`;
}

export function hasRemoteLoginAuthCookie(
  platform: SocialPlatformKey,
  cookies: Array<{ name: string; value: string }>
): boolean {
  const byName = new Map(cookies.map((c) => [c.name, c.value]));
  if (platform === 'twitter') return Boolean(byName.get('auth_token'));
  if (platform === 'tiktok') {
    return Boolean(byName.get('sessionid') || byName.get('sid_tt'));
  }
  if (platform === 'facebook') {
    return Boolean(byName.get('c_user') && byName.get('xs'));
  }
  return Boolean(byName.get('sessionid'));
}

export function isPrivateOrLocalHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) {
    return true;
  }
  if (host.includes(':')) {
    // IPv6 literal: loopback, unspecified, unique-local, link-local, v4-mapped.
    return (
      host === '::1' ||
      host === '::' ||
      /^f[cd][0-9a-f]{0,2}:/.test(host) ||
      host.startsWith('fe80:') ||
      host.startsWith('::ffff:')
    );
  }
  const v4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127)
    );
  }
  // A bare single-label name (e.g. "redis", "postgres") resolves inside the
  // server's network, never to a public login page.
  return !host.includes('.');
}

/** Whether the remote browser may load `rawUrl` as a top-level navigation. */
export function isRemoteLoginNavigationAllowed(
  platform: SocialPlatformKey,
  rawUrl: string
): boolean {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return false;
  }
  if (url.protocol === 'about:' || url.protocol === 'data:' || url.protocol === 'blob:') {
    return true;
  }
  if (url.protocol !== 'https:') return false;
  const host = url.hostname.toLowerCase();
  if (isPrivateOrLocalHost(host)) return false;
  return REMOTE_LOGIN_ALLOWED_HOSTS[platform].some(
    (allowed) => host === allowed || host.endsWith(`.${allowed}`)
  );
}

/** Keys the user may press that `Input.insertText` cannot express. */
export const REMOTE_LOGIN_ALLOWED_KEYS = [
  'Enter',
  'Backspace',
  'Delete',
  'Tab',
  'Escape',
  'ArrowLeft',
  'ArrowRight',
  'ArrowUp',
  'ArrowDown',
  'Home',
  'End',
  'Shift+Tab',
  'ControlOrMeta+a',
] as const;
export type RemoteLoginKey = (typeof REMOTE_LOGIN_ALLOWED_KEYS)[number];

export type RemoteLoginInputEvent =
  | {
      type: 'mouse';
      action: 'down' | 'up' | 'move';
      /** Coordinates in CSS pixels of the remote viewport. */
      x: number;
      y: number;
      button?: 'left' | 'right' | 'middle' | 'none';
      clickCount?: number;
    }
  | { type: 'wheel'; x: number; y: number; deltaX: number; deltaY: number }
  | { type: 'text'; text: string }
  | { type: 'key'; key: RemoteLoginKey };

const MOUSE_ACTIONS = new Set(['down', 'up', 'move']);
const MOUSE_BUTTONS = new Set(['left', 'right', 'middle', 'none']);

function clampNum(v: unknown, min: number, max: number): number | null {
  if (typeof v !== 'number' || !Number.isFinite(v)) return null;
  return Math.min(max, Math.max(min, v));
}

/**
 * Validates an untrusted input event from the browser. Returns null when the
 * event is malformed so the API can reject it before it reaches the worker.
 */
export function sanitizeRemoteLoginInput(raw: unknown): RemoteLoginInputEvent | null {
  if (!raw || typeof raw !== 'object') return null;
  const ev = raw as Record<string, unknown>;
  const maxX = REMOTE_LOGIN_VIEWPORT.width;
  const maxY = REMOTE_LOGIN_VIEWPORT.height;

  if (ev.type === 'mouse') {
    if (typeof ev.action !== 'string' || !MOUSE_ACTIONS.has(ev.action)) return null;
    const x = clampNum(ev.x, 0, maxX);
    const y = clampNum(ev.y, 0, maxY);
    if (x === null || y === null) return null;
    const button =
      typeof ev.button === 'string' && MOUSE_BUTTONS.has(ev.button)
        ? (ev.button as 'left' | 'right' | 'middle' | 'none')
        : 'left';
    const clickCount = clampNum(ev.clickCount, 0, 3) ?? 1;
    return {
      type: 'mouse',
      action: ev.action as 'down' | 'up' | 'move',
      x,
      y,
      button,
      clickCount: Math.round(clickCount),
    };
  }
  if (ev.type === 'wheel') {
    const x = clampNum(ev.x, 0, maxX);
    const y = clampNum(ev.y, 0, maxY);
    const deltaX = clampNum(ev.deltaX, -2000, 2000);
    const deltaY = clampNum(ev.deltaY, -2000, 2000);
    if (x === null || y === null || deltaX === null || deltaY === null) return null;
    return { type: 'wheel', x, y, deltaX, deltaY };
  }
  if (ev.type === 'text') {
    if (typeof ev.text !== 'string' || ev.text.length === 0) return null;
    if (ev.text.length > REMOTE_LOGIN_MAX_TEXT_LENGTH) return null;
    // Drop control characters; Enter/Tab etc. go through `key` events.
    const text = ev.text.replace(/[\u0000-\u001f\u007f]/g, '');
    return text ? { type: 'text', text } : null;
  }
  if (ev.type === 'key') {
    if (
      typeof ev.key !== 'string' ||
      !(REMOTE_LOGIN_ALLOWED_KEYS as readonly string[]).includes(ev.key)
    ) {
      return null;
    }
    return { type: 'key', key: ev.key as RemoteLoginKey };
  }
  return null;
}

export type RemoteLoginState =
  | 'queued'
  | 'starting'
  | 'live'
  | 'capturing'
  | 'connected'
  | 'cancelled'
  | 'timeout'
  | 'error';

export const REMOTE_LOGIN_TERMINAL_STATES: ReadonlySet<RemoteLoginState> = new Set([
  'connected',
  'cancelled',
  'timeout',
  'error',
]);

export type RemoteLoginStreamEvent =
  | {
      type: 'status';
      state: RemoteLoginState;
      message?: string;
      /** ISO time the live session closes on its own. */
      expiresAt?: string;
      accountLabel?: string;
    }
  | {
      type: 'frame';
      /** Base64 JPEG. */
      data: string;
      /** Remote viewport size in CSS pixels the frame represents. */
      width: number;
      height: number;
    };

export interface RemoteLoginJobPayload {
  sessionId: string;
  userId: string;
  platform: SocialPlatformKey;
}

export interface RemoteLoginJobResult {
  status: 'connected' | 'cancelled' | 'timeout' | 'error';
  cookieString?: string;
  detectedUsername?: string;
  message: string;
}

export interface RemoteLoginStartResponseDto {
  sessionId: string;
  platform: SocialPlatformKey;
  viewport: { width: number; height: number };
}
