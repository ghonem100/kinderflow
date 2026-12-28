/**
 * KF-S1-AUTH-007, KF-S1-AUTH-008, KF-S1-IAM-005, KF-S1-IAM-006 — invitations, staff
 * accounts, roles and sessions over HTTP. NEEDS POSTGRESQL, REDIS AND MAILPIT.
 *
 * Run: pnpm --filter @kf/api test:auth
 */
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { randomUUID } from 'node:crypto';

import { MailWorkerModule } from '../dist/shared-kernel/mail/mail.module.js';
import { uniq } from './isolation/coverage.mjs';
import { AuthFixtureModule, authHarness } from './support/auth-harness.mjs';

const PASSWORD = 'zt4Wnp8yQa';
const kf = authHarness();
before(() => kf.start([AuthFixtureModule, MailWorkerModule]));
after(() => kf.stop());
beforeEach(() => kf.clearRateLimits());

const client = (user, jar) => {
  const call = (method) => (path, body, version) =>
    kf.request(method, path, {
      token: jar.access,
      body,
      headers: version === undefined ? {} : { 'if-match': `"${version}"` },
    });
  return {
    user,
    jar,
    get: call('GET'),
    post: call('POST'),
    patch: call('PATCH'),
    delete: call('DELETE'),
  };
};
async function nursery() {
  const { id, slug } = await kf.tenant();
  await kf.settings(id);
  const branch = await kf.branch(id);
  const other = await kf.branch(id);
  const room = await kf.classroom(id, branch);
  const as = async (role, scope) => {
    const user = await kf.user({ tenantId: id, role: null });
    await kf.grant(user, role, scope);
    return client(user, await kf.signIn(user));
  };
  return {
    id,
    slug,
    branch,
    other,
    room,
    as,
    owner: await as('OWNER'),
    manager: await as('BRANCH_MANAGER', { branchId: branch }),
  };
}
const refused = (res, status, code) => {
  assert.equal(res.status, status, JSON.stringify(res.body));
  assert.equal(res.body.code, code);
};
const ok = (res, status = 200) => {
  assert.equal(res.status, status, JSON.stringify(res.body));
  return res.body?.data;
};
const person = (over) => ({
  email: `${uniq('staff').toLowerCase()}@example.test`,
  display_name: 'Sara',
  ...over,
});
const linkFor = async (email, count = 1) => {
  const [mail] = await kf.mail(email, count);
  return /\/accept-invite#token=(\S+)/.exec(mail.Text)[1];
};
const accept = (token, over) =>
  kf.post('/auth/invitations/accept', { body: { token, password: PASSWORD, ...over } });

test('AUTH-008 — an invited teacher activates the account and has the role that was chosen', async () => {
  const { id, slug, room, manager } = await nursery();
  const body = person({ role: 'TEACHER', classroom_id: room });
  const invited = ok(await manager.post('/users/invite', body), 201);
  assert.deepEqual([invited.status, invited.email], ['INVITED', body.email]);
  const days = (new Date(invited.invitation_expires_at) - Date.now()) / 86_400_000;
  assert.ok(days > 6.9 && days <= 7);
  assert.equal(
    (await kf.post('/auth/login', { body: { email: body.email, password: PASSWORD } })).status,
    401,
  );

  const token = await linkFor(body.email);
  // AC2: the token names nobody's role, and a changed one is not a token any more.
  const claims = JSON.parse(Buffer.from(token.split('.')[1], 'base64url'));
  assert.deepEqual(Object.keys(claims).sort(), ['exp', 'iat', 'nonce', 'sub', 'tid']);
  const forged = Buffer.from(JSON.stringify({ ...claims, role: 'OWNER' })).toString('base64url');
  refused(await accept(token.replace(token.split('.')[1], forged)), 401, 'AUTH_INVITE_EXPIRED');
  refused(await accept(token, { password: 'password123' }), 422, 'VALIDATION_FAILED');

  const session = await accept(token, { display_name: 'سارة' });
  assert.ok(session.jar.refresh);
  // AC3
  const me = ok(await kf.get('/auth/me', { token: ok(session).access_token }));
  assert.deepEqual([me.display_name, me.tenant.slug], ['سارة', slug]);
  assert.deepEqual(me.roles, [
    { role: 'TEACHER', scope: 'classroom', branch_id: null, classroom_id: room },
  ]);
  // AC1
  refused(await accept(token), 401, 'AUTH_INVITE_EXPIRED');
  ok(await kf.post('/auth/login', { body: { email: body.email, password: PASSWORD } }));

  const [granted] = await kf.auditRows(id, 'SEC-PERM-001');
  assert.equal(granted.actor_id, manager.user.id);
  assert.equal(granted.diff.role.after, 'TEACHER');
  assert.equal((await kf.auditRows(id, 'USER-ACTIVATED'))[0].actor_id, invited.id);
});

test('an invitation can be made again, and only the newest link works', async () => {
  const { room, branch, manager, owner } = await nursery();
  const body = person({ role: 'TEACHER', classroom_id: room });
  const first = ok(await manager.post('/users/invite', body), 201);
  const old = await linkFor(body.email);
  const again = person({ email: body.email, role: 'RECEPTIONIST', branch_id: branch });
  const second = ok(await manager.post('/users/invite', again), 201);
  assert.equal(second.id, first.id);
  assert.deepEqual(
    second.roles.map((r) => r.role),
    ['RECEPTIONIST'],
  );
  const fresh = await linkFor(body.email, 2);
  refused(await accept(old), 401, 'AUTH_INVITE_EXPIRED');
  ok(await accept(fresh));
  refused(await owner.post('/users/invite', again), 409, 'DUPLICATE_RESOURCE');

  // Expired, and a closed account.
  const late = person({ role: 'OWNER' });
  const user = ok(await owner.post('/users/invite', late), 201);
  const link = await linkFor(late.email);
  await kf.sql(`UPDATE users SET invite_expires_at = now() - interval '1 second' WHERE id = $1`, [
    user.id,
  ]);
  refused(await accept(link), 401, 'AUTH_INVITE_EXPIRED');
});

test('IAM-005 AC1 — a branch manager invites only below, and only at their branch', async () => {
  const { id, branch, other, room, manager, owner } = await nursery();
  const invite = (who, over) => who.post('/users/invite', person(over));
  refused(await invite(manager, { role: 'OWNER' }), 403, 'PERMISSION_DENIED');
  refused(await invite(manager, { role: 'ACCOUNTANT' }), 403, 'PERMISSION_DENIED');
  refused(
    await invite(manager, { role: 'BRANCH_MANAGER', branch_id: branch }),
    403,
    'PERMISSION_DENIED',
  );
  refused(await invite(manager, { role: 'RECEPTIONIST', branch_id: other }), 403, 'SCOPE_DENIED');
  const away = await kf.classroom(id, other);
  refused(await invite(manager, { role: 'TEACHER', classroom_id: away }), 403, 'SCOPE_DENIED');
  ok(await invite(owner, { role: 'BRANCH_MANAGER', branch_id: other }), 201);

  const foreign = (await nursery()).room;
  refused(await invite(owner, { role: 'TEACHER', classroom_id: foreign }), 403, 'SCOPE_DENIED');
  refused(
    await invite(owner, { role: 'TEACHER', classroom_id: randomUUID() }),
    403,
    'SCOPE_DENIED',
  );
  assert.equal((await kf.auditRows(id, 'SEC-PERM-003')).length, 1);

  await kf.sql(`UPDATE classrooms SET status = 'ARCHIVED' WHERE id = $1`, [room]);
  refused(
    await invite(owner, { role: 'TEACHER', classroom_id: room }),
    409,
    'STATE_TRANSITION_INVALID',
  );
});

test('everyone sees the people they work with, and themselves', async () => {
  const { id, branch, other, room, owner, manager, as } = await nursery();
  const teacher = await as('TEACHER', { classroomId: room });
  const clerk = await as('RECEPTIONIST', { branchId: other });
  const accountant = await as('ACCOUNTANT');
  const parent = await as('PARENT');
  const names = { owner, manager, teacher, clerk, accountant, parent };
  const seen = async (who) => {
    const ids = ok(await who.get('/users')).map((u) => u.id);
    return Object.keys(names).filter((name) => ids.includes(names[name].user.id));
  };
  assert.deepEqual(await seen(owner), ['owner', 'manager', 'teacher', 'clerk', 'accountant']);
  assert.deepEqual(await seen(manager), ['manager', 'teacher']);
  assert.deepEqual(await seen(teacher), ['teacher']);
  assert.deepEqual(await seen(accountant), ['accountant'], 'tenant-wide, but not for staff');

  ok(await teacher.get(`/users/${teacher.user.id}`));
  refused(await teacher.get(`/users/${owner.user.id}`), 404, 'RESOURCE_NOT_FOUND');
  refused(await manager.get(`/users/${clerk.user.id}`), 404, 'RESOURCE_NOT_FOUND');
  assert.equal((await kf.auditRows(id, 'SEC-PERM-003')).length, 0);

  const update = (who, target, body = { display_name: 'New' }) =>
    who.patch(`/users/${target.user.id}`, body, 1);
  assert.equal(ok(await update(manager, teacher)).display_name, 'New');
  refused(await update(manager, teacher), 409, 'VERSION_CONFLICT');
  ok(await update(manager, manager));
  const peer = await as('BRANCH_MANAGER', { branchId: branch });
  refused(await update(manager, peer), 403, 'PERMISSION_DENIED');
  refused(await update(teacher, teacher), 403, 'PERMISSION_DENIED');
});

test('IAM-005 AC2, AC3 — deactivation ends the sessions, and reactivation does not bring them back', async () => {
  const { id, room, owner, manager, as } = await nursery();
  const teacher = await as('TEACHER', { classroomId: room });
  const path = `/users/${teacher.user.id}`;
  ok(await teacher.get('/auth/me'));
  refused(await manager.post(`${path}/deactivate`), 403, 'PERMISSION_DENIED');
  assert.equal(ok(await owner.post(`${path}/deactivate`)).status, 'DEACTIVATED');
  refused(await teacher.get('/auth/me'), 401, 'AUTH_SESSION_REVOKED');
  refused(await kf.post('/auth/refresh', { jar: teacher.jar }), 401, 'AUTH_SESSION_REVOKED');
  ok(await owner.post(`${path}/deactivate`));

  assert.equal(ok(await owner.post(`${path}/reactivate`)).status, 'ACTIVE');
  refused(await teacher.get('/auth/me'), 401, 'AUTH_SESSION_REVOKED');
  for (const action of ['SEC-SESS-001', 'USER-DEACTIVATED', 'USER-REACTIVATED'])
    assert.equal((await kf.auditRows(id, action)).length, 1, action);

  // An invitation dies with the account.
  const body = person({ role: 'OWNER' });
  const invited = ok(await owner.post('/users/invite', body), 201);
  const link = await linkFor(body.email);
  ok(await owner.post(`/users/${invited.id}/deactivate`));
  const back = ok(await owner.post(`/users/${invited.id}/reactivate`));
  assert.deepEqual([back.status, back.invitation_expires_at], ['INVITED', null]);
  refused(await accept(link), 401, 'AUTH_INVITE_EXPIRED');
});

test('a nursery keeps an owner, even when two owners remove each other at once', async () => {
  const { owner, as } = await nursery();
  const self = `/users/${owner.user.id}`;
  refused(await owner.post(`${self}/deactivate`), 409, 'STATE_TRANSITION_INVALID');
  const [{ id: role }] = ok(await owner.get(self)).roles;
  refused(await owner.delete(`${self}/roles/${role}`), 409, 'STATE_TRANSITION_INVALID');

  const second = await as('OWNER');
  const results = await Promise.all([
    owner.post(`/users/${second.user.id}/deactivate`),
    second.post(`${self}/deactivate`),
  ]);
  // The loser is refused by the rule, or by its own session having just ended.
  assert.equal(
    results.filter((r) => r.status === 200).length,
    1,
    JSON.stringify(results.map((r) => r.body)),
  );
});

test('IAM-006 — roles are checked, recorded, and end the tokens that lack them', async () => {
  const { id, branch, room, owner, manager, as } = await nursery();
  const teacher = await as('TEACHER', { classroomId: room });
  const path = `/users/${teacher.user.id}/roles`;
  // AC1
  const wrong = await owner.post(path, { role: 'TEACHER', branch_id: branch });
  refused(wrong, 422, 'VALIDATION_FAILED');
  assert.deepEqual(
    wrong.body.errors.map((e) => [e.pointer, e.code]),
    [
      ['/branch_id', 'roleScope'],
      ['/classroom_id', 'roleScope'],
    ],
  );
  refused(await owner.post(path, { role: 'OWNER', branch_id: branch }), 422, 'VALIDATION_FAILED');
  refused(await owner.post(path, { role: 'SUPER_ADMIN' }), 422, 'VALIDATION_FAILED');
  refused(await manager.post(path, { role: 'OWNER' }), 403, 'PERMISSION_DENIED');

  // AC2
  const granted = ok(await manager.post(path, { role: 'RECEPTIONIST', branch_id: branch }), 201);
  refused(await teacher.get('/auth/me'), 401, 'AUTH_TOKEN_INVALID');
  const next = await kf.post('/auth/refresh', { jar: teacher.jar });
  const token = ok(next).access_token;
  assert.deepEqual(
    ok(await kf.get('/auth/me', { token })).roles.map((r) => r.role),
    ['TEACHER', 'RECEPTIONIST'],
  );
  refused(
    await manager.post(path, { role: 'RECEPTIONIST', branch_id: branch }),
    409,
    'DUPLICATE_RESOURCE',
  );
  // RBAC §3 gives a branch manager no D on role assignments.
  refused(await manager.delete(`${path}/${granted.id}`), 403, 'PERMISSION_DENIED');
  assert.equal((await owner.delete(`${path}/${granted.id}`)).status, 204);
  refused(await kf.get('/auth/me', { token }), 401, 'AUTH_TOKEN_INVALID');
  refused(await owner.delete(`${path}/${granted.id}`), 404, 'RESOURCE_NOT_FOUND');

  // AC3
  const events = await kf.auditRows(id, 'SEC-PERM-001');
  assert.deepEqual(
    events.map((e) => [e.diff.role.before, e.diff.role.after]),
    [
      [null, 'RECEPTIONIST'],
      ['RECEPTIONIST', null],
    ],
  );
  assert.ok(events.every((e) => e.branch_id === branch));
});

test('a manager cannot place their teacher at another branch', async () => {
  const { id, other, room, manager, as } = await nursery();
  const teacher = await as('TEACHER', { classroomId: room });
  const away = await kf.classroom(id, other);
  const path = `/users/${teacher.user.id}/roles`;
  refused(await manager.post(path, { role: 'TEACHER', classroom_id: away }), 403, 'SCOPE_DENIED');
});

test('AUTH-007 — people see and end their own sessions, and managers those of their staff', async () => {
  const { id, room, owner, manager, as } = await nursery();
  const teacher = await as('TEACHER', { classroomId: room });
  const phone = await kf.signIn(teacher.user);
  const path = `/users/${teacher.user.id}/sessions`;
  const sessions = ok(await teacher.get(path));
  assert.deepEqual(
    sessions.map((s) => [s.id, s.current]),
    [
      [phone.sessionId, false],
      [teacher.jar.sessionId, true],
    ],
  );
  assert.equal((await teacher.delete(`${path}/${phone.sessionId}`)).status, 204);
  refused(await kf.get('/auth/me', { token: phone.access }), 401, 'AUTH_SESSION_REVOKED');
  assert.equal(ok(await manager.get(path)).length, 1);

  refused(await teacher.get(`/users/${owner.user.id}/sessions`), 404, 'RESOURCE_NOT_FOUND');
  // A session of somebody else under one's own name.
  refused(await teacher.delete(`${path}/${owner.jar.sessionId}`), 404, 'RESOURCE_NOT_FOUND');
  ok(await owner.get('/auth/me'));

  assert.equal((await manager.delete(`${path}/${teacher.jar.sessionId}`)).status, 204);
  refused(await teacher.get('/auth/me'), 401, 'AUTH_SESSION_REVOKED');
  assert.equal((await kf.auditRows(id, 'SEC-SESS-001')).length, 2);

  const staff = await kf.user({ tenantId: null, role: 'SUPER_ADMIN' });
  const own = client(staff, await kf.signIn(staff));
  assert.equal(ok(await own.get(`/users/${staff.id}/sessions`)).length, 1);
});

test('GET /roles says what each role may do and which ones the caller may give', async () => {
  const { owner, manager, as, room } = await nursery();
  const roles = ok(await manager.get('/roles'));
  assert.deepEqual(
    roles.filter((r) => r.assignable).map((r) => r.role),
    ['RECEPTIONIST', 'TEACHER'],
  );
  assert.ok(ok(await owner.get('/roles')).every((r) => r.assignable));
  assert.ok(roles.find((r) => r.role === 'OWNER').permissions.includes('user:delete'));
  const teacher = await as('TEACHER', { classroomId: room });
  refused(await teacher.get('/roles'), 403, 'PERMISSION_DENIED');
});

test('two invitations of one address at once make one account', async () => {
  const { owner } = await nursery();
  const body = person({ role: 'OWNER' });
  const results = await Promise.all([0, 1].map(() => owner.post('/users/invite', body)));
  assert.deepEqual(results.map((r) => r.status).sort(), [201, 409]);
});
