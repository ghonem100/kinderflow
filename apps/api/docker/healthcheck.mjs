/**
 * Container HEALTHCHECK for the api image (KF-S0-OPS-003).
 *
 * One image runs two processes (Sprint 0 Guide §7): the HTTP API
 * (`node dist/main.js`, the default command) or the BullMQ worker
 * (`node dist/worker.js`). The API is healthy when /health/live answers 200.
 * The worker has no HTTP port; Docker only needs to know it is still running,
 * and a worker whose Redis connection dies exits non-zero on its own, so the
 * check passes for it. Readiness (dependencies reachable) is the
 * orchestrator's /health/ready probe, not this file: a container must not be
 * restarted because Postgres is down.
 */
/* global fetch, AbortSignal -- Node 22 globals; the base ESLint config targets plain ES. */
import { readFileSync } from 'node:fs';
import process from 'node:process';

const cmdline = readFileSync('/proc/1/cmdline', 'utf8').split('\0');
if (cmdline.some((arg) => arg.endsWith('worker.js'))) process.exit(0);

const port = process.env.KF_API_PORT ?? '3000';
try {
  const res = await fetch(`http://127.0.0.1:${port}/api/v1/health/live`, {
    signal: AbortSignal.timeout(3_000),
  });
  process.exit(res.status === 200 ? 0 : 1);
} catch {
  process.exit(1);
}
