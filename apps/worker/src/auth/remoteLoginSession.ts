import type {
  Browser,
  BrowserContext,
  CDPSession,
  Page,
} from 'playwright';
import IORedis from 'ioredis';
import {
  hasRemoteLoginAuthCookie,
  isPrivateOrLocalHost,
  isRemoteLoginNavigationAllowed,
  REMOTE_LOGIN_META_TTL_SECONDS,
  REMOTE_LOGIN_QUEUE_TIMEOUT_MS,
  REMOTE_LOGIN_SESSION_TIMEOUT_MS,
  REMOTE_LOGIN_URLS,
  REMOTE_LOGIN_VIEWPORT,
  remoteLoginInChannel,
  remoteLoginLastFrameKey,
  remoteLoginLastStatusKey,
  remoteLoginOutChannel,
  RemoteLoginInputEvent,
  RemoteLoginJobPayload,
  RemoteLoginJobResult,
  RemoteLoginStreamEvent,
  sanitizeRemoteLoginInput,
} from '@signal/shared';
import { launchHeadlessBrowser } from '../common/browser-launcher';
import { prisma } from '../prisma';
import {
  acquirePlaywrightSlot,
  releasePlaywrightSlot,
} from '../scrapers/playwright-fallback';
import {
  DESKTOP_USER_AGENTS,
  extractLoggedInUsername,
  formatCapturedCookieHeader,
} from './socialLoginCapture';

const COOKIE_POLL_MS = 1000;
const SCREENCAST_OPTIONS = {
  format: 'jpeg' as const,
  quality: 60,
  maxWidth: REMOTE_LOGIN_VIEWPORT.width,
  maxHeight: REMOTE_LOGIN_VIEWPORT.height,
  everyNthFrame: 1,
};

class RemoteLoginStop extends Error {
  constructor(readonly reason: 'cancelled' | 'timeout') {
    super(reason);
  }
}

/**
 * Runs one remote login: a headless Chrome on the platform's login page,
 * streamed to the requesting user through Redis pub/sub (the API relays it
 * over an owner-checked SSE stream). Holds a process-wide Playwright slot for
 * its whole life so it never runs alongside more scraping browsers than
 * PLAYWRIGHT_MAX_CONCURRENCY allows.
 */
export async function runRemoteLoginSession(
  connection: IORedis,
  payload: RemoteLoginJobPayload
): Promise<RemoteLoginJobResult> {
  const { sessionId, platform, userId } = payload;
  const pub = connection.duplicate({ maxRetriesPerRequest: 2 });
  const sub = connection.duplicate({ maxRetriesPerRequest: null });
  pub.on('error', () => undefined);
  sub.on('error', () => undefined);

  const outChannel = remoteLoginOutChannel(sessionId);
  const publish = (event: RemoteLoginStreamEvent) => {
    const raw = JSON.stringify(event);
    pub.publish(outChannel, raw).catch(() => undefined);
    const key =
      event.type === 'frame'
        ? remoteLoginLastFrameKey(sessionId)
        : remoteLoginLastStatusKey(sessionId);
    pub.set(key, raw, 'EX', REMOTE_LOGIN_META_TTL_SECONDS).catch(() => undefined);
  };

  const stopController = new AbortController();
  let stopReason: 'cancelled' | 'timeout' | null = null;
  const stop = (reason: 'cancelled' | 'timeout') => {
    if (stopReason) return;
    stopReason = reason;
    stopController.abort();
  };

  const inputQueue: RemoteLoginInputEvent[] = [];
  let wakeInput: (() => void) | null = null;
  await sub.subscribe(remoteLoginInChannel(sessionId));
  sub.on('message', (_channel, raw) => {
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return;
    }
    if ((parsed as { type?: string })?.type === 'cancel') {
      stop('cancelled');
      wakeInput?.();
      return;
    }
    const ev = sanitizeRemoteLoginInput(parsed);
    if (!ev) return;
    inputQueue.push(ev);
    wakeInput?.();
  });

  let slotHeld = false;
  let browser: Browser | null = null;
  let context: BrowserContext | null = null;

  try {
    publish({
      type: 'status',
      state: 'queued',
      message: 'Menunggu browser server yang tersedia...',
    });
    const queueTimer = setTimeout(() => stop('timeout'), REMOTE_LOGIN_QUEUE_TIMEOUT_MS);
    try {
      await acquirePlaywrightSlot(stopController.signal);
      slotHeld = true;
    } catch {
      throw new RemoteLoginStop(stopReason ?? 'timeout');
    } finally {
      clearTimeout(queueTimer);
    }

    publish({ type: 'status', state: 'starting', message: 'Membuka browser server...' });

    const settings = await prisma.workspaceSetting
      .findUnique({ where: { userId } })
      .catch(() => null);
    browser = await launchHeadlessBrowser(settings?.proxyEndpoint || undefined);
    context = await browser.newContext({
      userAgent: DESKTOP_USER_AGENTS[0],
      locale: 'id-ID',
      viewport: { ...REMOTE_LOGIN_VIEWPORT },
    });
    if (stopReason) throw new RemoteLoginStop(stopReason);

    // Keep the server-side browser on the platform and its SSO providers.
    await context.route('**/*', (route) => {
      const req = route.request();
      let host = '';
      try {
        host = new URL(req.url()).hostname;
      } catch {
        // data:/blob: URLs have no host and are fine
      }
      if (host && isPrivateOrLocalHost(host)) {
        return route.abort('blockedbyclient');
      }
      if (
        req.isNavigationRequest() &&
        req.frame().parentFrame() === null &&
        !isRemoteLoginNavigationAllowed(platform, req.url())
      ) {
        return route.abort('blockedbyclient');
      }
      return route.continue();
    });

    // The streamed page follows popups (e.g. "Login dengan Google") and
    // returns to the previous page when a popup closes.
    const pageStack: Page[] = [];
    let cdp: CDPSession | null = null;
    let streamedPage: Page | null = null;

    const attach = async (target: Page) => {
      if (streamedPage === target) return;
      if (cdp) {
        await cdp.send('Page.stopScreencast').catch(() => undefined);
        await cdp.detach().catch(() => undefined);
        cdp = null;
      }
      streamedPage = target;
      await target.setViewportSize({ ...REMOTE_LOGIN_VIEWPORT }).catch(() => undefined);
      const session = await context!.newCDPSession(target);
      cdp = session;
      session.on('Page.screencastFrame', (frame) => {
        session
          .send('Page.screencastFrameAck', { sessionId: frame.sessionId })
          .catch(() => undefined);
        if (cdp !== session) return;
        publish({
          type: 'frame',
          data: frame.data,
          width: frame.metadata.deviceWidth || REMOTE_LOGIN_VIEWPORT.width,
          height: frame.metadata.deviceHeight || REMOTE_LOGIN_VIEWPORT.height,
        });
      });
      await session.send('Page.startScreencast', SCREENCAST_OPTIONS);
    };

    context.on('page', (popup) => {
      pageStack.push(popup);
      void attach(popup).catch(() => undefined);
      popup.on('close', () => {
        const idx = pageStack.indexOf(popup);
        if (idx >= 0) pageStack.splice(idx, 1);
        const top = pageStack[pageStack.length - 1];
        if (top && streamedPage === popup) {
          streamedPage = null;
          void attach(top).catch(() => undefined);
        }
      });
    });

    const page = await context.newPage();
    // context.on('page') already pushed and attached it.
    await page
      .goto(REMOTE_LOGIN_URLS[platform], { waitUntil: 'domcontentloaded', timeout: 45_000 })
      .catch(() => undefined);
    if (stopReason) throw new RemoteLoginStop(stopReason);

    const expiresAt = new Date(Date.now() + REMOTE_LOGIN_SESSION_TIMEOUT_MS);
    const sessionTimer = setTimeout(() => {
      stop('timeout');
      wakeInput?.();
    }, REMOTE_LOGIN_SESSION_TIMEOUT_MS);
    publish({
      type: 'status',
      state: 'live',
      expiresAt: expiresAt.toISOString(),
      message: 'Silakan login langsung di layar di bawah.',
    });

    const dispatch = async (ev: RemoteLoginInputEvent) => {
      const target = streamedPage;
      const session = cdp as CDPSession | null;
      if (!target || !session || target.isClosed()) return;
      if (ev.type === 'mouse') {
        await session.send('Input.dispatchMouseEvent', {
          type:
            ev.action === 'down'
              ? 'mousePressed'
              : ev.action === 'up'
                ? 'mouseReleased'
                : 'mouseMoved',
          x: ev.x,
          y: ev.y,
          button: ev.action === 'move' ? 'none' : (ev.button ?? 'left'),
          clickCount: ev.action === 'move' ? 0 : (ev.clickCount ?? 1),
        });
      } else if (ev.type === 'wheel') {
        await session.send('Input.dispatchMouseEvent', {
          type: 'mouseWheel',
          x: ev.x,
          y: ev.y,
          deltaX: ev.deltaX,
          deltaY: ev.deltaY,
        });
      } else if (ev.type === 'text') {
        await session.send('Input.insertText', { text: ev.text });
      } else if (ev.type === 'key') {
        await target.keyboard.press(ev.key);
      }
    };

    try {
      let lastCookieCheck = 0;
      while (!stopReason) {
        while (inputQueue.length > 0 && !stopReason) {
          const ev = inputQueue.shift()!;
          await dispatch(ev).catch(() => undefined);
        }
        const now = Date.now();
        if (now - lastCookieCheck >= COOKIE_POLL_MS) {
          lastCookieCheck = now;
          const cookies = await context.cookies().catch(() => []);
          if (hasRemoteLoginAuthCookie(platform, cookies)) {
            publish({
              type: 'status',
              state: 'capturing',
              message: 'Login terdeteksi, menyimpan sesi...',
            });
            const active = cdp as CDPSession | null;
            if (active) await active.send('Page.stopScreencast').catch(() => undefined);
            // Let the platform finish setting companion cookies (ct0, csrftoken...).
            await new Promise((r) => setTimeout(r, 1500));
            const finalCookies = await context.cookies().catch(() => cookies);
            const cookieString = formatCapturedCookieHeader(platform, finalCookies);
            const current = streamedPage as Page | null;
            const detectedUsername = await extractLoggedInUsername(
              platform,
              current && !current.isClosed() ? current : page
            ).catch(() => undefined);
            return {
              status: 'connected',
              cookieString,
              detectedUsername,
              message: 'Sesi berhasil ditangkap dari browser server.',
            };
          }
        }
        await new Promise<void>((resolve) => {
          const t = setTimeout(() => {
            wakeInput = null;
            resolve();
          }, 250);
          wakeInput = () => {
            clearTimeout(t);
            wakeInput = null;
            resolve();
          };
        });
      }
      throw new RemoteLoginStop(stopReason);
    } finally {
      clearTimeout(sessionTimer);
    }
  } catch (err) {
    if (err instanceof RemoteLoginStop || stopReason) {
      const reason = err instanceof RemoteLoginStop ? err.reason : stopReason!;
      return reason === 'cancelled'
        ? { status: 'cancelled', message: 'Login di browser server dibatalkan.' }
        : {
            status: 'timeout',
            message: slotHeld
              ? 'Waktu login habis (3 menit). Silakan mulai ulang.'
              : 'Browser server sedang sibuk. Coba lagi beberapa saat lagi.',
          };
    }
    const raw = err instanceof Error ? err.message : '';
    console.warn(`[remote-login] Sesi ${sessionId} (${platform}) gagal:`, raw.slice(0, 160));
    return {
      status: 'error',
      message: raw.includes("Executable doesn't exist")
        ? 'Komponen browser belum terpasang di server. Hubungi administrator.'
        : 'Browser server gagal dijalankan. Coba lagi atau gunakan tab lain.',
    };
  } finally {
    await context?.close().catch(() => undefined);
    await browser?.close().catch(() => undefined);
    if (slotHeld) releasePlaywrightSlot();
    await sub.unsubscribe().catch(() => undefined);
    sub.disconnect();
    // Give the last status publish a moment to flush before closing.
    await pub.quit().catch(() => pub.disconnect());
  }
}
