/**
 * KF-S7-PLAT-001, -003 and -004 — closing a nursery, the flags and the health page, over
 * HTTP. NEEDS POSTGRESQL, REDIS, MAILPIT AND THE STORAGE.
 *
 * Run: pnpm --filter @kf/api test:auth
 */
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';

import { SessionService } from '../dist/modules/iam/index.js';
import { PasswordService } from '../dist/modules/iam/application/password.service.js';
import { FeatureFlags } from '../dist/modules/tenancy/index.js';
import { MailWorkerModule } from '../dist/shared-kernel/mail/mail.module.js';
import { QueueRegistry } from '../dist/shared-kernel/queue/queue.registry.js';
import { HEARTBEAT_KEY } from '../dist/shared-kernel/queue/system-heartbeat.js';
import { billingKit } from './support/billing.mjs';
import { authHarness } from './support/auth-harness.mjs';
import { keysOf, nurseryKit, ok, refused } from './support/nursery.mjs';

const PASSWORD = 'zt4Wnp8yQa';
const REASON = 'The contract ended last month';
const kf = authHarness();
const { nursery, eventsOf } = nurseryKit(kf);
const { family } = billingKit(kf);
let staff;
let passwordHash;
before(async () => {
  await kf.start([MailWorkerModule], {
    KF_AI_PROVIDER: 'fake',
    KF_S3_ENDPOINT: 'http://localhost:9000',
  });
  passwordHash = await kf.app.get(PasswordService, { strict: false }).hash(PASSWORD);
  const user = await kf.user({ tenantId: null, role: 'SUPER_ADMIN' });
  const { access: token } = await kf.signIn(user);
  const call = (method) => (path, body, version) =>
    kf.request(method, `/platform${path}`, {
      token,
      body,
      headers: version === undefined ? {} : { 'if-match': `"${version}"` },
    });
  staff = { user, get: call('GET'), post: call('POST'), patch: call('PATCH') };
  staff.put = call('PUT');
  staff.delete = call('DELETE');
});
after(() => kf.stop());
beforeEach(() => kf.clearRateLimits());

const login = ({ email }) => kf.post('/auth/login', { body: { email, password: PASSWORD } });
const read = async (id) => ok(await staff.get(`/tenants/${id}`));
const step = async (id, name, body) =>
  staff.post(`/tenants/${id}/${name}`, body, (await read(id)).version);
const suspend = (id, more) => step(id, 'suspend', { reason: REASON, ...more });

test('PLAT-001 AC1 — a suspension ends every session at once and says why', async () => {
  const kit = await nursery();
  const other = await nursery();
  const owner = await kf.user({ tenantId: kit.id, passwordHash });
  const jar = await kf.signIn(owner);
  const get = () => kf.get('/organization', { token: jar.access });
  ok(await get());

  const { version } = await read(kit.id);
  refused(
    await staff.post(`/tenants/${kit.id}/suspend`, { reason: REASON }),
    400,
    'REQUEST_MALFORMED',
  );
  refused(
    await staff.post(`/tenants/${kit.id}/suspend`, { reason: REASON }, version + 1),
    409,
    'VERSION_CONFLICT',
  );
  const detail = ok(await suspend(kit.id));
  assert.equal(detail.status, 'SUSPENDED');
  assert.deepEqual(
    [detail.suspension.reason, detail.suspension.parents_read_until, detail.deletion],
    [REASON, null, null],
  );
  refused(await get(), 401, 'AUTH_SESSION_REVOKED');
  refused(await kf.post('/auth/refresh', { jar }), 403, 'TENANT_SUSPENDED');
  refused(await login(owner), 403, 'TENANT_SUSPENDED');
  ok(await other.manager.get('/organization'));

  const [entry] = await kf.auditRows(kit.id, 'SEC-PLAT-002');
  assert.equal(entry.actor_id, staff.user.id);
  assert.ok(JSON.stringify(entry).includes(REASON));
  assert.deepEqual(await eventsOf(kit.id, 'TenantSuspended'), [{ parents_read_until: null }]);
  const [mail] = await kf.mail(owner.email);
  assert.ok(mail.Text.includes(REASON));

  refused(await suspend(kit.id), 409, 'STATE_TRANSITION_INVALID');
  const again = ok(await step(kit.id, 'reactivate', {}));
  assert.deepEqual([again.status, again.suspension], ['ACTIVE', null]);
  refused(await kf.post('/auth/refresh', { jar }), 401, 'AUTH_SESSION_REVOKED');
  ok(await login(owner));
  await kf.mail(owner.email, 2);
  refused(await step(kit.id, 'reactivate', {}), 409, 'STATE_TRANSITION_INVALID');
});

test('PLAT-001 — guardians may read for as long as the platform allows', async () => {
  const kit = await nursery();
  const parent = await kf.user({ tenantId: kit.id, role: 'PARENT', passwordHash });
  const both = await kf.user({ tenantId: kit.id, role: 'PARENT', passwordHash });
  await kf.grant(both, 'OWNER');
  ok(await login(parent));
  const detail = ok(await suspend(kit.id, { parent_read_only_days: 14 }));
  const days = (Date.parse(detail.suspension.parents_read_until) - Date.now()) / 86_400_000;
  assert.ok(days > 13.9 && days <= 14);

  refused(await login(both), 403, 'TENANT_SUSPENDED');
  const signedIn = await login(parent);
  const { access_token: token } = ok(signedIn);
  ok(await kf.get('/auth/me', { token }));
  ok(await kf.get('/notifications', { token }));
  refused(
    await kf.post('/notifications/mark-read', { token, body: { ids: [] } }),
    403,
    'TENANT_SUSPENDED',
  );
  refused(await kf.put('/notification-preferences', { token, body: {} }), 403, 'TENANT_SUSPENDED');
  const next = await kf.post('/auth/refresh', { jar: signedIn.jar });
  ok(next);

  await kf.sql(
    `UPDATE organizations SET parents_read_until = now() - interval '1 second' WHERE id = $1`,
    [kit.id],
  );
  refused(await kf.post('/auth/refresh', { jar: next.jar }), 403, 'TENANT_SUSPENDED');
  refused(await login(parent), 403, 'TENANT_SUSPENDED');
});

test('PLAT-001 — nobody comes in beside a suspension', async () => {
  const kit = await nursery();
  const people = await Promise.all(
    Array.from({ length: 6 }, () => kf.user({ tenantId: kit.id, passwordHash })),
  );
  const { version } = await read(kit.id);
  const [closed, ...signedIn] = await Promise.all([
    delay(60).then(() => staff.post(`/tenants/${kit.id}/suspend`, { reason: REASON }, version)),
    ...people.map(login),
  ]);
  ok(closed);
  for (const { status, body } of signedIn) {
    if (status !== 200) continue;
    refused(await kf.get('/organization', { token: body.data.access_token }), 401);
  }
  const alive = await kf.sql(
    'SELECT 1 FROM refresh_token_families WHERE tenant_id = $1 AND revoked_at IS NULL',
    [kit.id],
  );
  assert.equal(alive.length, 0);
});

test('PLAT-001 AC2 — a requested deletion is written down and deletes nothing', async () => {
  const kit = await family();
  const owner = await kf.user({ tenantId: kit.id, passwordHash });
  const counts = async () => {
    const tables = await kf.sql(
      `SELECT table_name FROM information_schema.columns
        WHERE table_schema = 'public' AND column_name = 'tenant_id'
          AND table_name !~ '^(audit_log|outbox_events|refresh_token)' ORDER BY 1`,
    );
    const all = {};
    for (const { table_name: name } of tables) {
      const [{ n }] = await kf.sql(`SELECT count(*)::int AS n FROM ${name} WHERE tenant_id = $1`, [
        kit.id,
      ]);
      all[name] = n;
    }
    return all;
  };
  const before = await counts();
  const { slug } = await read(kit.id);
  const ask = (confirm) =>
    step(kit.id, 'request-deletion', { reason: REASON, confirm_slug: confirm });
  refused(await ask('another'), 422, 'VALIDATION_FAILED', '/confirm_slug');
  assert.equal((await read(kit.id)).status, 'ACTIVE');

  const detail = ok(await ask(slug));
  assert.equal(detail.status, 'PENDING_DELETION');
  const grace = Date.parse(detail.deletion.purge_after) - Date.parse(detail.deletion.requested_at);
  assert.equal(grace, 30 * 86_400_000);
  assert.deepEqual(await counts(), before);
  assert.deepEqual(await eventsOf(kit.id, 'TenantDeletionRequested'), [
    { purge_after: detail.deletion.purge_after },
  ]);
  refused(await login(owner), 403, 'TENANT_SUSPENDED');
  const [mail] = await kf.mail(owner.email);
  assert.ok(mail.Text.includes(REASON));

  const back = ok(await step(kit.id, 'reactivate', { reason: 'It was asked for by mistake' }));
  assert.deepEqual([back.status, back.deletion], ['ACTIVE', null]);
  ok(await login(owner));
});

test('PLAT-001 — a closed nursery is left out of the reminders', async () => {
  const kit = await family();
  await kit.invoice(1_000, { due: -3 });
  const due = async () =>
    (await kf.sql('SELECT due_invoice_tenants() AS id')).some(({ id }) => id === kit.id);
  assert.equal(await due(), true);
  ok(await suspend(kit.id));
  assert.equal(await due(), false);
});

test('PLAT-003 — a kill switch that is off is off for everybody', async () => {
  const [a, b] = [await nursery(), await nursery()];
  const own = async (kit) => ok(await kit.manager.get('/feature-flags'));
  const listed = ok(await staff.get('/feature-flags'));
  assert.deepEqual(
    listed.map(({ key, kind, enabled, updated_at: at }) => [key, kind, enabled, at]),
    [
      ['ai_drafting', 'kill_switch', true, null],
      ['media_upload', 'kill_switch', true, null],
    ],
  );
  assert.deepEqual(await own(a), { ai_drafting: true, media_upload: true });

  const override = `/feature-flags/ai_drafting/overrides/${a.id}`;
  const change = (enabled) => ({ enabled, reason: 'Texts were wrong today' });
  const flag = ok(await staff.put(override, change(false)));
  assert.deepEqual(
    flag.overrides.map(({ tenant, enabled }) => [tenant.id, enabled]),
    [[a.id, false]],
  );
  assert.equal((await own(a)).ai_drafting, false);
  assert.equal((await own(b)).ai_drafting, true);

  // Off for all of them, whatever a nursery has of its own.
  ok(await staff.put(override, change(true)));
  assert.equal(ok(await staff.patch('/feature-flags/ai_drafting', change(false))).enabled, false);
  assert.deepEqual([(await own(a)).ai_drafting, (await own(b)).ai_drafting], [false, false]);
  ok(await staff.patch('/feature-flags/ai_drafting', change(true)));
  assert.deepEqual(ok(await staff.delete(override)).overrides, []);
  ok(await staff.delete(override));
  assert.equal((await own(a)).ai_drafting, true);
  const rows = await kf.sql('SELECT key FROM feature_flags');
  assert.deepEqual(rows, [{ key: 'ai_drafting' }], 'one global row, however often it changes');

  const entries = await kf.auditRows(null, 'FLAG-CHANGED');
  assert.equal(entries.length, 5, 'removing what is not there is no change');
  assert.ok(entries.every(({ actor_id: actor }) => actor === staff.user.id));

  refused(await staff.patch('/feature-flags/nothing', change(true)), 404, 'RESOURCE_NOT_FOUND');
  refused(
    await staff.put(`/feature-flags/ai_drafting/overrides/${randomUUID()}`, change(true)),
    404,
    'RESOURCE_NOT_FOUND',
  );
});

test('PLAT-003 — the switches do switch AI drafting and uploading off', async () => {
  const kit = await nursery();
  const child = await kit.admit({ consents: [{ type: 'PHOTO_INTERNAL', granted: true }] });
  const owner = await kit.as('OWNER');
  const change = (enabled) => ({ enabled, reason: 'Trying the kill switch' });
  const available = async () => ok(await owner.get('/ai/settings')).is_available;
  const upload = () =>
    kit.manager.post(
      '/media/uploads',
      {
        filename: 'x.jpg',
        mime: 'image/jpeg',
        size: 1_000,
        owner_type: 'child_photo',
        owner_id: child.id,
      },
      undefined,
      { 'idempotency-key': randomUUID() },
    );
  assert.equal(await available(), true);
  ok(await upload(), 201);
  ok(await staff.patch('/feature-flags/ai_drafting', change(false)));
  ok(await staff.patch('/feature-flags/media_upload', change(false)));
  assert.equal(await available(), false);
  refused(await upload(), 503, 'SERVICE_UNAVAILABLE');
  ok(await staff.patch('/feature-flags/ai_drafting', change(true)));
  ok(await staff.patch('/feature-flags/media_upload', change(true)));
  assert.equal(await available(), true);
  ok(await upload(), 201);
  assert.equal(await kf.app.get(FeatureFlags).isEnabled(kit.id, 'media_upload'), true);
});

test('PLAT-004 — counts of each nursery, and nothing that is in them', async () => {
  const kit = await family();
  await kit.invoice(12_345, { due: -3 });
  const get = async () => {
    const all = [];
    let cursor = '';
    let first;
    do {
      const res = await staff.get(`/health?limit=50${cursor}`);
      first ??= ok(res);
      all.push(...res.body.data.tenants);
      cursor = res.body.meta.next_cursor && `&cursor=${res.body.meta.next_cursor}`;
    } while (cursor);
    return { ...first, mine: all.find((row) => row.tenant_id === kit.id) };
  };
  const { services, queues, mine } = await get();
  assert.deepEqual(services, [
    { name: 'postgres', up: true },
    { name: 'redis', up: true },
    { name: 'storage', up: true },
    { name: 'worker', up: false },
  ]);
  assert.equal(queues.length, 16);
  assert.deepEqual([mine.usage.children, mine.usage.branches], [1, 1]);
  assert.ok(mine.usage.staff >= 2 && mine.active_users_7d >= 2 && mine.waiting >= 1);
  assert.ok(mine.requests_24h >= 1 && mine.errors_24h === 0);
  assert.deepEqual(mine.limits, { max_children: null, storage_gb: null, ai_tokens_daily: null });

  const said = JSON.stringify(mine);
  for (const secret of ['12345', kit.child.id, 'Laila', 'ليلى', '+20'])
    assert.ok(!said.includes(secret), secret);
  assert.ok(!keysOf(mine).some((key) => /minor|amount|child_|guardian/.test(key)));

  const registry = kf.app.get(QueueRegistry);
  await registry.connection().set(HEARTBEAT_KEY, '{}', 'EX', 30);
  await registry.deadLetterQueue('exports').add('x', {});
  const later = await get();
  assert.equal(later.services.at(-1).up, true);
  assert.equal(later.queues.find(({ name }) => name === 'exports').dead, 1);

  const seen = await read(kit.id);
  assert.deepEqual([seen.plan, seen.usage], ['SMALL', mine.usage]);
  assert.ok(Date.parse(seen.last_active_at) > Date.now() - 600_000);
  refused(await kit.owner.get('/platform/health'), 403, 'PERMISSION_DENIED');
  assert.ok(kf.app.get(SessionService, { strict: false }));
});
