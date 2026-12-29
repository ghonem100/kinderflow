/**
 * KF-S7-PLAT-002 — platform staff read a nursery only under a grant, over HTTP.
 * NEEDS POSTGRESQL, REDIS AND MAILPIT.
 *
 * Run: pnpm --filter @kf/api test:auth
 */
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';

import { OPERATIONS } from '@kf/contracts';

import { CommunicationWorkerModule } from '../dist/modules/communication/index.js';
import { runWithAuditContext } from '../dist/shared-kernel/audit/audit-context.js';
import { AuditWriter } from '../dist/shared-kernel/audit/audit-writer.js';
import { BREAK_GLASS_PERMISSIONS } from '../dist/shared-kernel/auth/break-glass.js';
import { PrismaService } from '../dist/shared-kernel/database/prisma.service.js';
import { MailWorkerModule } from '../dist/shared-kernel/mail/mail.module.js';
import { OutboxWorkerModule } from '../dist/shared-kernel/outbox/outbox.module.js';
import { NOT_SERVED } from './isolation/coverage.mjs';
import { authHarness } from './support/auth-harness.mjs';
import { nurseryKit, ok, refused } from './support/nursery.mjs';

const REASON = 'The owner asked why an invoice is wrong';
const kf = authHarness();
const { nursery, eventsOf } = nurseryKit(kf);
const staffMember = async () => {
  const user = await kf.user({ tenantId: null, role: 'SUPER_ADMIN' });
  const { access: token } = await kf.signIn(user);
  const call = async (method, path, grant, more) => {
    await kf.clearRateLimits();
    const headers = { ...more?.headers, ...(grant && { 'x-break-glass': grant.id ?? grant }) };
    return kf.request(method, path, { token, body: more?.body, headers });
  };
  const open = (tenantId, more = {}, key = randomUUID()) =>
    call('POST', '/platform/break-glass', null, {
      body: { tenant_id: tenantId, reason: REASON, duration_minutes: 30, ...more },
      headers: { 'idempotency-key': key },
    });
  return {
    user,
    open,
    opened: async (...args) => ok(await open(...args), 201),
    get: (path, grant) => call('GET', path, grant),
    post: (path, grant, body) => call('POST', path, grant, { body }),
  };
};
const underGrant = (tenantId, id) =>
  kf.sql(
    `SELECT action, actor_id, entity_id, diff FROM audit_log
      WHERE tenant_id = $1 AND break_glass_id = $2 ORDER BY chain_seq`,
    [tenantId, id],
  );
const end = async ({ id }) => {
  await kf.sql('ALTER TABLE break_glass_grants DISABLE TRIGGER break_glass_grants_guard');
  await kf.sql(
    `UPDATE break_glass_grants SET starts_at = starts_at - interval '2 hours',
                                   expires_at = now() - interval '1 second' WHERE id = $1`,
    [id],
  );
  await kf.sql('ALTER TABLE break_glass_grants ENABLE TRIGGER break_glass_grants_guard');
};
let staff;
before(async () => {
  await kf.start([CommunicationWorkerModule, MailWorkerModule, OutboxWorkerModule]);
  staff = await staffMember();
});
after(() => kf.stop());
beforeEach(() => kf.clearRateLimits());

const READS = OPERATIONS.filter(
  ({ method, permissionCode, operationId }) =>
    method.toUpperCase() === 'GET' &&
    !['public', 'authenticated'].includes(permissionCode) &&
    !/^(platform|breakglass):/.test(permissionCode) &&
    !NOT_SERVED.includes(operationId),
);
const pathOf = ({ path }, childId) =>
  path
    .replace(/^\/children\/\{\w+\}/, `/children/${childId ?? randomUUID()}`)
    .replaceAll(/\{[^}]+\}/g, () => randomUUID());

test('AC1 — without an open grant of their own, no route of a nursery answers', async () => {
  const kit = await nursery();
  const other = await nursery();
  const child = await kit.admit();
  const grant = await staff.opened(kit.id);
  const colleague = await staffMember();
  const nobody = await staffMember();

  assert.ok(READS.length > 50);
  const wrong = [];
  for (const op of READS) {
    const { status, body } = await nobody.get(pathOf(op));
    if (status !== 404 || body.code !== 'RESOURCE_NOT_FOUND')
      wrong.push(`${op.operationId}: ${status}`);
  }
  assert.deepEqual(wrong, []);

  const path = `/children/${child.id}`;
  ok(await staff.get(path, grant));
  refused(await colleague.get(path, grant), 404, 'RESOURCE_NOT_FOUND');
  refused(await staff.get(path, randomUUID()), 404, 'RESOURCE_NOT_FOUND');
  refused(await staff.get(path, 'nonsense'), 404, 'RESOURCE_NOT_FOUND');
  refused(await staff.get(`/children/${(await other.admit()).id}`, grant), 404);
  // Somebody of a nursery gains nothing from the header.
  const { access: token } = await kf.signIn(await kf.user({ tenantId: other.id }));
  refused(await kf.get(path, { token, headers: { 'x-break-glass': grant.id } }), 404);
  // On the platform's own plane it does nothing.
  ok(await staff.get('/platform/tenants', grant));
});

test('AC3 — what a grant opens is read and nothing else, and all of it is in the log', async () => {
  const kit = await nursery();
  const child = await kit.admit();
  const grant = await staff.opened(kit.id);
  const wrong = [];
  const expected = [];
  for (const op of READS) {
    const { status, body } = await staff.get(pathOf(op, child.id), grant);
    const may = BREAK_GLASS_PERMISSIONS.has(op.permissionCode);
    // 400 and 422: a filter that the endpoint needs is missing.
    const right = may
      ? [200, 400, 404, 422].includes(status)
      : status === 403 && body.code === 'PERMISSION_DENIED';
    if (!right) wrong.push(`${op.operationId}: ${status} ${body?.code}`);
    if (may) expected.push(op.operationId);
  }
  assert.deepEqual(wrong, []);

  const rows = await underGrant(kit.id, grant.id);
  assert.ok(rows.every(({ actor_id: actor }) => actor === staff.user.id));
  assert.deepEqual(
    rows
      .filter(({ action }) => action === 'BREAK-GLASS-READ')
      .map(({ diff }) => diff.operation.after),
    expected,
  );
  const readable = new Set(READS.map(({ permissionCode }) => permissionCode));
  assert.ok(readable.has('message:read') && !BREAK_GLASS_PERMISSIONS.has('message:read'));

  const before = (await underGrant(kit.id, grant.id)).length;
  refused(await staff.post('/children', grant, kit.form()), 403, 'PERMISSION_DENIED');
  const last = (await underGrant(kit.id, grant.id)).slice(before);
  assert.deepEqual(
    last.map(({ action }) => action),
    ['SEC-PERM-002'],
  );
  assert.ok((await kf.inTenant(kit.id, () => kf.app.get(AuditWriter).verifyChain())).ok);
});

test('AC3 — it ends when its time is up or it is closed, without a new sign-in', async () => {
  const kit = await nursery();
  const first = await staff.opened(kit.id);
  ok(await staff.get('/organization', first));
  await end(first);
  refused(await staff.get('/organization', first), 404, 'RESOURCE_NOT_FOUND');
  const over = ok(await staff.get(`/platform/break-glass/${first.id}`));
  assert.equal(over.status, 'expired');
  const same = ok(await staff.post(`/platform/break-glass/${first.id}/close`));
  assert.deepEqual([same.status, same.closed_at], ['expired', null]);

  const second = await staff.opened(kit.id);
  const colleague = await staffMember();
  const close = (who) => who.post(`/platform/break-glass/${second.id}/close`);
  refused(await close(colleague), 403, 'SCOPE_DENIED');
  ok(await staff.get('/organization', second));
  const closed = ok(await close(staff));
  assert.equal(closed.status, 'closed');
  assert.equal(ok(await close(staff)).closed_at, closed.closed_at);
  refused(await staff.get('/organization', second), 404, 'RESOURCE_NOT_FOUND');
  const steps = (await kf.auditRows(kit.id, 'SEC-PLAT-001')).map(({ diff }) => diff.step.after);
  assert.deepEqual(steps, ['opened', 'opened', 'closed']);
});

test('one that ends while a request runs stops its next look at the database', async () => {
  const kit = await nursery();
  const grant = await staff.opened(kit.id);
  const prisma = kf.app.get(PrismaService);
  const context = { actorId: staff.user.id, traceId: 'test', ip: null, breakGlassId: grant.id };
  const count = (tenantId, more) =>
    runWithAuditContext({ ...context, ...more }, () =>
      prisma.unitOfWork(tenantId, () => prisma.client.branch.count()),
    );
  assert.equal(await count(kit.id), 1);
  const missing = { code: 'RESOURCE_NOT_FOUND' };
  await assert.rejects(count((await nursery()).id), missing);
  await assert.rejects(count(kit.id, { actorId: randomUUID() }), missing);
  await end(grant);
  await assert.rejects(count(kit.id), missing);
});

test('AC2 — the owners hear of it at once and see the whole history', async () => {
  const kit = await nursery();
  const owner = await kit.as('OWNER');
  const grant = await staff.opened(kit.id);
  assert.deepEqual(await eventsOf(kit.id, 'BreakGlassAccessed'), [
    { grant_id: grant.id, expires_at: grant.expires_at },
  ]);
  const [mail] = await kf.mail(owner.user.email);
  assert.ok(mail.Text.includes(REASON));
  let notices = [];
  for (let tries = 0; notices.length === 0 && tries < 50; tries += 1) {
    notices = ok(await owner.get('/notifications'));
    await delay(100);
  }
  assert.deepEqual([notices[0].type, notices[0].category], ['BreakGlassAccessed', 'SECURITY']);
  const { preferences } = ok(await owner.get('/notification-preferences'));
  const security = preferences.filter(({ category }) => category === 'SECURITY');
  assert.ok(security.length === 4 && security.every((it) => it.enabled && it.is_locked));

  ok(await staff.get('/organization', grant));
  const [seen] = ok(await owner.get('/break-glass-grants'));
  assert.deepEqual([seen.id, seen.reason, seen.status], [grant.id, REASON, 'active']);
  assert.ok(!('requested_by' in seen));
  refused(await kit.manager.get('/break-glass-grants'), 403, 'SCOPE_DENIED');
  const log = ok(await owner.get('/audit-log?filter[action]=BREAK-GLASS-READ'));
  assert.deepEqual(
    log.map((it) => [it.break_glass_id, it.changes.operation.after, it.actor.display_name]),
    [[grant.id, 'organizationGet', null]],
  );
  const others = ok(
    await (await nursery()).as('OWNER').then((it) => it.get('/break-glass-grants')),
  );
  assert.deepEqual(others, []);
});

test('asking for one: a reason, at most four hours, one at a time', async () => {
  const kit = await nursery();
  refused(await staff.open(kit.id, { reason: 'short' }), 422, 'VALIDATION_FAILED', '/reason');
  for (const duration of [14, 241])
    refused(
      await staff.open(kit.id, { duration_minutes: duration }),
      422,
      'VALIDATION_FAILED',
      '/duration_minutes',
    );
  refused(await staff.open(randomUUID()), 404, 'RESOURCE_NOT_FOUND');
  const both = await Promise.all([staff.open(kit.id), staff.open(kit.id)]);
  assert.deepEqual(both.map(({ status }) => status).sort(), [201, 409]);
  const colleague = await staffMember();
  const theirs = await colleague.opened(kit.id);

  const list = await staff.get(`/platform/break-glass?filter[tenant_id]=${kit.id}`);
  assert.deepEqual(
    ok(list).map((it) => [it.is_mine, it.status, it.tenant.id]),
    [
      [false, 'active', kit.id],
      [true, 'active', kit.id],
    ],
  );
  assert.ok(Math.abs(Date.parse(list.body.meta.server_time) - Date.now()) < 60_000);
  ok(await colleague.post(`/platform/break-glass/${theirs.id}/close`));
  const active = ok(
    await staff.get(`/platform/break-glass?filter[tenant_id]=${kit.id}&filter[status]=active`),
  );
  assert.deepEqual(
    active.map((it) => it.is_mine),
    [true],
  );
  const owner = await kf.signIn(await kf.user({ tenantId: kit.id }));
  refused(await kf.get('/platform/break-glass', { token: owner.access }), 403, 'PERMISSION_DENIED');
});

test('the database keeps a grant as it was given', async () => {
  const kit = await nursery();
  const grant = await staff.opened(kit.id);
  const change = (set) => kf.sql(`UPDATE break_glass_grants SET ${set} WHERE id = $1`, [grant.id]);
  const immutable = { constraint: 'break_glass_grants_immutable' };
  await assert.rejects(change("expires_at = expires_at + interval '1 hour'"), immutable);
  await assert.rejects(change("closed_at = now(), reason = 'something else'"), immutable);
  await assert.rejects(
    kf.sql('DELETE FROM break_glass_grants WHERE id = $1', [grant.id]),
    immutable,
  );
  await assert.rejects(
    kf.sql(
      `INSERT INTO break_glass_grants (tenant_id, requested_by, reason, expires_at)
       VALUES ($1, $2, 'a day of access', now() + interval '1 day')`,
      [kit.id, staff.user.id],
    ),
    { constraint: 'break_glass_grants_duration_check' },
  );
});
