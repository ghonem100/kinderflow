/**
 * KF-S1-TENANT-002 to 007 — organization, settings, branches, classrooms, plan and
 * flags over HTTP. NEEDS POSTGRESQL AND REDIS.
 *
 * Run: pnpm --filter @kf/api test:auth
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';

import { FeatureFlags } from '../dist/modules/tenancy/application/feature-flags.service.js';
import { PlanService } from '../dist/modules/tenancy/application/plan.service.js';
import { uniq } from './isolation/coverage.mjs';
import { authHarness } from './support/auth-harness.mjs';

const kf = authHarness();
before(() => kf.start());
after(() => kf.stop());

const NAME = { ar: 'فرع المعادي', en: 'Maadi' };
const BRANCH = { name: NAME, closing_time: '16:30' };
const ROOM = { name: NAME, capacity: 12, age_range: { min_months: 24, max_months: 36 } };

/** A tenant with settings, and a client that is signed in as `role` there. */
async function nursery(options) {
  const { id } = await kf.tenant(options);
  await kf.settings(id);
  const as = async (role, scope) => {
    const user = await kf.user({ tenantId: id, role: null });
    await kf.grant(user, role, scope);
    const { access: token } = await kf.signIn(user);
    const call = (method) => (path, body, version) =>
      kf.request(method, path, {
        token,
        body,
        headers: version === undefined ? {} : { 'if-match': `"${version}"` },
      });
    return { user, get: call('GET'), post: call('POST'), patch: call('PATCH') };
  };
  return { id, as, owner: await as('OWNER') };
}
const refused = (res, status, code) => {
  assert.equal(res.status, status, JSON.stringify(res.body));
  assert.equal(res.body.code, code);
};
const ok = (res, status = 200) => {
  assert.equal(res.status, status, JSON.stringify(res.body));
  return res.body.data;
};

test('TENANT-002 AC1 — a stale If-Match is 409 and changes nothing', async () => {
  const { id, owner } = await nursery();
  const read = ok(await owner.get('/organization'));
  assert.equal(read.version, 1);
  const changed = ok(
    await owner.patch('/organization', { name: NAME, contact_email: 'a@b.co' }, 1),
  );
  assert.deepEqual([changed.version, changed.name, changed.contact_email], [2, NAME, 'a@b.co']);

  refused(await owner.patch('/organization', { contact_email: null }, 1), 409, 'VERSION_CONFLICT');
  refused(await owner.patch('/organization', { contact_email: null }), 400, 'REQUEST_MALFORMED');
  assert.equal(ok(await owner.get('/organization')).contact_email, 'a@b.co');

  const [event, ...more] = await kf.auditRows(id, 'ORGANIZATION-UPDATED');
  assert.equal(more.length, 0);
  assert.equal(event.actor_id, owner.user.id);
  assert.deepEqual(event.diff.version, { before: 1, after: 2 });
  assert.ok(!JSON.stringify(event.diff).includes('a@b.co'), 'contact details stay out of the log');
});

test('TENANT-002 AC2 — a teacher gets 403 with nothing about the organization', async () => {
  const { id, as } = await nursery();
  const teacher = await as('TEACHER', { classroomId: await kf.classroom(id, await kf.branch(id)) });
  for (const res of [
    await teacher.get('/organization'),
    await teacher.patch('/organization', { name: NAME }, 1),
    await teacher.get('/settings'),
  ]) {
    refused(res, 403, 'PERMISSION_DENIED');
    assert.ok(!('data' in res.body));
  }
});

test('two updates with the same version: one wins', async () => {
  const { owner } = await nursery();
  const results = await Promise.all(
    ['a@b.co', 'c@d.co'].map((contact_email) => owner.patch('/organization', { contact_email }, 1)),
  );
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
  assert.equal(ok(await owner.get('/organization')).version, 2);
});

test('TENANT-005 AC2 — changing quiet hours is audited with both values', async () => {
  const { id, owner, as } = await nursery();
  const before = ok(await owner.get('/settings'));
  assert.deepEqual(before.quiet_hours, { start: '20:00', end: '08:00' });
  const window = { start: '21:30', end: '07:00' };
  assert.deepEqual(
    ok(await owner.patch('/settings', { quiet_hours: window }, 1)).quiet_hours,
    window,
  );
  const [event] = await kf.auditRows(id, 'SETTINGS-UPDATED');
  assert.deepEqual(event.diff, {
    quiet_hours_start: { before: '20:00', after: '21:30' },
    quiet_hours_end: { before: '08:00', after: '07:00' },
    version: { before: 1, after: 2 },
  });

  const same = await owner.patch('/settings', { quiet_hours: { start: '09:00', end: '09:00' } }, 2);
  refused(same, 422, 'VALIDATION_FAILED');
  assert.equal(same.body.errors[0].pointer, '/quiet_hours/end');
  refused(await owner.patch('/settings', { timezone: 'Mars/Base' }, 2), 422, 'VALIDATION_FAILED');
  // Nothing to change: no new version and no entry.
  assert.equal(ok(await owner.patch('/settings', {}, 2)).version, 2);
  assert.equal((await kf.auditRows(id, 'SETTINGS-UPDATED')).length, 1);

  const manager = await as('BRANCH_MANAGER', { branchId: await kf.branch(id) });
  ok(await manager.get('/settings'));
  refused(await manager.patch('/settings', { locale: 'en' }, 2), 403, 'PERMISSION_DENIED');
});

test('TENANT-003 — create, read, change and archive a branch', async () => {
  const { id, owner } = await nursery({ status: 'PROVISIONING' });
  const location = { latitude: 29.960123, longitude: 31.250456 };
  const branch = ok(await owner.post('/branches', { ...BRANCH, location }), 201);
  assert.equal(branch.timezone, 'Africa/Cairo', 'from the tenant settings');
  assert.deepEqual(
    [branch.status, branch.closing_time, branch.location, branch.late_pickup_grace_minutes],
    ['ACTIVE', '16:30', location, 0],
  );
  assert.equal(ok(await owner.get('/organization')).status, 'ACTIVE', 'the first branch activates');
  assert.deepEqual(ok(await owner.get(`/branches/${branch.id}`)), branch);

  const path = `/branches/${branch.id}`;
  const moved = ok(await owner.patch(path, { location: null, closing_time: '17:00' }, 1));
  assert.deepEqual([moved.location, moved.closing_time, moved.version], [null, '17:00', 2]);
  refused(await owner.patch(path, { address: 'x' }, 1), 409, 'VERSION_CONFLICT');

  const archived = ok(await owner.post(`${path}/archive`, undefined, 2));
  assert.deepEqual([archived.status, archived.version], ['ARCHIVED', 3]);
  assert.equal(ok(await owner.post(`${path}/archive`, undefined, 3)).version, 3);
  refused(await owner.patch(path, { address: 'x' }, 3), 409, 'STATE_TRANSITION_INVALID');
  refused(
    await owner.post('/classrooms', { ...ROOM, branch_id: branch.id }),
    409,
    'STATE_TRANSITION_INVALID',
  );
  for (const action of ['BRANCH-CREATED', 'BRANCH-UPDATED', 'BRANCH-ARCHIVED', 'TENANT-ACTIVATED'])
    assert.equal((await kf.auditRows(id, action)).length, 1, action);
});

test('TENANT-003 AC1 — a branch with an active classroom cannot be archived', async () => {
  const { id, owner } = await nursery();
  const branch = await kf.branch(id);
  const room = await kf.classroom(id, branch);
  refused(await owner.post(`/branches/${branch}/archive`, undefined, 1), 422, 'BRANCH_NOT_EMPTY');
  ok(await owner.post(`/classrooms/${room}/archive`, undefined, 1));
  ok(await owner.post(`/branches/${branch}/archive`, undefined, 1));
});

test('archiving a branch and adding a classroom to it at once never both succeed', async () => {
  const { id, owner } = await nursery();
  for (let round = 0; round < 5; round += 1) {
    const branch = await kf.branch(id);
    const [archive, create] = await Promise.all([
      owner.post(`/branches/${branch}/archive`, undefined, 1),
      owner.post('/classrooms', { ...ROOM, branch_id: branch }),
    ]);
    assert.equal([archive.status, create.status].filter((s) => s < 300).length, 1);
  }
});

test('TENANT-003 AC2 — a manager of one branch gets 404 for the other', async () => {
  const { id, as } = await nursery();
  const [mine, other] = [await kf.branch(id), await kf.branch(id)];
  const manager = await as('BRANCH_MANAGER', { branchId: mine });
  ok(await manager.get(`/branches/${mine}`));
  for (const res of [
    await manager.get(`/branches/${other}`),
    await manager.patch(`/branches/${other}`, { address: 'x' }, 1),
    await manager.get('/branches/not-an-id'),
  ])
    refused(res, 404, 'RESOURCE_NOT_FOUND');
  assert.deepEqual(
    ok(await manager.get('/branches')).map((b) => b.id),
    [mine],
  );
  // Creating and archiving branches is the owner's.
  refused(await manager.post('/branches', BRANCH), 403, 'PERMISSION_DENIED');
  refused(await manager.post(`/branches/${mine}/archive`, undefined, 1), 403, 'PERMISSION_DENIED');
});

test('TENANT-004 AC1 — capacity 0 and a bad age range name the field', async () => {
  const { id, owner } = await nursery();
  const body = { ...ROOM, branch_id: await kf.branch(id) };
  const pointers = async (change) => {
    const res = await owner.post('/classrooms', { ...body, ...change });
    refused(res, 422, 'VALIDATION_FAILED');
    return res.body.errors.map((e) => e.pointer);
  };
  assert.deepEqual(await pointers({ capacity: 0 }), ['/capacity']);
  assert.deepEqual(await pointers({ age_range: { min_months: 36, max_months: 36 } }), [
    '/age_range/max_months',
  ]);
  assert.ok((await pointers({ name: { ar: 'فصل' } })).includes('/name/en'));
});

test('TENANT-004 AC2 — the roster is well formed, and each role sees its own', async () => {
  const { id, owner, as } = await nursery();
  const branch = await kf.branch(id);
  const room = ok(await owner.post('/classrooms', { ...ROOM, branch_id: branch }), 201);
  assert.equal(room.status, 'DRAFT');
  assert.equal(
    ok(await owner.patch(`/classrooms/${room.id}`, { status: 'ACTIVE' }, 1)).status,
    'ACTIVE',
  );
  const empty = {
    classroom_id: room.id,
    capacity: 12,
    staff: [],
    children: [],
    ratio: { children_present: 0, staff_assigned: 0 },
  };
  assert.deepEqual(ok(await owner.get(`/classrooms/${room.id}/roster`)), empty);

  const teacher = await as('TEACHER', { classroomId: room.id });
  const other = await kf.classroom(id, branch);
  assert.deepEqual(ok(await teacher.get(`/classrooms/${room.id}/roster`)).staff, [
    { user_id: teacher.user.id, display_name: 'Mona', role: 'TEACHER' },
  ]);
  refused(await teacher.get(`/classrooms/${other}/roster`), 404, 'RESOURCE_NOT_FOUND');
  assert.deepEqual(
    ok(await teacher.get('/classrooms')).map((c) => c.id),
    [room.id],
  );
  refused(
    await teacher.patch(`/classrooms/${room.id}`, { capacity: 1 }, 2),
    403,
    'PERMISSION_DENIED',
  );
  const parent = await as('PARENT');
  refused(await parent.get(`/classrooms/${room.id}`), 403, 'PERMISSION_DENIED');
});

test('a branch in the body or the filter must be the caller’s', async () => {
  const { id, owner, as } = await nursery();
  const [mine, other] = [await kf.branch(id), await kf.branch(id)];
  const victim = (await nursery()).id;
  const foreign = await kf.branch(victim);
  await kf.classroom(victim, foreign);
  const manager = await as('BRANCH_MANAGER', { branchId: mine });
  const create = (who, branch_id) => who.post('/classrooms', { ...ROOM, branch_id });
  ok(await create(manager, mine), 201);
  refused(await create(manager, other), 403, 'SCOPE_DENIED');
  for (const branch of [foreign, randomUUID()])
    refused(await create(owner, branch), 403, 'SCOPE_DENIED');
  assert.equal((await kf.auditRows(id, 'SEC-PERM-003')).length, 1, 'only for the foreign one');

  await kf.classroom(id, other);
  const list = async (who, branch) =>
    ok(await who.get(`/classrooms?filter[branch_id]=${branch}`)).length;
  assert.deepEqual(
    [await list(owner, other), await list(manager, other), await list(owner, foreign)],
    [1, 0, 0],
  );
});

test('lists page by cursor, and a cursor cannot be made or moved', async () => {
  const { id, owner } = await nursery();
  const ids = [];
  for (let i = 0; i < 5; i += 1) ids.push(await kf.branch(id));
  const seen = [];
  let cursor = '';
  let pages = 0;
  do {
    const { status, body } = await owner.get(`/branches?limit=2${cursor && `&cursor=${cursor}`}`);
    assert.equal(status, 200);
    assert.equal(body.meta.limit, 2);
    seen.push(...body.data.map((b) => b.id));
    cursor = body.meta.next_cursor;
    pages += 1;
  } while (cursor);
  assert.deepEqual(seen, ids);
  assert.equal(pages, 3);

  const { next_cursor: valid } = (await owner.get('/branches?limit=2')).body.meta;
  refused(await owner.get(`/classrooms?cursor=${valid}`), 400, 'REQUEST_MALFORMED');
  refused(await owner.get(`/branches?cursor=B${valid.slice(1)}`), 400, 'REQUEST_MALFORMED');
  refused(await owner.get('/branches?limit=101'), 422, 'VALIDATION_FAILED');
  refused(await owner.get('/branches?filter[status]=GONE'), 422, 'VALIDATION_FAILED');
  assert.equal(ok(await owner.get('/branches?filter[status]=ARCHIVED')).length, 0);
});

const subscribe = (tenantId, { plan = 'SMALL', overrides = null, endsAt = null } = {}) =>
  kf.sql(
    `INSERT INTO subscriptions (tenant_id, plan_id, starts_at, ends_at, limit_overrides, updated_at)
     SELECT $1, id, now() - interval '2 days', $3::timestamptz, $4, now()
       FROM subscription_plans WHERE code = $2::plan_code`,
    [tenantId, plan, endsAt, overrides],
  );
const within = (tenantId, key, total) =>
  kf.inTenant(tenantId, () => kf.app.get(PlanService).requireWithin(key, total));

test('TENANT-006 AC1 — the plan’s limits, with the tenant’s overrides on top', async () => {
  const { id, owner } = await nursery();
  await subscribe(id, { plan: 'MEDIUM', overrides: { max_children: 40 } });
  const { plan, limits, usage } = ok(await owner.get('/subscription'));
  assert.equal(plan, 'MEDIUM');
  assert.deepEqual(limits, { max_children: 40, storage_gb: null, ai_tokens_daily: null });
  assert.deepEqual(usage, { children: 0, storage_bytes: 0, ai_tokens_today: null });
  await within(id, 'max_children', 40);
  await assert.rejects(within(id, 'max_children', 41), { code: 'SUBSCRIPTION_LIMIT_REACHED' });
  await within(id, 'storage_gb', 10_000);
});

test('TENANT-006 AC2 — without a running subscription nothing is allowed', async () => {
  const none = await nursery();
  const ended = await nursery();
  await subscribe(ended.id, { endsAt: new Date(Date.now() - 86_400_000) });
  for (const { id, owner } of [none, ended]) {
    refused(await owner.get('/subscription'), 404, 'RESOURCE_NOT_FOUND');
    await assert.rejects(within(id, 'max_children', 1), {
      code: 'SUBSCRIPTION_LIMIT_REACHED',
      status: 402,
    });
  }
});

test('TENANT-007 — a tenant’s own flag wins, and a change shows within the cache time', async () => {
  const [a, b] = [await nursery(), await nursery()];
  const flag = uniq('flag').toLowerCase();
  const set = (tenantId, isEnabled) =>
    kf.sql(
      `INSERT INTO feature_flags (key, tenant_id, is_enabled, updated_at) VALUES ($1, $2, $3, now())
       ON CONFLICT (key, tenant_id) DO UPDATE SET is_enabled = EXCLUDED.is_enabled`,
      [flag, tenantId, isEnabled],
    );
  await set(null, false);
  await set(a.id, true);
  const flags = kf.app.get(FeatureFlags);
  flags.ttlMs = 300;
  assert.equal(ok(await a.owner.get('/feature-flags'))[flag], true);
  assert.equal(ok(await b.owner.get('/feature-flags'))[flag], false);

  await set(a.id, false);
  assert.equal(await flags.isEnabled(a.id, flag), true, 'still cached');
  await delay(350);
  assert.equal(await flags.isEnabled(a.id, flag), false);
  await set(a.id, true);
  flags.invalidate(a.id);
  assert.equal(await flags.isEnabled(a.id, flag), true);
  assert.equal(await flags.isEnabled(a.id, 'toString'), false);
});
