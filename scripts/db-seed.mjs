import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const rootDir = path.resolve(import.meta.dirname, '..');
const apiDir = path.join(rootDir, 'apps', 'api');

function loadEnvFile(envPath) {
  if (!fs.existsSync(envPath)) return;
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx === -1) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    const val = trimmed
      .slice(eqIdx + 1)
      .trim()
      .replace(/^(['"])(.*)\1$/, '$2');
    if (process.env[key] === undefined) {
      process.env[key] = val;
    }
  }
}

loadEnvFile(path.join(rootDir, '.env'));
loadEnvFile(path.join(apiDir, '.env'));

const tsxBin = path.join(
  apiDir,
  'node_modules',
  '.bin',
  process.platform === 'win32' ? 'tsx.cmd' : 'tsx'
);
const bin = fs.existsSync(tsxBin) ? tsxBin : 'pnpm';
const args =
  bin === 'pnpm'
    ? ['--filter', '@signal/api', 'exec', 'tsx', 'prisma/seed.ts']
    : ['prisma/seed.ts'];

const res = spawnSync(bin, args, {
  cwd: apiDir,
  env: process.env,
  stdio: 'inherit',
});

process.exit(res.status ?? 1);
