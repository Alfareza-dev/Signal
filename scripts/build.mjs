import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(rootDir);

const binExt = process.platform === 'win32' ? '.cmd' : '';

function resolveBin(name, subPkgDir) {
  const candidates = [
    path.join(rootDir, 'node_modules', '.bin', `${name}${binExt}`),
    subPkgDir
      ? path.join(rootDir, subPkgDir, 'node_modules', '.bin', `${name}${binExt}`)
      : null,
  ].filter(Boolean);

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return name;
}

// Fallback DATABASE_URL agar prisma generate tetap lulus walau server belum memiliki file .env
if (!process.env.DATABASE_URL) {
  process.env.DATABASE_URL =
    'postgresql://signal:signal_preview@localhost:5432/signal_uxr?schema=public';
}

// Bersihkan direktori/symlink .next & public lama di root sebelum build
for (const target of ['.next', 'public']) {
  const fullPath = path.join(rootDir, target);
  try {
    fs.rmSync(fullPath, { recursive: true, force: true });
  } catch {
    // ignore
  }
}

const prismaBin = resolveBin('prisma', path.join('apps', 'api'));
console.log('[signal-build] Generating Prisma client (offline-safe)...');
execFileSync(
  prismaBin,
  ['generate', '--schema=apps/api/prisma/schema.prisma'],
  {
    stdio: 'inherit',
    env: process.env,
    shell: process.platform === 'win32',
  }
);

const turboBin = resolveBin('turbo');
console.log('[signal-build] Building monorepo packages via Turbo...');
execFileSync(turboBin, ['run', 'build'], {
  stdio: 'inherit',
  env: process.env,
  shell: process.platform === 'win32',
});

// Buat symlink .next -> apps/web/.next & public -> apps/web/public di root
// agar PM2 yang menjalankan `npm start` maupun `next start` langsung di /var/www/Signal keduanya berjalan normal.
const links = [
  { link: path.join(rootDir, '.next'), target: path.join('apps', 'web', '.next') },
  { link: path.join(rootDir, 'public'), target: path.join('apps', 'web', 'public') },
];

for (const { link, target } of links) {
  const absTarget = path.join(rootDir, target);
  if (fs.existsSync(absTarget)) {
    try {
      fs.symlinkSync(
        target,
        link,
        process.platform === 'win32' ? 'junction' : 'dir'
      );
    } catch {
      fs.cpSync(absTarget, link, { recursive: true });
    }
  }
}

console.log('[signal-build] Build complete and root Next.js artifacts synced.');
