/**
 * KF-S1-AUDIT-002 — reading the audit log over HTTP: who sees which entries.
 * NEEDS POSTGRESQL AND REDIS.
 *
 * Run: pnpm --filter @kf/api test:auth
 */
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { AuditWriter } from '../dist/shared-kernel/audit/audit-writer.js';
import { runWithAuditContext } from '../dist/shared-kernel/audit/audit-context.js';
import { AuthFixtureModule, authHarness } from './support/auth-harness.mjs';

const kf = authHarness();
before(() => kf.start([AuthFixtureModule]));
after(() => kf.stop());
beforeEach(() => kf.clearRateLimits());

const ok = (res) => {
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return res.body.data;
};

/** A nursery with two branches, one entry of every kind, and somebody to read them. */
async function nursery() {
  const { id } = await kf.tenant();
  const [branch, other] = [await kf.branch(id), await kf.branch(id)];
  const actor = await kf.user({ tenantId: id, role: null });
  const write = (action, entityType, branchId = null) =>
    kf.inTenant(id, () =>
      runWithAuditContext({ actorId: actor.id, traceId: 'trace-1', ip: '10.0.0.1' }, () =>
        kf.app.get(AuditWriter).write({
          action,
          entityType,
          entityId: randomUUID(),
          branchId,
          after: { status: 'NEW', name: 'secret' },
          recordValues: ['status'],
        }),
      ),
    );
  await write('ATTENDANCE-AMENDED', 'attendance_days', branch);
  await write('ATTENDANCE-AMENDED', 'attendance_days', other);
  await write('PICKUP-REFUSED', null, branch);
  await write('INVOICE-ISSUED', 'invoices', branch);
  await write('SEC-FIN-002', null, branch);
  await write('SETTINGS-UPDATED', 'tenant_settings');
  const as = async (...grants) => {
    const user = await kf.user({ tenantId: id, role: null });
    for (const [role, scope] of grants) await kf.grant(user, role, scope);
    const { access: token } = await kf.signIn(user);
    const read = (query = '') => kf.get(`/audit-log${query}`, { token });
    /** What the fixture wrote, without the entries that reading and signing in add. */
    read.actions = async (query = '') =>
      ok(await read(`?limit=100${query}`))
        .filter((entry) => entry.actor?.id === actor.id)
        .map((entry) => entry.action);
    return read;
  };
  return { id, branch, other, actor, as };
}

test('an owner reads everything, newest first, with who did it', async () => {
  const { as, actor, branch } = await nursery();
  const read = await as(['OWNER']);
  assert.deepEqual(await read.actions(), [
    'SETTINGS-UPDATED',
    'SEC-FIN-002',
    'INVOICE-ISSUED',
    'PICKUP-REFUSED',
    'ATTENDANCE-AMENDED',
    'ATTENDANCE-AMENDED',
  ]);
  const [entry] = ok(await read('?filter[entity_type]=invoices'));
  assert.deepEqual(entry.actor, { id: actor.id, display_name: 'Mona' });
  assert.deepEqual([entry.branch_id, entry.ip, entry.trace_id], [branch, '10.0.0.1', 'trace-1']);
  // Values stay out of the log unless the writer said they may be kept.
  assert.deepEqual(entry.changes, {
    status: { before: null, after: 'NEW' },
    name: { changed: true },
  });
});

test('AC1 — an accountant sees money and no attendance, also when asking for it', async () => {
  const { as, id } = await nursery();
  const read = await as(['ACCOUNTANT']);
  assert.deepEqual(await read.actions(), ['SEC-FIN-002', 'INVOICE-ISSUED']);
  for (const table of ['attendance_days', 'tenant_settings', 'users'])
    assert.deepEqual(ok(await read(`?filter[entity_type]=${table}`)), []);
  assert.equal((await kf.auditRows(id, 'AUDIT-LOG-READ')).length, 4);
});

test('a branch manager sees the own branch without the money', async () => {
  const { as, branch, other } = await nursery();
  const read = await as(['BRANCH_MANAGER', { branchId: branch }]);
  assert.deepEqual(await read.actions(), ['PICKUP-REFUSED', 'ATTENDANCE-AMENDED']);
  assert.deepEqual(ok(await read('?filter[entity_type]=invoices')), []);
  assert.ok(ok(await read('?limit=100')).every((entry) => entry.branch_id === branch));

  const both = await as(['BRANCH_MANAGER', { branchId: other }], ['ACCOUNTANT']);
  assert.deepEqual(await both.actions(), ['SEC-FIN-002', 'INVOICE-ISSUED', 'ATTENDANCE-AMENDED']);
});

test('other roles are refused, and another nursery’s entries never show', async () => {
  const { as, branch, id } = await nursery();
  const stranger = await nursery();
  for (const grant of [['RECEPTIONIST', { branchId: branch }], ['PARENT']]) {
    const res = await (await as(grant))();
    assert.deepEqual([res.status, res.body.code], [403, 'PERMISSION_DENIED'], grant[0]);
  }
  const read = await stranger.as(['OWNER']);
  const foreign = (await kf.sql('SELECT id FROM audit_log WHERE tenant_id = $1', [id])).map(
    (row) => row.id,
  );
  assert.ok(foreign.length > 0);
  assert.ok(ok(await read('?limit=100')).every((entry) => !foreign.includes(entry.id)));
  const { actor } = await nursery();
  assert.deepEqual(ok(await read(`?filter[actor_id]=${actor.id}`)), []);
});

test('the cursor walks the whole log once while new entries arrive', async () => {
  const { as, actor } = await nursery();
  const read = await as(['OWNER']);
  const seen = [];
  let cursor = '';
  do {
    const page = await read(`?limit=2&filter[actor_id]=${actor.id}${cursor}`);
    seen.push(...ok(page).map((entry) => entry.id));
    cursor = page.body.meta.next_cursor && `&cursor=${page.body.meta.next_cursor}`;
  } while (cursor);
  assert.equal(seen.length, 6);
  assert.equal(new Set(seen).size, 6);
});

test('the time range includes its start and not its end', async () => {
  const { as } = await nursery();
  const read = await as(['OWNER']);
  const range = (from, to) => `&filter[range]=${from.toISOString()}/${to.toISOString()}`;
  const [newest] = ok(await read('?filter[entity_type]=tenant_settings'));
  const at = new Date(newest.occurred_at);
  const later = new Date(at.getTime() + 1);
  assert.ok((await read.actions(range(at, later))).includes('SETTINGS-UPDATED'));
  assert.ok(!(await read.actions(range(new Date(at - 60_000), at))).includes('SETTINGS-UPDATED'));

  for (const bad of [
    'yesterday',
    `${later.toISOString()}/${at.toISOString()}`,
    '2026-13-01T00:00:00Z/2026-14-01T00:00:00Z',
  ]) {
    const res = await read(`?filter[range]=${bad}`);
    assert.deepEqual([res.status, res.body.code], [422, 'VALIDATION_FAILED'], bad);
  }
});

test('AC2 — the log can be read and taken along, and nothing else', async () => {
  const layers = kf.app.getHttpAdapter().getInstance().router.stack;
  const routes = layers.flatMap(({ route }) =>
    route?.path.includes('audit') ? [`${Object.keys(route.methods)} ${route.path}`] : [],
  );
  assert.deepEqual(routes.sort(), ['get /api/v1/audit-log', 'post /api/v1/audit-log/exports']);
});
