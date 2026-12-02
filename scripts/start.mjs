import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const webDir = path.join(rootDir, 'apps', 'web');
const binExt = process.platform === 'win32' ? '.cmd' : '';

const nextBinCandidates = [
  path.join(webDir, 'node_modules', '.bin', `next${binExt}`),
  path.join(rootDir, 'node_modules', '.bin', `next${binExt}`),
];
const nextBin = nextBinCandidates.find((p) => fs.existsSync(p)) || 'next';

const extraArgs = process.argv.slice(2);
const child = spawn(nextBin, ['start', ...extraArgs], {
  cwd: webDir,
  stdio: 'inherit',
  env: process.env,
  shell: process.platform === 'win32',
});

for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(sig, () => {
    if (!child.killed) child.kill(sig);
  });
}

child.on('exit', (code) => {
  process.exit(code ?? 0);
});
