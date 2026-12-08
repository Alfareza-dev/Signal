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

export async function launchHeadlessBrowser(
  proxyEndpoint?: string
): Promise<Browser> {
  const proxy = parseProxyConfig(proxyEndpoint);
  const baseArgs = [
    '--no-sandbox',
    '--disable-setuid-sandbox',
    '--disable-dev-shm-usage',
    '--disable-blink-features=AutomationControlled',
  ];

  const preferredChannel = process.env.BROWSER_CHANNEL?.trim();
  if (preferredChannel && preferredChannel !== 'chromium') {
    try {
      return await chromium.launch({
        headless: true,
        channel: preferredChannel,
        proxy,
        args: baseArgs,
      });
    } catch {
      // Fall through to bundled chromium or system Chrome discovery
    }
  }

  try {
    return await chromium.launch({
      headless: true,
      proxy,
      args: baseArgs,
    });
  } catch (firstErr) {
    for (const execPath of SYSTEM_CHROME_PATHS) {
      if (fs.existsSync(execPath)) {
        return await chromium.launch({
          headless: true,
          executablePath: execPath,
          proxy,
          args: baseArgs,
        });
      }
    }
    throw firstErr;
  }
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
