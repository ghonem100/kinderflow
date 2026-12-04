/**
 * `pnpm --filter @kf/api dev` — incremental compile + restart on change.
 *
 * NestJS needs legacy decorators and emitted metadata, which Node's native
 * type stripping does not do, so dev runs the real `tsc` in watch mode and
 * restarts `node` when `dist/` changes. Two child processes, no new
 * dependency (no nodemon / concurrently), works the same on Windows.
 * The repo-root `.env` is passed with `--env-file-if-exists`.
 */
import { spawn, spawnSync } from 'node:child_process';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const apiRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const envFile = path.resolve(apiRoot, '..', '..', '.env');
const bin = (name) =>
  path.join(apiRoot, 'node_modules', '.bin', process.platform === 'win32' ? `${name}.cmd` : name);
const opts = { cwd: apiRoot, stdio: 'inherit', shell: process.platform === 'win32' };

for (const step of [
  ['prisma', ['generate']],
  ['tsc', ['-b']],
]) {
  const r = spawnSync(bin(step[0]), step[1], opts);
  if (r.status !== 0) process.exit(r.status ?? 1);
}

const children = [
  spawn(bin('tsc'), ['-b', '--watch', '--preserveWatchOutput'], opts),
  spawn(
    process.execPath,
    [`--env-file-if-exists=${envFile}`, '--watch-path=dist', 'dist/main.js'],
    opts,
  ),
];
const stop = () => children.forEach((c) => c.kill('SIGTERM'));
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
