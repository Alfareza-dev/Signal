import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from 'node:crypto';

const ENC_PREFIX = 'enc:v1:';
let fallbackWarned = false;

function resolveEncryptionKey(): Buffer {
  const raw = process.env.ENCRYPTION_KEY?.trim();
  if (raw) {
    if (/^[0-9a-f]{64}$/i.test(raw)) {
      return Buffer.from(raw, 'hex');
    }
    return createHash('sha256').update(raw, 'utf8').digest();
  }

  const jwtSecret = process.env.JWT_SECRET?.trim();
  if (jwtSecret) {
    if (!fallbackWarned) {
      fallbackWarned = true;
      console.warn(
        '[crypto] ENCRYPTION_KEY belum disetel; memakai turunan JWT_SECRET untuk enkripsi kredensial.'
      );
    }
    return createHash('sha256').update(`signal-enc:${jwtSecret}`, 'utf8').digest();
  }

  throw new Error(
    'ENCRYPTION_KEY atau JWT_SECRET wajib disetel untuk enkripsi kredensial.'
  );
}

export function isEncryptedSecret(value: string | null | undefined): boolean {
  return typeof value === 'string' && value.startsWith(ENC_PREFIX);
}

/**
 * Encrypts sensitive secret strings with AES-256-GCM (`enc:v1:<iv>.<tag>.<data>`).
 * Idempotent if already encrypted; returns '' for empty strings.
 */
export function encryptSecret(plainText: string | null | undefined): string {
  const value = typeof plainText === 'string' ? plainText.trim() : '';
  if (!value) return '';
  if (isEncryptedSecret(value)) return value;

  const key = resolveEncryptionKey();
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([
    cipher.update(value, 'utf8'),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  const payload = [iv, tag, encrypted]
    .map((buf) => buf.toString('base64'))
    .join('.');
  return `${ENC_PREFIX}${payload}`;
}

/**
 * Decrypts AES-256-GCM values (`enc:v1:...`), or returns legacy plaintext values unchanged.
 */
export function decryptSecret(storedValue: string | null | undefined): string {
  const value = typeof storedValue === 'string' ? storedValue.trim() : '';
  if (!value) return '';
  if (!isEncryptedSecret(value)) {
    return value;
  }

  const rawPayload = value.slice(ENC_PREFIX.length);
  const parts = rawPayload.split('.');
  if (parts.length !== 3) {
    throw new Error('Format secret terenkripsi tidak valid.');
  }

  const [ivB64, tagB64, dataB64] = parts;
  const iv = Buffer.from(ivB64, 'base64');
  const tag = Buffer.from(tagB64, 'base64');
  const encrypted = Buffer.from(dataB64, 'base64');

  const key = resolveEncryptionKey();
  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString(
    'utf8'
  );
}
