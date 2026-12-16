import { Browser, BrowserContext, Cookie, Page } from 'playwright';
import { SocialPlatformKey } from '@signal/shared';
import {
  detectCaptchaGate,
  launchHeadlessBrowser,
} from '../common/browser-launcher';
import { prisma } from '../prisma';

export interface SocialLoginCaptureInput {
  userId?: string;
  platform: SocialPlatformKey;
  username: string;
  password: string;
  verificationCode?: string;
}

export interface SocialLoginCaptureResult {
  status: 'connected' | 'requires_verification' | 'error';
  cookieString?: string;
  detectedUsername?: string;
  message: string;
}

export const DESKTOP_USER_AGENTS = [
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
];

const PLATFORM_LABELS: Record<SocialPlatformKey, string> = {
  twitter: 'X / Twitter',
  instagram: 'Instagram',
  tiktok: 'TikTok',
  threads: 'Threads',
  facebook: 'Facebook',
};

function hasPrimaryAuthCookie(
  platform: SocialPlatformKey,
  cookies: Cookie[]
): boolean {
  const byName = new Map(cookies.map((c) => [c.name, c.value]));
  if (platform === 'twitter') {
    return Boolean(byName.get('auth_token'));
  }
  if (platform === 'tiktok') {
    return Boolean(byName.get('sessionid') || byName.get('sid_tt'));
  }
  if (platform === 'facebook') {
    return Boolean(byName.get('c_user') && byName.get('xs'));
  }
  return Boolean(byName.get('sessionid'));
}

export function formatCapturedCookieHeader(
  platform: SocialPlatformKey,
  cookies: Cookie[]
): string {
  const relevantDomains: Record<SocialPlatformKey, string[]> = {
    twitter: ['x.com', 'twitter.com'],
    instagram: ['instagram.com'],
    tiktok: ['tiktok.com'],
    threads: ['threads.net', 'threads.com', 'instagram.com'],
    facebook: ['facebook.com', 'fb.com'],
  };

  const domains = relevantDomains[platform];
  const filtered = cookies.filter(
    (c) =>
      c.value &&
      domains.some((d) => c.domain.replace(/^\./, '').endsWith(d))
  );

  const unique = new Map<string, string>();
  for (const ck of filtered) {
    unique.set(ck.name, ck.value);
  }

  return Array.from(unique.entries())
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');
}

function normalizeHandle(raw: string | null | undefined): string | undefined {
  if (!raw) return undefined;
  const cleaned = raw
    .trim()
    .replace(/^@+/, '')
    .replace(/[^a-zA-Z0-9._-]/g, '');
  if (cleaned.length < 2 || cleaned.length > 40) return undefined;
  const lower = cleaned.toLowerCase();
  if (
    [
      'home',
      'explore',
      'reels',
      'direct',
      'accounts',
      'login',
      'setting',
      'settings',
      'foryou',
      'following',
      'search',
      'notifications',
      'messages',
    ].includes(lower)
  ) {
    return undefined;
  }
  return `@${cleaned}`;
}

export async function extractLoggedInUsername(
  platform: SocialPlatformKey,
  page: Page
): Promise<string | undefined> {
  try {
    await page.waitForLoadState('domcontentloaded', { timeout: 3500 }).catch(() => undefined);
    await page.waitForTimeout(1200);

    if (platform === 'twitter') {
      const href = await page
        .locator('a[data-testid="AppTabBar_Profile_Link"]')
        .first()
        .getAttribute('href', { timeout: 2500 })
        .catch(() => null);
      if (href) {
        const segment = href.split('/').filter(Boolean)[0];
        const parsed = normalizeHandle(segment);
        if (parsed) return parsed;
      }

      const switcherText = await page
        .locator('[data-testid="SideNav_AccountSwitcher_Button"]')
        .first()
        .innerText({ timeout: 1500 })
        .catch(() => '');
      const atMatch = switcherText.match(/@([a-zA-Z0-9_]{2,30})/);
      if (atMatch?.[1]) return normalizeHandle(atMatch[1]);

      const html = await page.content().catch(() => '');
      const jsonMatch = html.match(/"screen_name"\s*:\s*"([a-zA-Z0-9_]{2,30})"/);
      if (jsonMatch?.[1]) return normalizeHandle(jsonMatch[1]);
    }

    if (platform === 'instagram') {
      const html = await page.content().catch(() => '');
      const jsonMatch = html.match(/"username"\s*:\s*"([a-zA-Z0-9_.]{2,35})"/);
      if (jsonMatch?.[1]) return normalizeHandle(jsonMatch[1]);

      const profileHref = await page
        .evaluate(() => {
          const links = Array.from(document.querySelectorAll('a[href^="/"]'));
          for (const a of links) {
            const href = a.getAttribute('href') || '';
            if (/^\/[a-zA-Z0-9_.]{2,35}\/?$/.test(href)) {
              const seg = href.replace(/\//g, '');
              if (
                !['explore', 'reels', 'direct', 'accounts', 'p'].includes(
                  seg.toLowerCase()
                )
              ) {
                return seg;
              }
            }
          }
          return null;
        })
        .catch(() => null);
      if (profileHref) return normalizeHandle(profileHref);
    }

    if (platform === 'threads') {
      const profileHref = await page
        .locator('a[href^="/@"]')
        .first()
        .getAttribute('href', { timeout: 2000 })
        .catch(() => null);
      if (profileHref) {
        const seg = profileHref.split('/').filter(Boolean)[0];
        const parsed = normalizeHandle(seg);
        if (parsed) return parsed;
      }

      const html = await page.content().catch(() => '');
      const jsonMatch = html.match(/"username"\s*:\s*"([a-zA-Z0-9_.]{2,35})"/);
      if (jsonMatch?.[1]) return normalizeHandle(jsonMatch[1]);
    }

    if (platform === 'tiktok') {
      const navProfileHref = await page
        .locator('a[data-e2e="nav-profile"], a[href^="/@"]')
        .first()
        .getAttribute('href', { timeout: 2500 })
        .catch(() => null);
      if (navProfileHref) {
        const seg = navProfileHref.split('/').filter(Boolean)[0];
        const parsed = normalizeHandle(seg);
        if (parsed) return parsed;
      }

      const html = await page.content().catch(() => '');
      const jsonMatch = html.match(
        /"(?:uniqueId|unique_id)"\s*:\s*"([a-zA-Z0-9_.]{2,35})"/
      );
      if (jsonMatch?.[1]) return normalizeHandle(jsonMatch[1]);
    }

    if (platform === 'facebook') {
      const profileHref = await page
        .locator('a[href*="/profile.php"], a[aria-label*="Profil"], a[aria-label*="Profile"]')
        .first()
        .getAttribute('href', { timeout: 2000 })
        .catch(() => null);
      if (profileHref && !profileHref.includes('profile.php')) {
        const seg = profileHref.replace(/^https?:\/\/[^/]+/, '').split('/').filter(Boolean)[0];
        const parsed = normalizeHandle(seg);
        if (parsed) return parsed;
      }

      const html = await page.content().catch(() => '');
      const vanityMatch = html.match(/"vanity"\s*:\s*"([a-zA-Z0-9_.]{2,60})"/);
      if (vanityMatch?.[1]) return normalizeHandle(vanityMatch[1]);
      const nameMatch = html.match(/"NAME"\s*:\s*"([^"]{2,60})"/);
      if (nameMatch?.[1]) return nameMatch[1].trim();
    }
  } catch {
    // Non-fatal: fallback to user-provided label/handle
  }
  return undefined;
}

type AuthOutcomeKind =
  | 'authenticated'
  | 'captcha'
  | 'otp'
  | 'invalid_credentials'
  | 'account_not_found'
  | 'rate_limited'
  | 'checkpoint'
  | 'timeout';

interface AuthOutcomeResult {
  outcome: AuthOutcomeKind;
  detail?: string;
}

const WRONG_PASSWORD_PATTERN =
  /(sorry, your password was incorrect|the password that you entered is incorrect|password you entered is incorrect|kata sandi anda salah|kata sandi yang anda masukkan salah|password salah|periksa kembali kata sandi|check your password|wrong password|incorrect password|incorrect account or password|akun atau kata sandi salah|kata sandi.*salah)/i;

const ACCOUNT_NOT_FOUND_PATTERN =
  /(couldn't find an account|doesn't belong to an account|bukan milik akun|tidak dapat menemukan akun|akun tidak ditemukan|user not found|unable to locate your account)/i;

const RATE_LIMIT_PATTERN =
  /(please wait a few minutes|wait a few minutes before you try again|tunggu beberapa menit|terlalu banyak percobaan|maximum number of attempts|try again later|coba lagi nanti)/i;

const CHECKPOINT_TEXT_PATTERN =
  /(there was a problem logging you into|terjadi masalah saat login|suspicious login|unusual login|login tidak biasa|confirm it's you|konfirmasi identitas|approve.*login|setujui login|help us confirm)/i;

async function extractLoginAlertText(page: Page): Promise<string> {
  const selectors = [
    '[role="alert"]',
    '#slfErrorAlert',
    'p[id*="error" i]',
    '[data-testid="error-message"]',
    '[data-testid="toast"]',
  ];
  for (const selector of selectors) {
    try {
      const loc = page.locator(selector).first();
      if (await loc.isVisible().catch(() => false)) {
        const txt = (await loc.innerText({ timeout: 800 }).catch(() => ''))
          .replace(/\s+/g, ' ')
          .trim();
        if (txt && txt.length >= 4) {
          return txt.slice(0, 180);
        }
      }
    } catch {
      // ignore selector probe errors
    }
  }
  return '';
}

export function classifyPageTextError(
  combinedText: string,
  extraPattern?: RegExp
): AuthOutcomeKind | null {
  if (!combinedText) return null;
  if (RATE_LIMIT_PATTERN.test(combinedText)) return 'rate_limited';
  if (ACCOUNT_NOT_FOUND_PATTERN.test(combinedText)) return 'account_not_found';
  if (
    WRONG_PASSWORD_PATTERN.test(combinedText) ||
    (extraPattern && extraPattern.test(combinedText))
  ) {
    return 'invalid_credentials';
  }
  if (CHECKPOINT_TEXT_PATTERN.test(combinedText)) return 'checkpoint';
  return null;
}

async function waitForAuthOutcome(
  platform: SocialPlatformKey,
  context: BrowserContext,
  page: Page,
  otpSelector: string,
  errorPattern: RegExp,
  timeoutMs = 16000
): Promise<AuthOutcomeResult> {
  const started = Date.now();
  let lastAlert = '';
  while (Date.now() - started < timeoutMs) {
    const cookies = await context.cookies();
    if (hasPrimaryAuthCookie(platform, cookies)) {
      return { outcome: 'authenticated' };
    }

    if (await detectCaptchaGate(page)) {
      return { outcome: 'captcha' };
    }

    const otpVisible = await page
      .locator(otpSelector)
      .first()
      .isVisible()
      .catch(() => false);
    if (otpVisible) {
      return { outcome: 'otp' };
    }

    const url = page.url();
    if (/challenge|checkpoint|two_factor|accounts\/suspended/i.test(url)) {
      const alertText = await extractLoginAlertText(page);
      return { outcome: 'checkpoint', detail: alertText || undefined };
    }

    const alertText = await extractLoginAlertText(page);
    if (alertText) lastAlert = alertText;

    const bodyText = await page
      .locator('body')
      .innerText({ timeout: 1500 })
      .catch(() => '');
    const classified = classifyPageTextError(
      `${alertText}\n${bodyText}`,
      errorPattern
    );
    if (classified) {
      return { outcome: classified, detail: alertText || undefined };
    }

    await page.waitForTimeout(700);
  }

  const finalCookies = await context.cookies();
  if (hasPrimaryAuthCookie(platform, finalCookies)) {
    return { outcome: 'authenticated' };
  }
  const finalAlert = lastAlert || (await extractLoginAlertText(page));
  return { outcome: 'timeout', detail: finalAlert || undefined };
}

export function mapAuthFailureResult(
  platform: SocialPlatformKey,
  authRes: AuthOutcomeResult,
  cookieKeyName: string
): SocialLoginCaptureResult {
  const label = PLATFORM_LABELS[platform];
  const detailSuffix = authRes.detail ? ` (${authRes.detail})` : '';

  if (authRes.outcome === 'captcha') {
    return {
      status: 'error',
      message: `${label} meminta verifikasi keamanan tambahan. Gunakan tab "Koneksi Manual (Lanjutan)" agar lebih aman.`,
    };
  }

  if (authRes.outcome === 'invalid_credentials') {
    return {
      status: 'error',
      message: `Password ${label} salah. Periksa kembali kata sandi Anda (pastikan tidak ada spasi atau salah ketik).`,
    };
  }

  if (authRes.outcome === 'account_not_found') {
    return {
      status: 'error',
      message: `Username, email, atau akun ${label} tidak ditemukan.`,
    };
  }

  if (authRes.outcome === 'rate_limited') {
    return {
      status: 'error',
      message: `${label} membatasi percobaan login sementara${detailSuffix}. Tunggu beberapa menit atau gunakan tab "Koneksi Manual (Lanjutan)".`,
    };
  }

  if (authRes.outcome === 'checkpoint') {
    return {
      status: 'error',
      message: `${label} memerlukan konfirmasi login perangkat baru${detailSuffix}. Setujui di aplikasi ${label} atau gunakan tab "Koneksi Manual (Lanjutan)".`,
    };
  }

  if (authRes.detail) {
    return {
      status: 'error',
      message: `Login ${label} ditolak: ${authRes.detail}. Periksa akun Anda atau gunakan tab "Koneksi Manual (Lanjutan)".`,
    };
  }

  return {
    status: 'error',
    message: `Login ${label} belum berhasil hingga batas waktu habis. Silakan coba ulang atau gunakan tab "Koneksi Manual (Lanjutan)".`,
  };
}

async function runTwitterLogin(
  context: BrowserContext,
  page: Page,
  input: SocialLoginCaptureInput
): Promise<SocialLoginCaptureResult> {
  await page.goto('https://x.com/i/flow/login', {
    waitUntil: 'domcontentloaded',
    timeout: 25000,
  });

  const usernameInput = page
    .locator('input[autocomplete="username"], input[name="text"]')
    .first();
  await usernameInput.waitFor({ state: 'visible', timeout: 15000 });
  await usernameInput.fill(input.username.trim());
  await usernameInput.press('Enter');

  await page.waitForTimeout(1800);

  if (await detectCaptchaGate(page)) {
    return {
      status: 'error',
      message:
        'X / Twitter meminta verifikasi keamanan anti-bot. Silakan gunakan tab "Koneksi Manual (Lanjutan)".',
    };
  }

  // X sometimes asks for handle/phone confirmation before password
  const challengeBeforePass = page
    .locator('input[data-testid="ocfEnterTextTextInput"]')
    .first();
  if (await challengeBeforePass.isVisible().catch(() => false)) {
    if (!input.verificationCode?.trim()) {
      return {
        status: 'requires_verification',
        message:
          'X / Twitter meminta verifikasi identitas tambahan (username @handle, nomor HP, atau kode OTP). Masukkan pada kolom verifikasi lalu klik lanjutkan.',
      };
    }
    await challengeBeforePass.fill(input.verificationCode.trim());
    await challengeBeforePass.press('Enter');
    await page.waitForTimeout(1600);
  }

  const passwordInput = page.locator('input[name="password"]').first();
  const passVisible = await passwordInput
    .waitFor({ state: 'visible', timeout: 10000 })
    .then(() => true)
    .catch(() => false);

  if (!passVisible) {
    return {
      status: 'error',
      message:
        'Akun X / Twitter tidak ditemukan atau membutuhkan konfirmasi tambahan. Pastikan username (@handle) benar atau gunakan tab "Koneksi Manual (Lanjutan)".',
    };
  }

  await passwordInput.fill(input.password);
  await passwordInput.press('Enter');

  const authRes = await waitForAuthOutcome(
    'twitter',
    context,
    page,
    'input[data-testid="ocfEnterTextTextInput"], input[autocomplete="one-time-code"]',
    /(wrong password|kata sandi salah|incorrect password|try again|coba lagi)/i
  );

  if (authRes.outcome === 'otp') {
    if (input.verificationCode?.trim()) {
      const otpInput = page
        .locator(
          'input[data-testid="ocfEnterTextTextInput"], input[autocomplete="one-time-code"]'
        )
        .first();
      await otpInput.fill(input.verificationCode.trim());
      await otpInput.press('Enter');
      const afterOtp = await waitForAuthOutcome(
        'twitter',
        context,
        page,
        'input[name="__none__"]',
        /(incorrect|wrong|salah|invalid)/i,
        12000
      );
      if (afterOtp.outcome === 'authenticated') {
        const cookieString = formatCapturedCookieHeader(
          'twitter',
          await context.cookies()
        );
        const detectedUsername = await extractLoggedInUsername('twitter', page);
        return {
          status: 'connected',
          cookieString,
          detectedUsername,
          message: 'Sesi X / Twitter berhasil dihubungkan.',
        };
      }
      return {
        status: 'error',
        message: 'Kode verifikasi / OTP X ditolak atau kedaluwarsa.',
      };
    }

    return {
      status: 'requires_verification',
      message:
        'X / Twitter mengirimkan kode verifikasi 2FA / OTP. Masukkan kode tersebut di bawah untuk menyelesaikan koneksi.',
    };
  }

  if (authRes.outcome === 'authenticated') {
    const cookieString = formatCapturedCookieHeader(
      'twitter',
      await context.cookies()
    );
    const detectedUsername = await extractLoggedInUsername('twitter', page);
    return {
      status: 'connected',
      cookieString,
      detectedUsername,
      message: 'Sesi X / Twitter berhasil dihubungkan.',
    };
  }

  return mapAuthFailureResult('twitter', authRes, 'auth_token');
}

async function runInstagramOrThreadsLogin(
  platform: 'instagram' | 'threads',
  context: BrowserContext,
  page: Page,
  input: SocialLoginCaptureInput
): Promise<SocialLoginCaptureResult> {
  const loginUrl =
    platform === 'instagram'
      ? 'https://www.instagram.com/accounts/login/'
      : 'https://www.threads.net/login';
  const label = PLATFORM_LABELS[platform];

  await page.goto(loginUrl, {
    waitUntil: 'domcontentloaded',
    timeout: 25000,
  });

  // Dismiss optional cookie consent dialog if shown
  const allowCookiesBtn = page
    .locator(
      'button:has-text("Allow all cookies"), button:has-text("Only allow essential cookies"), button:has-text("Izinkan semua cookie"), button:has-text("Tolak cookie opsional")'
    )
    .first();
  if (await allowCookiesBtn.isVisible().catch(() => false)) {
    await allowCookiesBtn.click().catch(() => undefined);
    await page.waitForTimeout(600);
  }

  const userSelector =
    platform === 'instagram'
      ? 'input[name="username"], input[name="email"], input[autocomplete="username"], input[aria-label*="username" i], input[aria-label*="email" i], input[aria-label*="telepon" i], input[type="text"]'
      : 'input[autocomplete="username"], input[name="username"], input[type="text"]';
  const passSelector =
    platform === 'instagram'
      ? 'input[name="password"], input[name="pass"], input[autocomplete="current-password"], input[type="password"]'
      : 'input[autocomplete="current-password"], input[name="password"], input[type="password"]';

  const userField = page.locator(userSelector).first();
  await userField.waitFor({ state: 'visible', timeout: 15000 });
  await userField.fill(input.username.trim());

  const passField = page.locator(passSelector).first();
  await passField.waitFor({ state: 'visible', timeout: 8000 });
  await passField.fill(input.password);

  const loginSubmitBtn = page
    .locator(
      'button[type="submit"], [role="button"][aria-label="Masuk"], [role="button"][aria-label="Log in"], form button:has-text("Log in"), form button:has-text("Masuk"), [role="button"]:text-is("Login"), [role="button"]:text-is("Log in"), [role="button"]:text-is("Masuk")'
    )
    .first();
  if (
    (await loginSubmitBtn.isVisible().catch(() => false)) &&
    (await loginSubmitBtn.isEnabled().catch(() => false))
  ) {
    await loginSubmitBtn.click().catch(() => passField.press('Enter'));
  } else {
    await passField.press('Enter');
  }

  const authRes = await waitForAuthOutcome(
    platform,
    context,
    page,
    'input[name="verificationCode"], input[autocomplete="one-time-code"], input[name="approvals_code"]',
    /(sorry, your password was incorrect|the password that you entered is incorrect|kata sandi anda salah|password salah|incorrect|check your password|periksa kata sandi|couldn't find an account|tidak dapat menemukan akun|tidak cocok)/i
  );

  if (authRes.outcome === 'otp') {
    if (input.verificationCode?.trim()) {
      const otpField = page
        .locator(
          'input[name="verificationCode"], input[autocomplete="one-time-code"], input[name="approvals_code"]'
        )
        .first();
      await otpField.fill(input.verificationCode.trim());
      await otpField.press('Enter');
      const afterOtp = await waitForAuthOutcome(
        platform,
        context,
        page,
        'input[name="__none__"]',
        /(check the security code|kode keamanan salah|incorrect)/i,
        12000
      );
      if (afterOtp.outcome === 'authenticated') {
        const cookieString = formatCapturedCookieHeader(
          platform,
          await context.cookies()
        );
        const detectedUsername = await extractLoggedInUsername(platform, page);
        return {
          status: 'connected',
          cookieString,
          detectedUsername,
          message: `Sesi ${label} berhasil dihubungkan.`,
        };
      }
      return {
        status: 'error',
        message: `Kode verifikasi 2FA ${label} tidak valid atau kedaluwarsa.`,
      };
    }

    return {
      status: 'requires_verification',
      message: `${label} meminta kode autentikasi dua faktor (2FA / OTP). Masukkan kode 6 digit Anda untuk melanjutkan.`,
    };
  }

  if (authRes.outcome === 'authenticated') {
    const cookieString = formatCapturedCookieHeader(
      platform,
      await context.cookies()
    );
    const detectedUsername = await extractLoggedInUsername(platform, page);
    return {
      status: 'connected',
      cookieString,
      detectedUsername,
      message: `Sesi ${label} berhasil dihubungkan.`,
    };
  }

  return mapAuthFailureResult(platform, authRes, 'sessionid');
}

async function runFacebookLogin(
  context: BrowserContext,
  page: Page,
  input: SocialLoginCaptureInput
): Promise<SocialLoginCaptureResult> {
  await page.goto('https://www.facebook.com/login', {
    waitUntil: 'domcontentloaded',
    timeout: 25000,
  });

  const allowCookiesBtn = page
    .locator(
      'button[data-cookiebanner="accept_button"], button:has-text("Allow all cookies"), button:has-text("Izinkan semua cookie")'
    )
    .first();
  if (await allowCookiesBtn.isVisible().catch(() => false)) {
    await allowCookiesBtn.click().catch(() => undefined);
    await page.waitForTimeout(500);
  }

  const userField = page
    .locator('input#email, input[name="email"], input[type="text"]')
    .first();
  await userField.waitFor({ state: 'visible', timeout: 15000 });
  await userField.fill(input.username.trim());

  const passField = page
    .locator('input#pass, input[name="pass"], input[type="password"]')
    .first();
  await passField.waitFor({ state: 'visible', timeout: 8000 });
  await passField.fill(input.password);

  const loginBtn = page
    .locator('button#loginbutton, button[name="login"], button[type="submit"]')
    .first();
  if (
    (await loginBtn.isVisible().catch(() => false)) &&
    (await loginBtn.isEnabled().catch(() => false))
  ) {
    await loginBtn.click().catch(() => passField.press('Enter'));
  } else {
    await passField.press('Enter');
  }

  const authRes = await waitForAuthOutcome(
    'facebook',
    context,
    page,
    'input#approvals_code, input[name="approvals_code"], input[autocomplete="one-time-code"]',
    /(wrong credentials|invalid username or password|kata sandi.*salah|incorrect password|the password that you've entered is incorrect)/i
  );

  if (authRes.outcome === 'otp') {
    if (input.verificationCode?.trim()) {
      const otpField = page
        .locator('input#approvals_code, input[name="approvals_code"], input[autocomplete="one-time-code"]')
        .first();
      await otpField.fill(input.verificationCode.trim());
      await otpField.press('Enter');
      const afterOtp = await waitForAuthOutcome(
        'facebook',
        context,
        page,
        'input[name="__none__"]',
        /(incorrect|salah|invalid)/i,
        12000
      );
      if (afterOtp.outcome === 'authenticated') {
        const cookieString = formatCapturedCookieHeader(
          'facebook',
          await context.cookies()
        );
        const detectedUsername = await extractLoggedInUsername('facebook', page);
        return {
          status: 'connected',
          cookieString,
          detectedUsername,
          message: 'Sesi Facebook berhasil dihubungkan.',
        };
      }
      return {
        status: 'error',
        message: 'Kode verifikasi 2FA Facebook tidak valid atau kedaluwarsa.',
      };
    }
    return {
      status: 'requires_verification',
      message:
        'Facebook meminta kode autentikasi dua faktor (2FA / OTP). Masukkan kode 6 digit Anda untuk melanjutkan.',
    };
  }

  if (authRes.outcome === 'authenticated') {
    const cookieString = formatCapturedCookieHeader(
      'facebook',
      await context.cookies()
    );
    const detectedUsername = await extractLoggedInUsername('facebook', page);
    return {
      status: 'connected',
      cookieString,
      detectedUsername,
      message: 'Sesi Facebook berhasil dihubungkan.',
    };
  }

  return mapAuthFailureResult('facebook', authRes, 'c_user dan xs');
}

async function runTikTokLogin(
  context: BrowserContext,
  page: Page,
  input: SocialLoginCaptureInput
): Promise<SocialLoginCaptureResult> {
  await page.goto('https://www.tiktok.com/login/phone-or-email/email', {
    waitUntil: 'domcontentloaded',
    timeout: 25000,
  });

  await page.waitForTimeout(1200);
  const initialBody = await page
    .locator('body')
    .innerText({ timeout: 1500 })
    .catch(() => '');
  if (/couldn['’]t load|page isn['’]t available|reload to try again/i.test(initialBody)) {
    return {
      status: 'error',
      message:
        'Halaman login TikTok gagal dimuat ("This page couldn\'t load") dari jaringan ini. Pastikan tiktok.com dapat diakses di browser (cek DNS/jaringan/proxy), lalu coba lagi atau gunakan tab "Koneksi Manual (Lanjutan)".',
    };
  }

  const userField = page
    .locator(
      'input[name="username"], input[placeholder*="Email" i], input[placeholder*="Username" i]'
    )
    .first();
  await userField.waitFor({ state: 'visible', timeout: 15000 });
  await userField.fill(input.username.trim());

  const passField = page.locator('input[type="password"]').first();
  await passField.fill(input.password);

  const submitBtn = page.locator('button[type="submit"]').first();
  if (await submitBtn.isVisible().catch(() => false)) {
    await submitBtn.click();
  } else {
    await passField.press('Enter');
  }

  const authRes = await waitForAuthOutcome(
    'tiktok',
    context,
    page,
    'input[placeholder*="code" i], input[placeholder*="kode" i], input[autocomplete="one-time-code"]',
    /(incorrect account or password|akun atau kata sandi salah|wrong password|maximum number of attempts)/i
  );

  if (authRes.outcome === 'otp') {
    if (input.verificationCode?.trim()) {
      const otpField = page
        .locator(
          'input[placeholder*="code" i], input[placeholder*="kode" i], input[autocomplete="one-time-code"]'
        )
        .first();
      await otpField.fill(input.verificationCode.trim());
      await otpField.press('Enter');
      const afterOtp = await waitForAuthOutcome(
        'tiktok',
        context,
        page,
        'input[name="__none__"]',
        /(incorrect|invalid|expired|salah)/i,
        12000
      );
      if (afterOtp.outcome === 'authenticated') {
        const cookieString = formatCapturedCookieHeader(
          'tiktok',
          await context.cookies()
        );
        const detectedUsername = await extractLoggedInUsername('tiktok', page);
        return {
          status: 'connected',
          cookieString,
          detectedUsername,
          message: 'Sesi TikTok berhasil dihubungkan.',
        };
      }
      return {
        status: 'error',
        message: 'Kode OTP TikTok tidak valid atau sudah kedaluwarsa.',
      };
    }

    return {
      status: 'requires_verification',
      message:
        'TikTok meminta kode verifikasi OTP. Masukkan kode yang dikirim ke email/HP Anda.',
    };
  }

  if (authRes.outcome === 'authenticated') {
    const cookieString = formatCapturedCookieHeader(
      'tiktok',
      await context.cookies()
    );
    const detectedUsername = await extractLoggedInUsername('tiktok', page);
    return {
      status: 'connected',
      cookieString,
      detectedUsername,
      message: 'Sesi TikTok berhasil dihubungkan.',
    };
  }

  return mapAuthFailureResult('tiktok', authRes, 'sessionid');
}

export async function captureSocialSessionCookie(
  input: SocialLoginCaptureInput
): Promise<SocialLoginCaptureResult> {
  const settings = input.userId
    ? await prisma.workspaceSetting
        .findUnique({ where: { userId: input.userId } })
        .catch(() => null)
    : null;

  const userAgent = settings?.rotateUserAgent
    ? DESKTOP_USER_AGENTS[
        Math.floor(Math.random() * DESKTOP_USER_AGENTS.length)
      ]
    : DESKTOP_USER_AGENTS[0];

  let browser: Browser | null = null;
  let context: BrowserContext | null = null;
  let page: Page | null = null;
  const label = PLATFORM_LABELS[input.platform];

  try {
    console.log(
      `[social-auth] Memulai sesi login headless untuk ${label} (user: ${input.username.slice(0, 3)}***)`
    );

    browser = await launchHeadlessBrowser(settings?.proxyEndpoint);
    context = await browser.newContext({
      userAgent,
      locale: 'id-ID',
      viewport: { width: 1280, height: 800 },
    });
    page = await context.newPage();

    if (input.platform === 'twitter') {
      return await runTwitterLogin(context, page, input);
    }
    if (input.platform === 'instagram' || input.platform === 'threads') {
      return await runInstagramOrThreadsLogin(
        input.platform,
        context,
        page,
        input
      );
    }
    if (input.platform === 'tiktok') {
      return await runTikTokLogin(context, page, input);
    }
    if (input.platform === 'facebook') {
      return await runFacebookLogin(context, page, input);
    }

    return {
      status: 'error',
      message: 'Platform media sosial tidak dikenali.',
    };
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : '';
    const currentUrl = page?.url() || '';
    const alertText = page ? await extractLoginAlertText(page) : '';
    const pageSnippet = page
      ? await page
          .locator('body')
          .innerText({ timeout: 1200 })
          .catch(() => '')
      : '';
    const cookieKey =
      input.platform === 'twitter'
        ? 'auth_token'
        : input.platform === 'facebook'
          ? 'c_user dan xs'
          : 'sessionid';

    console.warn(
      `[social-auth] Gagal pada proses login ${label} (url: ${currentUrl || '-'}):`,
      rawMsg.slice(0, 160)
    );

    if (rawMsg.includes("Executable doesn't exist")) {
      return {
        status: 'error',
        message:
          'Komponen browser otomatis belum terpasang di sistem. Hubungi administrator atau gunakan tab "Koneksi Manual (Lanjutan)".',
      };
    }

    const classified = classifyPageTextError(`${alertText}\n${pageSnippet}`);
    if (classified) {
      return mapAuthFailureResult(
        input.platform,
        { outcome: classified, detail: alertText || undefined },
        cookieKey
      );
    }

    if (page && (await detectCaptchaGate(page))) {
      return mapAuthFailureResult(
        input.platform,
        { outcome: 'captcha', detail: alertText || undefined },
        cookieKey
      );
    }

    if (/challenge|checkpoint|two_factor|accounts\/suspended/i.test(currentUrl)) {
      return mapAuthFailureResult(
        input.platform,
        { outcome: 'checkpoint', detail: alertText || undefined },
        cookieKey
      );
    }

    if (/net::ERR_|ENOTFOUND|ECONNREFUSED|ECONNRESET|ERR_PROXY/i.test(rawMsg)) {
      return {
        status: 'error',
        message: `Koneksi ke ${label} gagal. Periksa koneksi internet atau pengaturan Proxy di Pengaturan > Sumber Data.`,
      };
    }

    if (/couldn['’]t load|reload to try again/i.test(pageSnippet)) {
      return {
        status: 'error',
        message:
          'Halaman TikTok gagal dimuat ("This page couldn\'t load"). Periksa akses jaringan/DNS ke tiktok.com atau gunakan tab "Koneksi Manual (Lanjutan)".',
      };
    }

    if (/Timeout|waiting for locator/i.test(rawMsg)) {
      return {
        status: 'error',
        message: `Halaman ${label} terbuka, tetapi form login tidak muncul dalam batas waktu${alertText ? ` (${alertText})` : ''}. Gunakan tab "Koneksi Manual (Lanjutan)".`,
      };
    }

    return {
      status: 'error',
      message: `Login ${label} gagal diproses (${alertText || rawMsg.split('\n')[0].slice(0, 80) || 'kesalahan tidak diketahui'}). Gunakan tab "Koneksi Manual (Lanjutan)".`,
    };
  } finally {
    await context?.close().catch(() => undefined);
    await browser?.close().catch(() => undefined);
  }
}
