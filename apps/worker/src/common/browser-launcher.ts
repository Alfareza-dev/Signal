import * as fs from 'fs';
import { Browser, chromium, Page } from 'playwright';

const SYSTEM_CHROME_PATHS = [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/usr/bin/chromium-browser',
  '/usr/bin/chromium',
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
];

export interface ParsedProxyConfig {
  server: string;
  username?: string;
  password?: string;
}

export function parseProxyConfig(
  proxyEndpoint?: string
): ParsedProxyConfig | undefined {
  const trimmed = (proxyEndpoint || '').trim();
  if (!trimmed) return undefined;
  try {
    const parsed = new URL(trimmed);
    return {
      server: `${parsed.protocol}//${parsed.host}`,
      username: parsed.username ? decodeURIComponent(parsed.username) : undefined,
      password: parsed.password ? decodeURIComponent(parsed.password) : undefined,
    };
  } catch {
    return { server: trimmed };
  }
}

export interface LaunchedBrowserInfo {
  browser: Browser;
  isNativeChrome: boolean;
}

export async function launchHeadlessBrowserWithMeta(
  proxyEndpoint?: string
): Promise<LaunchedBrowserInfo> {
  const proxy = parseProxyConfig(proxyEndpoint);
  const baseArgs = [
    '--no-sandbox',
    '--disable-setuid-sandbox',
    '--disable-dev-shm-usage',
    '--disable-gpu',
    '--disable-extensions',
    '--disable-blink-features=AutomationControlled',
  ];

  const preferredChannel = process.env.BROWSER_CHANNEL?.trim();
  if (preferredChannel && preferredChannel !== 'chromium') {
    try {
      const browser = await chromium.launch({
        headless: true,
        channel: preferredChannel,
        proxy,
        args: baseArgs,
      });
      return {
        browser,
        isNativeChrome: preferredChannel.toLowerCase().includes('chrome'),
      };
    } catch {
      // Fall through to native Chrome or bundled Chromium discovery
    }
  }

  // Prefer real installed Google Chrome (authentic TLS/JS fingerprint like keyword-tracker)
  if (preferredChannel !== 'chromium') {
    try {
      const browser = await chromium.launch({
        headless: true,
        channel: 'chrome',
        proxy,
        args: baseArgs,
      });
      return { browser, isNativeChrome: true };
    } catch {
      // Fall through to executable discovery or bundled Chromium
    }

    for (const execPath of SYSTEM_CHROME_PATHS) {
      if (fs.existsSync(execPath)) {
        try {
          const browser = await chromium.launch({
            headless: true,
            executablePath: execPath,
            proxy,
            args: baseArgs,
          });
          return {
            browser,
            isNativeChrome: execPath.toLowerCase().includes('chrome'),
          };
        } catch {
          // Try next path or bundled Chromium
        }
      }
    }
  }

  // Prefer Chromium's new headless mode (`channel: 'chromium'`) before legacy headless_shell
  try {
    const browser = await chromium.launch({
      headless: true,
      channel: 'chromium',
      proxy,
      args: baseArgs,
    });
    return { browser, isNativeChrome: false };
  } catch {
    // Fall back to default bundled browser launch
  }

  const browser = await chromium.launch({
    headless: true,
    proxy,
    args: baseArgs,
  });
  return { browser, isNativeChrome: false };
}

export async function launchHeadlessBrowser(
  proxyEndpoint?: string
): Promise<Browser> {
  const { browser } = await launchHeadlessBrowserWithMeta(proxyEndpoint);
  return browser;
}

export async function detectCaptchaGate(page: Page): Promise<boolean> {
  try {
    const url = page.url().toLowerCase();
    if (
      url.includes('captcha') ||
      url.includes('/challenge/captcha') ||
      url.includes('arkose') ||
      url.includes('verifycenter')
    ) {
      return true;
    }

    const frames = page.frames();
    for (const f of frames) {
      const fUrl = f.url().toLowerCase();
      if (
        fUrl.includes('recaptcha') ||
        fUrl.includes('hcaptcha') ||
        fUrl.includes('arkoselabs') ||
        fUrl.includes('funcaptcha') ||
        fUrl.includes('challenges.cloudflare.com') ||
        fUrl.includes('captcha-va.tiktokcdn')
      ) {
        return true;
      }
    }

    const captchaElem = await page
      .locator(
        '[id*="captcha" i], [class*="captcha" i], iframe[title*="captcha" i], [data-testid*="captcha" i]'
      )
      .first()
      .isVisible()
      .catch(() => false);

    return captchaElem;
  } catch {
    return false;
  }
}
