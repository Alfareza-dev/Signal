import { Finding } from './types';

/**
 * Formats a CSV cell and neutralizes formula injection (=, +, -, @, tab, CR)
 * so Excel/Google Sheets cannot execute untrusted scraped social content.
 */
export function sanitizeCsvCell(value: unknown): string {
  let str = value == null ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(str) || /^\s+[=+\-@]/.test(str)) {
    str = `'${str}`;
  }
  return /[",\r\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
}

/**
 * Builds an RFC-4180 CSV document with UTF-8 BOM and CRLF line endings.
 */
export function buildCsvDocument(
  headers: readonly string[],
  rows: readonly unknown[][]
): string {
  return (
    '\uFEFF' +
    [headers, ...rows]
      .map((row) => row.map((cell) => sanitizeCsvCell(cell)).join(','))
      .join('\r\n') +
    '\r\n'
  );
}

/**
 * Pure-JS deterministic pseudonym (`akun_xxxxxxxx`) when browser offline export runs without server HMAC.
 */
export function anonymizeAuthorDeterministic(
  author: string,
  salt = 'signal-uxr'
): string {
  const input = `${salt}:${(author || '').trim().toLowerCase()}`;
  if (!author || !author.trim()) return '-';
  let h1 = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h1 ^= input.charCodeAt(i);
    h1 = Math.imul(h1, 0x01000193);
  }
  return `akun_${(h1 >>> 0).toString(16).padStart(8, '0')}`;
}

export const FINDINGS_CSV_HEADERS = [
  'Kode',
  'Status',
  'Kuadran',
  'Sumber Data',
  'Penulis',
  'Skor',
  'Interaksi',
  'Tag',
  'Kata Kunci',
  'Kutipan',
  'Tautan',
  'Tanggal',
] as const;

export function buildFindingsCsv(
  findings: readonly Finding[],
  options?: {
    anonymizeAuthors?: boolean;
    aliasFn?: (author: string) => string;
  }
): string {
  const anonymize = Boolean(options?.anonymizeAuthors);
  const aliasAuthor = options?.aliasFn || anonymizeAuthorDeterministic;

  const rows = findings.map((f) => [
    f.id,
    f.status,
    f.quadrant || '-',
    f.source,
    anonymize ? aliasAuthor(f.author) : f.author,
    f.score ?? 0,
    f.interactions ?? 0,
    Array.isArray(f.labels) ? f.labels.join('; ') : '',
    f.keywordLabel || '',
    f.quote,
    f.referenceUrl || '',
    f.createdAt || '',
  ]);

  return buildCsvDocument(FINDINGS_CSV_HEADERS, rows);
}
