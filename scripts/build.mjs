import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(rootDir);

// Muat root .env jika tersedia agar NEXT_PUBLIC_* & DATABASE_URL ikut terbaca saat build
const rootEnvFile = path.join(rootDir, '.env');
if (fs.existsSync(rootEnvFile)) {
  for (const line of fs.readFileSync(rootEnvFile, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx === -1) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    const val = trimmed.slice(eqIdx + 1).trim().replace(/^(['"])(.*)\1$/, '$2');
    if (process.env[key] === undefined) process.env[key] = val;
  }
}

const binExt = process.platform === 'win32' ? '.cmd' : '';

function resolveBin(name, subPkgDir) {
  const candidates = [
    subPkgDir
      ? path.join(rootDir, subPkgDir, 'node_modules', '.bin', `${name}${binExt}`)
      : null,
    path.join(rootDir, 'node_modules', '.bin', `${name}${binExt}`),
  ].filter(Boolean);

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return name;
}

function runStep(label, bin, args, cwd) {
  console.log(`\n[signal-build] ${label}...`);
  execFileSync(bin, args, {
    cwd,
    stdio: 'inherit',
    env: process.env,
    shell: process.platform === 'win32',
  });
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

// 1. Prisma Client generation (offline-safe)
const prismaBin = resolveBin('prisma', path.join('apps', 'api'));
runStep(
  'Generating Prisma client (offline-safe)',
  prismaBin,
  ['generate', '--schema=apps/api/prisma/schema.prisma'],
  rootDir
);

// 2. Build @signal/shared (wajib selesai lebih dulu karena dipakai web, api, dan worker)
const sharedDir = path.join(rootDir, 'packages', 'shared');
runStep(
  'Building @signal/shared',
  resolveBin('tsc', path.join('packages', 'shared')),
  [],
  sharedDir
);

// 3. Build @signal/web (Next.js production build)
const webDir = path.join(rootDir, 'apps', 'web');
runStep(
  'Building @signal/web (Next.js)',
  resolveBin('next', path.join('apps', 'web')),
  ['build'],
  webDir
);

// 4. Build @signal/api (NestJS)
const apiDir = path.join(rootDir, 'apps', 'api');
runStep(
  'Building @signal/api (NestJS)',
  resolveBin('nest', path.join('apps', 'api')),
  ['build'],
  apiDir
);

// 5. Build @signal/worker (Worker TypeScript)
const workerDir = path.join(rootDir, 'apps', 'worker');
runStep(
  'Building @signal/worker',
  resolveBin('tsc', path.join('apps', 'worker')),
  [],
  workerDir
);

// 6. Buat symlink .next -> apps/web/.next & public -> apps/web/public di root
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

console.log('\n[signal-build] All 4 packages built & root Next.js artifacts synced.');
