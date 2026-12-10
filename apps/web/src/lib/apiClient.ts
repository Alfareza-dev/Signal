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

export function extractHttpErrorMessage(
  rawText: string,
  status?: number
): string {
  const trimmed = (rawText || '').trim();
  if (!trimmed) return status ? `API Error ${status}` : 'Terjadi kesalahan pada server.';
  try {
    const parsed = JSON.parse(trimmed) as {
      message?: string | string[];
      error?: string;
    };
    if (Array.isArray(parsed.message) && parsed.message.length > 0) {
      return String(parsed.message[0]);
    }
    if (typeof parsed.message === 'string' && parsed.message.trim()) {
      return parsed.message.trim();
    }
    if (typeof parsed.error === 'string' && parsed.error.trim()) {
      return parsed.error.trim();
    }
  } catch {
    // Plain text error body
  }
  return trimmed;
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
    throw new ApiHttpError(res.status, extractHttpErrorMessage(errText, res.status));
  }

  return res.json() as Promise<T>;
}
