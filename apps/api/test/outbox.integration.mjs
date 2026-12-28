/**
 * KF-S2-CHILD-012 — the transactional outbox. NEEDS POSTGRESQL AND REDIS.
 *
 *   · an event exists exactly when its change was committed
 *   · it reaches the queue once, also when the worker dies between the two
 *   · a handler runs under the event's tenant, its emails after the commit, and a
 *     failed run is tried again
 *
 * Run: pnpm --filter @kf/api test:auth
 */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';

import { loadConfig } from '../dist/shared-kernel/config/config.schema.js';
import { PrismaService } from '../dist/shared-kernel/database/prisma.service.js';
import { DOMAIN_EVENTS_QUEUE, DomainEvents } from '../dist/shared-kernel/outbox/domain-events.js';
import { OutboxDispatcher } from '../dist/shared-kernel/outbox/outbox-dispatcher.js';
import { Outbox } from '../dist/shared-kernel/outbox/outbox.js';
import { QueueRegistry } from '../dist/shared-kernel/queue/queue.registry.js';
import { getTenantId } from '../dist/shared-kernel/tenancy/tenant-context.js';
import { authHarness } from './support/auth-harness.mjs';

const kf = authHarness();
const logger = { setContext() {}, warn() {}, error() {} };
const seen = [];
let prisma;
let queues;
let events;
let dispatcher;
let tenantId;

const publish = (type, data) => kf.inTenant(tenantId, () => kf.app.get(Outbox).publish(type, data));
const waiting = async () =>
  (await kf.sql('SELECT id FROM outbox_events WHERE processed_at IS NULL')).length;
async function until(condition, what) {
  for (let tries = 0; tries < 100; tries += 1) {
    if (await condition()) return;
    await delay(50);
  }
  assert.fail(`timed out waiting until ${what}`);
}

before(async () => {
  await kf.start();
  const config = loadConfig({ ...kf.env, KF_OUTBOX_EVERY_MS: '100', KF_QUEUE_BACKOFF_MS: '20' });
  prisma = kf.app.get(PrismaService);
  queues = new QueueRegistry(config, logger);
  events = new DomainEvents(prisma, queues);
  dispatcher = new OutboxDispatcher(config, prisma, queues, logger);
  tenantId = (await kf.tenant()).id;
});
after(async () => {
  await queues?.onModuleDestroy();
  await kf.stop();
});

test('a change that is rolled back leaves no event', async () => {
  await assert.rejects(
    kf.inTenant(tenantId, async () => {
      await kf.app.get(Outbox).publish('MediaUploaded', { media_id: 'x' });
      throw new Error('the change failed');
    }),
    /the change failed/,
  );
  assert.equal(await waiting(), 0);
});

test('a worker that dies between the send and the commit does not send twice', async () => {
  await publish('MediaUploaded', { media_id: 'once' });
  const dying = new Proxy(prisma, {
    get: (target, key) =>
      key === 'unitOfWork'
        ? (tenant, fn) =>
            target.unitOfWork(tenant, async () => {
              await fn();
              throw new Error('killed');
            })
        : Reflect.get(target, key),
  });
  const first = new OutboxDispatcher(loadConfig(kf.env), dying, queues, logger);
  await assert.rejects(first.dispatch(), /killed/);
  assert.equal(await waiting(), 1, 'still in the outbox');

  assert.equal(await dispatcher.dispatch(), 1);
  assert.equal(await waiting(), 0);
  assert.equal(await dispatcher.dispatch(), 0);
  assert.equal(await queues.queue(DOMAIN_EVENTS_QUEUE).getWaitingCount(), 1);
});

test('two dispatchers share the work', async () => {
  await queues.queue(DOMAIN_EVENTS_QUEUE).drain();
  for (let i = 0; i < 5; i += 1) await publish('MediaUploaded', { media_id: `shared-${i}` });
  const counts = await Promise.all([dispatcher.dispatch(), dispatcher.dispatch()]);
  assert.equal(
    counts.reduce((sum, count) => sum + count, 0),
    5,
  );
  await queues.queue(DOMAIN_EVENTS_QUEUE).drain();
});

test('a handler runs under the tenant, and what it returns runs after the commit', async () => {
  let failures = 1;
  events.on('MediaQuarantined', async (event) => {
    if (failures-- > 0) throw new Error('try again');
    seen.push({ ...event, under: getTenantId() });
    return async () => seen.push({ after: event.id, under: getTenantId() });
  });
  events.onApplicationBootstrap();
  await dispatcher.onApplicationBootstrap();
  await publish('MediaQuarantined', { media_id: 'bad' });
  await until(() => seen.length === 2, 'the handler ran');

  const [row] = await kf.sql(`SELECT * FROM outbox_events WHERE type = 'MediaQuarantined'`);
  assert.deepEqual(seen, [
    {
      id: row.id,
      type: 'MediaQuarantined',
      version: 1,
      data: { media_id: 'bad' },
      tenantId,
      occurred_at: row.occurred_at.toISOString(),
      under: tenantId,
    },
    { after: row.id, under: undefined },
  ]);
});
