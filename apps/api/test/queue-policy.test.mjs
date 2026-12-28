/**
 * KF-S0-API-002 — queue policy, DLQ entry shape and Redis key namespacing.
 * Pure functions: no Redis. The end-to-end proof is `queue.integration.mjs`.
 *
 * Run: pnpm --filter @kf/api test   (after `build`; turbo does this)
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { UnrecoverableError } from 'bullmq';

import { loadConfig } from '../dist/shared-kernel/config/config.schema.js';
import {
  DEFAULT_ATTEMPTS,
  NonRetryableJobError,
  deadLetterQueueName,
  defaultJobOptions,
  isFinalAttempt,
  isNonRetryable,
} from '../dist/shared-kernel/queue/queue-policy.js';
import {
  buildDeadLetterEntry,
  deadLetterJobId,
  withDeadLetter,
} from '../dist/shared-kernel/queue/dead-letter.js';
import {
  InvalidRedisKeyError,
  systemKey,
  tenantKey,
} from '../dist/shared-kernel/redis/redis-keys.js';
import { MissingJobTenantError } from '../dist/shared-kernel/tenancy/worker-tenancy.js';
import { TenantContextMissingError } from '../dist/shared-kernel/tenancy/tenancy-errors.js';

import { OFFLINE_ENV } from './support/app-harness.mjs';

const TENANT = '0f0f0f0f-0000-4000-8000-00000000a002';

test('config: queue/worker tunables default per SAD §10.2 and are validated', () => {
  const c = loadConfig({ ...OFFLINE_ENV });
  assert.deepEqual(c.queue, {
    prefix: 'kf:q',
    backoffMs: 1_000,
    heartbeatEveryMs: 60_000,
    outboxEveryMs: 2_000,
  });
  assert.deepEqual(c.worker, {
    concurrency: 5,
    lockDurationMs: 30_000,
    stalledIntervalMs: 30_000,
    shutdownTimeoutMs: 25_000,
  });
  assert.throws(
    () => loadConfig({ ...OFFLINE_ENV, KF_QUEUE_PREFIX: 'KF Q' }),
    (err) => err.problems.some((p) => p.startsWith('KF_QUEUE_PREFIX:')),
  );
  assert.throws(
    () => loadConfig({ ...OFFLINE_ENV, KF_WORKER_CONCURRENCY: '0' }),
    (err) => err.problems.some((p) => p.startsWith('KF_WORKER_CONCURRENCY:')),
  );
});

test('policy: 5 attempts, exponential backoff with jitter', () => {
  const opts = defaultJobOptions({ queue: { backoffMs: 250 } });
  assert.equal(DEFAULT_ATTEMPTS, 5);
  assert.equal(opts.attempts, 5);
  assert.deepEqual(opts.backoff, { type: 'exponential', delay: 250, jitter: 0.5 });
});

test('policy: one DLQ per queue, and DLQs do not chain', () => {
  assert.equal(deadLetterQueueName('notifications'), 'notifications-dlq');
  assert.throws(() => deadLetterQueueName('notifications-dlq'), /do not chain/);
});

test('policy: non-retryable classes fail fast', () => {
  assert.equal(isNonRetryable(new MissingJobTenantError('x')), true);
  assert.equal(isNonRetryable(new TenantContextMissingError('Child', 'findMany')), true);
  assert.equal(isNonRetryable(new NonRetryableJobError('bad payload')), true);
  assert.equal(isNonRetryable(new UnrecoverableError('stop')), true);
  assert.equal(isNonRetryable(new Error('ECONNRESET')), false);
  assert.equal(isNonRetryable('not an error'), false);

  const job = (attemptsMade) => ({ attemptsMade, opts: { attempts: 5 } });
  assert.equal(isFinalAttempt(job(0), new Error('x')), false);
  assert.equal(isFinalAttempt(job(3), new Error('x')), false);
  assert.equal(isFinalAttempt(job(4), new Error('x')), true, '5th attempt is the last');
  assert.equal(isFinalAttempt(job(0), new NonRetryableJobError('x')), true);
});

test('DLQ: job id is deterministic and BullMQ-safe (no ":")', () => {
  assert.equal(deadLetterJobId('q', '42'), 'q__42');
  assert.equal(
    deadLetterJobId('system-heartbeat', 'repeat:system-heartbeat:1700000000'),
    'system-heartbeat__repeat_system-heartbeat_1700000000',
  );
});

test('DLQ: entry records payload, error and tenant', () => {
  const err = new MissingJobTenantError('tenant-probe');
  const entry = buildDeadLetterEntry(
    {
      id: '7',
      name: 'tenant-probe',
      data: { tenantId: TENANT, x: 1 },
      attemptsMade: 0,
      opts: { attempts: 5 },
      queueName: 'q',
    },
    err,
    'non-retryable',
    1,
    new Date('2026-12-07T00:00:00Z'),
  );
  assert.equal(entry.sourceJobId, '7');
  assert.equal(entry.tenantId, TENANT);
  assert.deepEqual(entry.data, { tenantId: TENANT, x: 1 });
  assert.equal(entry.error.code, 'JOB_TENANT_MISSING');
  assert.equal(entry.error.name, 'MissingJobTenantError');
  assert.equal(entry.nonRetryable, true);
  assert.equal(entry.failedAt, '2026-12-07T00:00:00.000Z');
});

test('withDeadLetter: lands only on the final attempt; converts non-retryable to Unrecoverable', async () => {
  const added = [];
  const dlq = { add: async (name, data, opts) => added.push({ name, data, opts }) };
  const job = (attemptsMade) => ({
    id: 'j1',
    name: 'n',
    data: {},
    attemptsMade,
    opts: { attempts: 3 },
    queueName: 'q',
  });

  const flaky = withDeadLetter(dlq, async () => {
    throw new Error('boom');
  });
  await assert.rejects(flaky(job(0)), /boom/);
  await assert.rejects(flaky(job(1)), /boom/);
  assert.equal(added.length, 0, 'no DLQ entry while attempts remain');
  await assert.rejects(flaky(job(2)), /boom/);
  assert.equal(added.length, 1);
  assert.equal(added[0].opts.jobId, 'q__j1');
  assert.equal(added[0].data.attemptsMade, 3);
  assert.equal(added[0].data.reason, 'attempts-exhausted');

  const fatal = withDeadLetter(dlq, async () => {
    throw new NonRetryableJobError('bad payload');
  });
  await assert.rejects(fatal(job(0)), (err) => {
    assert.equal(err.name, 'UnrecoverableError', 'BullMQ only skips retries for this name');
    assert.match(err.message, /JOB_NON_RETRYABLE: bad payload/);
    return true;
  });
  assert.equal(added.at(-1).data.reason, 'non-retryable');

  const ok = withDeadLetter(dlq, async () => 'done');
  assert.equal(await ok(job(0)), 'done');
});

test('redis keys: namespaced, tenant-prefixed, and unforgeable', () => {
  assert.equal(systemKey('system', 'heartbeat'), 'kf:system:heartbeat');
  assert.equal(
    tenantKey(TENANT.toUpperCase(), 'cache', 'roster', 'c1'),
    `kf:t:${TENANT}:cache:roster:c1`,
  );
  assert.throws(() => systemKey('cache', 'a:b'), InvalidRedisKeyError);
  assert.throws(() => systemKey('nope', 'x'), InvalidRedisKeyError);
  assert.throws(() => tenantKey('not-a-uuid', 'cache', 'x'), InvalidRedisKeyError);
  assert.throws(() => tenantKey(TENANT, 'cache', ''), InvalidRedisKeyError);
});
