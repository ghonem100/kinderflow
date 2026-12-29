/**
 * KF-S0-API-002 — Redis + BullMQ with DLQ proof. NEEDS REDIS AND POSTGRESQL.
 *
 * Every test drives the REAL worker process (`node dist/worker.js`, the same
 * build the API runs with a different command — AC2) and talks to it only
 * through Redis, as a producer would. Nothing here stubs BullMQ.
 *
 *   AC1  a failing job is retried per policy (5 attempts, exponential backoff)
 *        and lands in `system-heartbeat-dlq` with its error recorded
 *   AC2  the worker starts from the same build with a different command
 *   AC3  SIGKILL mid-job does not lose the job: a second worker picks it up
 *   +    the repeatable heartbeat schedules; SIGTERM drains in-flight jobs;
 *        the worker sets tenant context like HTTP (stub tenant, ADR-010);
 *        a non-retryable failure is dead-lettered on its first attempt
 *
 * Each run uses its own BullMQ prefix (`KF_QUEUE_PREFIX`), so it never touches
 * the dev stack's queues, and removes its keys afterwards. Like the other
 * integration suites it FAILS, not skips, when a dependency is missing.
 *
 * Environment: the repo-root `.env` (copy `.env.example`); values already set
 * in the environment win.
 *
 * Run: pnpm --filter @kf/api test:queue
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { setTimeout as delay } from 'node:timers/promises';
import { URL, fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { Queue } from 'bullmq';
import { Redis } from 'ioredis';

import { deadLetterJobId } from '../dist/shared-kernel/queue/dead-letter.js';
import { DEFAULT_ATTEMPTS, defaultJobOptions } from '../dist/shared-kernel/queue/queue-policy.js';
import {
  HEARTBEAT_KEY,
  HEARTBEAT_SCHEDULER_ID,
  SYSTEM_HEARTBEAT_QUEUE,
} from '../dist/shared-kernel/queue/system-heartbeat.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const apiRoot = path.resolve(here, '..');
const envFile = path.resolve(apiRoot, '..', '..', '.env');
if (fs.existsSync(envFile)) process.loadEnvFile(envFile);

const redisPort = process.env.KF_REDIS_PORT ?? '6379';
const REDIS_URL = process.env.KF_REDIS_URL ?? `redis://localhost:${redisPort}`;
const PREFIX = `kf:test:${randomUUID().slice(0, 8)}`;
const BACKOFF_MS = 50;
const HEARTBEAT_EVERY_MS = 300;
const STUB_TENANT = '0f0f0f0f-0000-4000-8000-00000000a002';

const WORKER_ENV = {
  ...process.env,
  NODE_ENV: 'test',
  KF_LOG_LEVEL: 'info',
  KF_REDIS_URL: REDIS_URL,
  KF_QUEUE_PREFIX: PREFIX,
  KF_QUEUE_BACKOFF_MS: String(BACKOFF_MS),
  KF_HEARTBEAT_EVERY_MS: String(HEARTBEAT_EVERY_MS),
  KF_WORKER_LOCK_DURATION_MS: '1000',
  KF_WORKER_STALLED_INTERVAL_MS: '500',
  KF_WORKER_SHUTDOWN_TIMEOUT_MS: '10000',
};

/** Spawns `node dist/worker.js` and resolves once it reports it is consuming. */
async function startWorker() {
  const proc = spawn(process.execPath, ['dist/worker.js'], {
    cwd: apiRoot,
    env: WORKER_ENV,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const lines = [];
  let buffer = '';
  const onData = (chunk) => {
    buffer += chunk.toString();
    let i;
    while ((i = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, i);
      buffer = buffer.slice(i + 1);
      if (line.trim()) lines.push(line);
    }
  };
  proc.stdout.on('data', onData);
  proc.stderr.on('data', onData);
  const exited = new Promise((resolve) =>
    proc.on('exit', (code, signal) => resolve({ code, signal })),
  );
  const handle = { proc, lines, exited, name: undefined };
  await waitFor(
    async () => {
      const exit = proc.exitCode;
      if (exit !== null) throw new Error(`worker exited early (${exit}):\n${lines.join('\n')}`);
      // Both lines, not just the first: the heartbeat is scheduled while the
      // module tree boots, and worker.ts logs its name only after that
      // returns, so on a slow runner the name line can arrive later.
      return (
        lines.some((l) => l.includes('heartbeat scheduled')) &&
        lines.some((l) => l.includes('worker started as '))
      );
    },
    { timeout: 20_000, what: 'worker to start consuming and report its name' },
  );
  const started = lines.find((l) => l.includes('worker started as '));
  handle.name = started?.match(/worker started as ([^"\s]+)/)?.[1];
  return handle;
}

async function waitFor(fn, { timeout = 10_000, interval = 50, what = 'condition' } = {}) {
  const deadline = Date.now() + timeout;
  for (;;) {
    const value = await fn();
    if (value) return value;
    if (Date.now() > deadline) throw new Error(`timed out after ${timeout} ms waiting for ${what}`);
    await delay(interval);
  }
}

let redis;
let queue;
let dlq;
const workers = [];

before(async () => {
  redis = new Redis(REDIS_URL, { maxRetriesPerRequest: null });
  await redis.ping().catch((err) => {
    throw new Error(`Redis not reachable at ${new URL(REDIS_URL).host}: ${err.message}`);
  });
  // The same defaults `QueueRegistry.queue()` gives every producer in the app.
  // Attempts and backoff are stored on the job when it is ADDED, which is why
  // producers must go through the registry rather than `new Queue()`.
  queue = new Queue(SYSTEM_HEARTBEAT_QUEUE, {
    connection: redis,
    prefix: PREFIX,
    defaultJobOptions: defaultJobOptions({ queue: { backoffMs: BACKOFF_MS } }),
  });
  dlq = new Queue(`${SYSTEM_HEARTBEAT_QUEUE}-dlq`, { connection: redis, prefix: PREFIX });
});

after(async () => {
  for (const w of workers) if (w.proc.exitCode === null) w.proc.kill('SIGKILL');
  await queue?.obliterate({ force: true }).catch(() => undefined);
  await dlq?.obliterate({ force: true }).catch(() => undefined);
  // Anything left under the run's prefix (scheduler keys, meta).
  let cursor = '0';
  do {
    const [next, keys] = await redis.scan(cursor, 'MATCH', `${PREFIX}:*`, 'COUNT', 500);
    cursor = next;
    if (keys.length) await redis.del(...keys);
  } while (cursor !== '0');
  await queue?.close();
  await dlq?.close();
  await redis?.quit();
});

const dlqEntry = (jobId) => dlq.getJob(deadLetterJobId(SYSTEM_HEARTBEAT_QUEUE, jobId));

test('AC2 — the worker starts from the same build with a different command and processes jobs', async () => {
  const worker = await startWorker();
  workers.push(worker);
  assert.match(worker.name ?? '', /:\d+$/, 'worker reports host:pid');
  assert.ok(worker.name.endsWith(`:${worker.proc.pid}`));

  const job = await queue.add('heartbeat', {});
  const done = await waitFor(async () => (await job.isCompleted()) && queue.getJob(job.id), {
    what: 'heartbeat job to complete',
  });
  assert.equal(done.processedBy, worker.name);
  assert.equal(done.returnvalue.worker, worker.name);
});

test('repeatable heartbeat is scheduled and fires on its interval', async () => {
  const schedulers = await queue.getJobSchedulers();
  const scheduler = schedulers.find((s) => s.key === HEARTBEAT_SCHEDULER_ID);
  assert.ok(scheduler, `scheduler ${HEARTBEAT_SCHEDULER_ID} registered`);
  assert.equal(Number(scheduler.every), HEARTBEAT_EVERY_MS);

  const fired = await waitFor(
    async () => {
      const done = await queue.getJobs(['completed'], 0, 200);
      const repeats = done.filter(
        (j) => j.name === 'heartbeat' && String(j.id).startsWith('repeat:'),
      );
      return repeats.length >= 3 ? repeats : false;
    },
    { timeout: 10_000, what: 'three scheduled heartbeats' },
  );
  const times = fired.map((j) => j.finishedOn).sort((a, b) => a - b);
  assert.ok(times.at(-1) - times[0] >= HEARTBEAT_EVERY_MS, 'heartbeats spread over time');

  const key = JSON.parse(await redis.get(HEARTBEAT_KEY));
  assert.equal(key.worker, workers[0].name, `${HEARTBEAT_KEY} written by the worker`);
  assert.ok((await redis.ttl(HEARTBEAT_KEY)) > 0, 'heartbeat key expires');
});

test('AC1 — a failing job is retried per policy, then lands in the DLQ with its error', async () => {
  const job = await queue.add('deliberate-failure', { note: 'api-002 proof' });
  const entry = await waitFor(() => dlqEntry(job.id), {
    timeout: 15_000,
    what: 'deliberate-failure to reach the DLQ',
  });

  // The DLQ entry is written inside the processor, just before BullMQ moves
  // the source job to `failed`, so the state can still read `active` here.
  await waitFor(async () => (await job.getState()) === 'failed', {
    what: 'the source job to be marked failed',
  });
  const source = await queue.getJob(job.id);
  assert.equal(source.opts.attempts, DEFAULT_ATTEMPTS, 'default policy: 5 attempts');
  assert.equal(source.attemptsMade, DEFAULT_ATTEMPTS, 'retried until attempts ran out');
  assert.deepEqual(source.opts.backoff, { type: 'exponential', delay: BACKOFF_MS, jitter: 0.5 });

  const d = entry.data;
  assert.equal(d.sourceQueue, SYSTEM_HEARTBEAT_QUEUE);
  assert.equal(d.sourceJobId, job.id);
  assert.equal(d.jobName, 'deliberate-failure');
  assert.deepEqual(d.data, { note: 'api-002 proof' }, 'payload preserved for replay');
  // The line that on-call is alerted from (docs/09_Deployment/Alerts.md).
  await waitFor(
    () =>
      workers.some(({ lines }) =>
        lines.some((l) => l.includes('"dead":true') && l.includes(`"jobId":"${job.id}"`)),
      ),
    { what: 'the log to say that the job is dead' },
  );
  assert.equal(d.reason, 'attempts-exhausted');
  assert.equal(d.attemptsMade, DEFAULT_ATTEMPTS);
  assert.equal(d.maxAttempts, DEFAULT_ATTEMPTS);
  assert.equal(d.nonRetryable, false);
  assert.equal(d.error.name, 'DeliberateFailureError');
  assert.equal(d.error.code, 'DELIBERATE_FAILURE');
  assert.equal(d.error.message, `deliberate failure (attempt ${DEFAULT_ATTEMPTS})`);
  assert.match(d.error.stack, /DeliberateFailureError/);

  // Backoff actually applied: four waits of ≥ delay·2^(n-1)·(1−jitter).
  const minBackoff = [1, 2, 4, 8].reduce((sum, m) => sum + BACKOFF_MS * m * 0.5, 0);
  assert.ok(
    Date.parse(d.failedAt) - source.timestamp >= minBackoff,
    `retries spread over ≥ ${minBackoff} ms of backoff`,
  );
  // Exactly one DLQ entry, never a duplicate.
  const all = await dlq.getJobs(['wait', 'paused', 'delayed'], 0, 1_000);
  assert.equal(all.filter((j) => j.data.sourceJobId === job.id).length, 1);
});

test('a non-retryable failure (tenant job without tenantId) is dead-lettered on attempt 1', async () => {
  const job = await queue.add('tenant-probe', {});
  const entry = await waitFor(() => dlqEntry(job.id), { what: 'tenant-probe to reach the DLQ' });

  // The DLQ entry is written inside the processor, just before BullMQ moves
  // the source job to `failed`, so the state can still read `active` here.
  await waitFor(async () => (await job.getState()) === 'failed', {
    what: 'the source job to be marked failed',
  });
  const source = await queue.getJob(job.id);
  assert.equal(source.attemptsMade, 1, 'no retries for a non-retryable error');
  assert.equal(entry.data.reason, 'non-retryable');
  assert.equal(entry.data.nonRetryable, true);
  assert.equal(entry.data.error.name, 'MissingJobTenantError');
  assert.equal(entry.data.error.code, 'JOB_TENANT_MISSING');
});

test('KF-S8-OPS-004 — dead letters are listed without their payload, sent back and dropped', async () => {
  const run = async (...args) => {
    const { stdout } = await promisify(execFile)(
      process.execPath,
      ['dist/dead-letters.js', ...args],
      {
        cwd: apiRoot,
        env: WORKER_ENV,
      },
    );
    return stdout;
  };
  const job = await queue.add('deliberate-failure', { note: 'a name' }, { attempts: 1 });
  const id = deadLetterJobId(SYSTEM_HEARTBEAT_QUEUE, job.id);
  await waitFor(() => dlqEntry(job.id), { what: 'the job to reach the DLQ' });

  assert.match(await run(), new RegExp(`${SYSTEM_HEARTBEAT_QUEUE}\\t\\d`));
  const shown = await run('show', SYSTEM_HEARTBEAT_QUEUE);
  assert.ok(shown.includes(id) && shown.includes('DELIBERATE_FAILURE'));
  assert.ok(!shown.includes('a name'));
  await assert.rejects(run('retry', SYSTEM_HEARTBEAT_QUEUE, 'x'), /Nothing was changed/);

  assert.match(await run('retry', SYSTEM_HEARTBEAT_QUEUE, id), /sent back/);
  assert.equal(await dlqEntry(job.id), undefined);
  // It fails again, and comes back under the id of its second life.
  const second = deadLetterJobId(SYSTEM_HEARTBEAT_QUEUE, `retry_${id}`);
  await waitFor(() => dlq.getJob(second), { what: 'the job to come back' });
  assert.equal((await queue.getJob(`retry_${id}`)).data.note, 'a name');
  assert.match(await run('drop', SYSTEM_HEARTBEAT_QUEUE, second), /dropped/);
  assert.equal(await dlq.getJob(second), undefined);

  // A link to a password is not kept, so an email with one cannot be sent again.
  const mails = new Queue('mail-dlq', { connection: redis, prefix: PREFIX });
  await mails.add(
    'x',
    { jobName: 'x', maxAttempts: 1, data: { url: '[removed]' } },
    { jobId: 'm1' },
  );
  assert.match(await run('retry', 'mail', 'all'), /skipped/);
  assert.ok(await mails.getJob('m1'));
  await mails.obliterate({ force: true });
  await mails.close();
});

test('the worker establishes tenant context like HTTP (stub tenant, ADR-010)', async () => {
  const job = await queue.add('tenant-probe', { tenantId: STUB_TENANT });
  const done = await waitFor(async () => (await job.isCompleted()) && queue.getJob(job.id), {
    timeout: 15_000,
    what: 'tenant-probe to complete (is PostgreSQL up?)',
  });
  assert.deepEqual(done.returnvalue, {
    contextTenant: STUB_TENANT,
    databaseTenant: STUB_TENANT,
    origin: 'worker',
  });
});

test('SIGTERM drains: the in-flight job finishes before the worker exits', async () => {
  const worker = workers[0];
  const job = await queue.add('heartbeat', { holdMs: 1_500 });
  await waitFor(async () => (await job.getState()) === 'active', { what: 'job to become active' });

  worker.proc.kill('SIGTERM');
  const { code } = await worker.exited;
  assert.equal(code, 0, 'clean exit');

  const finished = await queue.getJob(job.id);
  assert.equal(await finished.getState(), 'completed', 'drained, not abandoned');
  assert.equal(finished.processedBy, worker.name);
  assert.equal(finished.returnvalue.heldMs, 1_500);
  assert.ok(worker.lines.some((l) => l.includes('draining in-flight jobs')));
});

test('AC3 — killing the worker mid-job does not lose the job (redelivery observed)', async () => {
  const first = await startWorker();
  workers.push(first);
  const job = await queue.add('heartbeat', { holdMs: 3_000 });
  await waitFor(
    async () => (await job.getState()) === 'active' && (await queue.getJob(job.id)).processedBy,
    { what: 'job to become active on the first worker' },
  );
  assert.equal((await queue.getJob(job.id)).processedBy, first.name);

  first.proc.kill('SIGKILL');
  const { signal } = await first.exited;
  assert.equal(signal, 'SIGKILL');

  const second = await startWorker();
  workers.push(second);
  const done = await waitFor(async () => (await job.isCompleted()) && queue.getJob(job.id), {
    timeout: 20_000,
    what: 'the killed job to be redelivered and completed',
  });
  assert.equal(done.processedBy, second.name, 'completed by the second worker');
  assert.equal(done.returnvalue.worker, second.name);
  assert.ok(
    done.stalledCounter >= 1,
    `job recorded as stalled (stalledCounter=${done.stalledCounter})`,
  );
  assert.equal(await dlqEntry(job.id), undefined, 'a redelivered job is not dead-lettered');

  second.proc.kill('SIGTERM');
  assert.equal((await second.exited).code, 0);
});
