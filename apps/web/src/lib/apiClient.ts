export type DataMode = 'local' | 'api';

export const DATA_MODE: DataMode =
  process.env.NEXT_PUBLIC_DATA_MODE === 'local' ? 'local' : 'api';

export const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api/v1';

if (typeof window !== 'undefined') {
  try {
    localStorage.setItem('signal_api_base_v1', API_BASE_URL);
  } catch {
    // ignore storage errors
  }
}

export const STORAGE_KEY_JWT = 'signal_uxr_jwt_v1';
export const STORAGE_KEY_REMEMBER = 'signal_uxr_remember_device_v1';
export const STORAGE_KEY_REMEMBERED_EMAIL = 'signal_uxr_remembered_email_v1';

export function getRememberedEmail(): string {
  if (typeof window === 'undefined') return '';
  try {
    return localStorage.getItem(STORAGE_KEY_REMEMBERED_EMAIL) || '';
  } catch {
    return '';
  }
}

export function setRememberedEmail(email: string | null) {
  if (typeof window === 'undefined') return;
  try {
    if (email && email.trim()) {
      localStorage.setItem(STORAGE_KEY_REMEMBERED_EMAIL, email.trim().toLowerCase());
    } else {
      localStorage.removeItem(STORAGE_KEY_REMEMBERED_EMAIL);
    }
  } catch {
    // ignore storage errors
  }
}

export function isRememberDeviceEnabled(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    return localStorage.getItem(STORAGE_KEY_REMEMBER) !== 'false';
  } catch {
    return true;
  }
}

export function getAuthToken(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return (
      sessionStorage.getItem(STORAGE_KEY_JWT) ||
      localStorage.getItem(STORAGE_KEY_JWT)
    );
  } catch {
    return null;
  }
}

export function setAuthToken(
  token: string | null,
  rememberDevice: boolean = isRememberDeviceEnabled()
) {
  if (typeof window === 'undefined') return;
  try {
    if (!token) {
      localStorage.removeItem(STORAGE_KEY_JWT);
      sessionStorage.removeItem(STORAGE_KEY_JWT);
      return;
    }

    localStorage.setItem(STORAGE_KEY_REMEMBER, String(rememberDevice));
    if (rememberDevice) {
      localStorage.setItem(STORAGE_KEY_JWT, token);
      sessionStorage.removeItem(STORAGE_KEY_JWT);
    } else {
      sessionStorage.setItem(STORAGE_KEY_JWT, token);
      localStorage.removeItem(STORAGE_KEY_JWT);
    }
  } catch {
    // ignore storage errors
  }
}

const GATEWAY_HTTP_STATUSES = new Set([
  502, 503, 504, 520, 521, 522, 523, 524, 525, 526,
]);

export function formatGatewayOrHtmlError(
  rawText: string,
  status?: number,
  contentType?: string | null
): string | null {
  const trimmed = (rawText || '').trim();
  const isHtmlContent =
    Boolean(contentType && /text\/html|application\/xhtml/i.test(contentType)) ||
    /^<!doctype\s+html/i.test(trimmed) ||
    /<\s*(html|head|body|title|h1|center)\b/i.test(trimmed);

  const isGatewayStatus = Boolean(status && GATEWAY_HTTP_STATUSES.has(status));
  if (!isHtmlContent && !isGatewayStatus) {
    return null;
  }

  if (
    status === 502 ||
    status === 521 ||
    status === 522 ||
    status === 523 ||
    status === 525 ||
    status === 526 ||
    /502\s+bad\s+gateway|bad gateway/i.test(trimmed)
  ) {
    const codeLabel = status && GATEWAY_HTTP_STATUSES.has(status) ? status : 502;
    return `Server API sedang sibuk atau memulai ulang (${codeLabel} Bad Gateway). Tunggu beberapa detik lalu coba lagi.`;
  }

  if (status === 503 || /503\s+service|service\s+unavailable/i.test(trimmed)) {
    return 'Layanan server sedang padat atau pemeliharaan sementara (503 Service Unavailable). Silakan coba lagi sebentar.';
  }

  if (
    status === 504 ||
    status === 524 ||
    /504\s+gateway\s+timeout|gateway\s+time-?out|error\s+524/i.test(trimmed)
  ) {
    const codeLabel = status && GATEWAY_HTTP_STATUSES.has(status) ? status : 504;
    return `Waktu tunggu server habis (${codeLabel} Gateway Timeout). Proses sedang berat — tunggu beberapa saat lalu coba lagi.`;
  }

  if (status === 429 || /429\s+too\s+many\s+requests/i.test(trimmed)) {
    return 'Permintaan terlalu cepat (429 Too Many Requests). Tunggu beberapa detik lalu coba lagi.';
  }

  if (isHtmlContent) {
    return status
      ? `Server mengembalikan respons tidak terduga (HTTP ${status}). Silakan coba lagi beberapa saat.`
      : 'Koneksi ke server bermasalah sementara. Silakan coba lagi.';
  }

  return status
    ? `Layanan server sedang mengalami gangguan sementara (HTTP ${status}). Silakan coba lagi.`
    : null;
}

export function extractHttpErrorMessage(
  rawText: string,
  status?: number,
  contentType?: string | null
): string {
  const trimmed = (rawText || '').trim();
  if (!trimmed) {
    return (
      formatGatewayOrHtmlError('', status, contentType) ||
      (status ? `API Error ${status}` : 'Terjadi kesalahan pada server.')
    );
  }
  try {
    const parsed = JSON.parse(trimmed) as {
      message?: string | string[];
      error?: string;
    };
    const jsonMsg =
      Array.isArray(parsed.message) && parsed.message.length > 0
        ? String(parsed.message[0]).trim()
        : typeof parsed.message === 'string' && parsed.message.trim()
        ? parsed.message.trim()
        : typeof parsed.error === 'string' && parsed.error.trim()
        ? parsed.error.trim()
        : '';
    if (jsonMsg) {
      return formatGatewayOrHtmlError(jsonMsg, status, contentType) || jsonMsg;
    }
  } catch {
    // Plain text or HTML error body
  }

  const gatewayMsg = formatGatewayOrHtmlError(trimmed, status, contentType);
  if (gatewayMsg) {
    return gatewayMsg;
  }

  const plainText = trimmed
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!plainText) {
    return status ? `API Error ${status}` : 'Terjadi kesalahan pada server.';
  }
  return plainText.length > 260 ? `${plainText.slice(0, 257)}...` : plainText;
}

export class ApiHttpError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'ApiHttpError';
    this.status = status;
  }
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const token = getAuthToken();
  const headers = new Headers(options.headers || {});
  if (!headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const res = await fetch(`${API_BASE_URL}${path}`, {
    ...options,
    headers,
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new ApiHttpError(
      res.status,
      extractHttpErrorMessage(errText, res.status, res.headers.get('content-type'))
    );
  }

  return res.json() as Promise<T>;
}
