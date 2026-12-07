/**
 * KF-S0-API-001 — readiness against REAL dependencies. NEEDS POSTGRESQL AND REDIS.
 *
 * Testing requirement: "/health/ready returns 503 when Redis is stopped".
 *
 * Redis is reached through an in-process TCP relay, and "stopping Redis" means
 * closing the relay and cutting its open sockets. To the API that is
 * indistinguishable from the server going away, and it works the same against
 * a local `redis-server`, the compose stack, or a CI service container that the
 * test could not stop by itself. S3 is a minimal local HTTP endpoint: readiness
 * checks reachability only (see s3-probe.ts).
 *
 * Like `migration-seed.integration.mjs`, it does NOT skip when a dependency is
 * missing — it fails, naming what it could not reach.
 *
 * Environment (defaults match `.env.example`; CI must set the ports explicitly,
 * as the API-003 suite header explains):
 *   KF_DATABASE_URL   default postgresql://kf_api:dev_only_api@localhost:${KF_POSTGRES_PORT:-5432}/kf_dev
 *   KF_REDIS_URL      default redis://localhost:${KF_REDIS_PORT:-6379}
 *
 * Run: pnpm --filter @kf/api test:integration
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import process from 'node:process';
import { setTimeout as delay } from 'node:timers/promises';
import http from 'node:http';
import net from 'node:net';

import fs from 'node:fs';
import path from 'node:path';
import { URL, fileURLToPath } from 'node:url';

import { OFFLINE_ENV, startApp } from './support/app-harness.mjs';

// Same convention as prisma.config.ts: the repo-root `.env` if present, and
// values already in the environment win.
const envFile = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  '..',
  '.env',
);
if (fs.existsSync(envFile)) process.loadEnvFile(envFile);

const pgPort = process.env.KF_POSTGRES_PORT ?? '5432';
const redisPort = process.env.KF_REDIS_PORT ?? '6379';
const DATABASE_URL =
  process.env.KF_DATABASE_URL ?? `postgresql://kf_api:dev_only_api@localhost:${pgPort}/kf_dev`;
const REDIS_URL = process.env.KF_REDIS_URL ?? `redis://localhost:${redisPort}`;

/** A TCP relay to the real Redis that can be "stopped". */
function redisRelay(target) {
  const sockets = new Set();
  const server = net.createServer((client) => {
    const upstream = net.connect(Number(target.port || 6379), target.hostname);
    sockets.add(client).add(upstream);
    client.pipe(upstream).pipe(client);
    const drop = () => {
      client.destroy();
      upstream.destroy();
    };
    client.on('error', drop).on('close', drop);
    upstream.on('error', drop).on('close', drop);
  });
  return {
    listen: () =>
      new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port))),
    stop: () =>
      new Promise((resolve) => {
        server.close(() => resolve());
        for (const s of sockets) s.destroy();
      }),
  };
}

/** The global fetch, named so the shared ESLint config (no browser globals) accepts it. */
const fetchJson = (...args) => globalThis.fetch(...args);

let ctx;
let relay;
let s3;

before(async () => {
  // Fail loudly, with the address, if a real dependency is missing.
  const target = new URL(REDIS_URL);
  await new Promise((resolve, reject) => {
    const probe = net.connect(Number(target.port || 6379), target.hostname, () =>
      probe.end(resolve),
    );
    probe.on('error', (e) => reject(new Error(`Redis not reachable at ${target.host}: ${e.code}`)));
  });

  relay = redisRelay(target);
  const relayPort = await relay.listen();

  s3 = http.createServer((_req, res) => res.writeHead(403).end());
  await new Promise((resolve) => s3.listen(0, '127.0.0.1', resolve));

  ctx = await startApp({
    env: {
      ...OFFLINE_ENV,
      KF_HEALTH_TIMEOUT_MS: '1500',
      KF_DATABASE_URL: DATABASE_URL,
      KF_REDIS_URL: `redis://127.0.0.1:${relayPort}`,
      KF_S3_ENDPOINT: `http://127.0.0.1:${s3.address().port}`,
    },
  });
});

after(async () => {
  await ctx?.app.close();
  await relay?.stop();
  s3?.close();
});

test('/health/ready is 200 with every dependency reachable (as kf_api)', async () => {
  const res = await fetchJson(`${ctx.base}/health/ready`);
  const body = await res.json();
  assert.equal(
    res.status,
    200,
    `expected ready, got ${JSON.stringify(body)} — is PostgreSQL up at ${new URL(DATABASE_URL).host}?`,
  );
  assert.deepEqual(body, {
    data: { status: 'ok', checks: { database: true, redis: true, storage: true } },
  });
});

test('/health/ready returns 503 SERVICE_UNAVAILABLE when Redis is stopped', async () => {
  await relay.stop();
  const res = await fetchJson(`${ctx.base}/health/ready`);
  const body = await res.json();
  assert.equal(res.status, 503);
  assert.equal(body.code, 'SERVICE_UNAVAILABLE');
  assert.equal(res.headers.get('x-request-id'), body.trace_id);

  await delay(50);
  const line = ctx.logs.lines.find(
    (l) => l.msg === 'readiness check failed' && l.trace_id === body.trace_id,
  );
  assert.ok(line, 'the failure is logged with the same trace_id');
  assert.ok(line.failed.redis, 'the log names redis as the failed dependency');
  assert.equal(line.failed.database, undefined, 'the database was still up');
});

test('/health/live stays 200 while Redis is down — liveness never cascades', async () => {
  const res = await fetchJson(`${ctx.base}/health/live`);
  assert.equal(res.status, 200);
});
