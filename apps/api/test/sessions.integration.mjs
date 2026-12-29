/**
 * KF-S1-AUTH-005 / KF-S1-AUTH-006 — sessions. NEEDS POSTGRESQL AND REDIS.
 *
 * The real app over HTTP, on a scratch database built by the migration chain.
 *
 * Run: pnpm --filter @kf/api test:auth
 */
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { decodeJwt } from 'jose';

import { SessionService } from '../dist/modules/iam/application/session.service.js';
import { TokenService } from '../dist/modules/iam/application/token.service.js';
import { AuthFixtureModule, authHarness } from './support/auth-harness.mjs';

const kf = authHarness();
before(() => kf.start([AuthFixtureModule]));
after(() => kf.stop());
beforeEach(() => kf.clearRateLimits());

const refresh = (jar, options) => kf.post('/auth/refresh', { jar, ...options });
const me = (token) => kf.get('/fixture/whoami', { token });
const sessions = () => kf.app.get(SessionService);

test('AUTH-005 — a refresh rotates the token, slides the session and is audited', async () => {
  const user = await kf.user({ role: 'TEACHER' });
  const jar = await kf.signIn(user);
  const res = await refresh(jar);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.headers.get('cache-control'), 'no-store');
  assert.deepEqual(Object.keys(res.body.data).sort(), ['access_token', 'expires_in', 'token_type']);
  assert.equal(res.body.data.expires_in, 900);

  const [cookie] = res.headers.getSetCookie().filter((c) => c.startsWith('kf_refresh='));
  for (const attribute of ['HttpOnly', 'Secure', 'SameSite=Strict', 'Path=/api/v1/auth/refresh'])
    assert.ok(cookie.split('; ').includes(attribute), attribute);

  const before = decodeJwt(jar.refresh);
  const after = decodeJwt(res.jar.refresh);
  assert.equal(after.jti, before.jti);
  assert.equal(after.gen, before.gen + 1);
  assert.equal(decodeJwt(res.body.data.access_token).tid, user.tenantId);
  assert.equal((await me(res.body.data.access_token)).status, 200);

  const [row] = await kf.auditRows(user.tenantId, 'SEC-TOKEN-001');
  assert.equal(row.entity_id, before.jti);
  assert.equal(row.actor_id, user.id);
});

test('AUTH-005 AC1 — reusing a rotated token ends the session everywhere and is recorded', async () => {
  const user = await kf.user();
  const other = await kf.signIn(user);
  const stolen = await kf.signIn(user);
  const current = await refresh(stolen);
  await kf.age(stolen, '1 minute'); // past the grace period for a race

  const reuse = await refresh(stolen);
  assert.equal(reuse.status, 401);
  assert.equal(reuse.body.code, 'AUTH_TOKEN_REUSED');
  assert.match(reuse.headers.getSetCookie().join(), /kf_refresh=;/);

  assert.equal((await me(current.body.data.access_token)).body.code, 'AUTH_SESSION_REVOKED');
  assert.equal((await refresh(current.jar)).body.code, 'AUTH_SESSION_REVOKED');
  assert.equal((await kf.auditRows(user.tenantId, 'SEC-TOKEN-002')).length, 1);
  assert.ok(kf.logs.lines.some((l) => l.security_event === 'SEC-TOKEN-002'));
  // Another device is another family.
  assert.equal((await refresh(other)).status, 200);
});

test('AUTH-005 AC2 — of simultaneous refreshes one wins; the rest retry with its cookie', async () => {
  const jar = await kf.signIn(await kf.user());
  const results = await Promise.all(Array.from({ length: 5 }, () => refresh(jar)));
  const won = results.filter((r) => r.status === 200);
  assert.equal(won.length, 1);
  for (const lost of results.filter((r) => r.status !== 200)) {
    assert.equal(lost.status, 409);
    assert.equal(lost.body.code, 'VERSION_CONFLICT');
    assert.deepEqual(lost.headers.getSetCookie(), []);
  }
  assert.equal((await refresh(won[0].jar)).status, 200);
});

test('a refresh needs the cookie, a genuine token and the CSRF header', async () => {
  const jar = await kf.signIn(await kf.user());
  assert.equal((await refresh({})).body.code, 'AUTH_REQUIRED');
  assert.equal((await refresh({ ...jar, refresh: 'x.y.z' })).body.code, 'AUTH_TOKEN_INVALID');
  for (const csrf of ['', 'f'.repeat(64)]) {
    const res = await refresh({ ...jar, csrf });
    assert.equal(res.status, 403);
    assert.equal(res.body.code, 'PERMISSION_DENIED');
  }
  assert.equal((await refresh(jar)).status, 200, 'the refusals did not spend the token');
});

test('an admin session ends 12 hours after sign-in, however often it is refreshed', async () => {
  const lifetimes = {};
  for (const role of ['OWNER', 'TEACHER']) {
    const jar = await kf.signIn(await kf.user({ role }));
    await kf.age(jar, '11 hours 55 minutes');
    const res = await refresh(jar);
    assert.equal(res.status, 200);
    lifetimes[role] = res.body.data.expires_in;
    if (role === 'OWNER') {
      assert.ok(decodeJwt(res.jar.refresh).exp * 1000 - Date.now() <= 300_000);
      await kf.age(jar, '1 hour');
      assert.equal((await refresh(res.jar)).body.code, 'AUTH_TOKEN_EXPIRED');
    }
  }
  assert.ok(lifetimes.OWNER <= 300, 'the access token does not outlive the session');
  assert.equal(lifetimes.TEACHER, 900);
});

test('AUTH-006 AC1 — a revoked session is refused on the next request', async () => {
  const user = await kf.user();
  const jar = await kf.signIn(user);
  assert.equal((await me(jar.access)).status, 200);
  const { jti } = decodeJwt(jar.access);
  assert.equal(await kf.inTenant(user.tenantId, () => sessions().revoke(jti, 'LOGOUT')), true);
  assert.equal((await me(jar.access)).body.code, 'AUTH_SESSION_REVOKED');
  assert.equal((await refresh(jar)).body.code, 'AUTH_SESSION_REVOKED');
  assert.equal(await kf.inTenant(user.tenantId, () => sessions().revoke(jti, 'LOGOUT')), false);
});

test('AUTH-006 AC2 — revoking a user ends all their sessions and nobody else’s', async () => {
  const user = await kf.user();
  const colleague = await kf.user({ tenantId: user.tenantId });
  const mine = [await kf.signIn(user), await kf.signIn(user)];
  const theirs = await kf.signIn(colleague);
  const ended = await kf.inTenant(user.tenantId, () =>
    sessions().revokeUser(user.id, 'USER_DEACTIVATED'),
  );
  assert.equal(ended, 2);
  for (const jar of mine) assert.equal((await me(jar.access)).body.code, 'AUTH_SESSION_REVOKED');
  assert.equal((await me(theirs.access)).status, 200);
});

test('AUTH-006 AC3 — suspending a tenant ends every session of that tenant only', async () => {
  const user = await kf.user();
  const colleague = await kf.user({ tenantId: user.tenantId });
  const outsider = await kf.user();
  const jars = [await kf.signIn(user), await kf.signIn(colleague)];
  const outside = await kf.signIn(outsider);
  await kf.inTenant(user.tenantId, () => sessions().revokeTenant('TENANT_SUSPENDED'));
  for (const jar of jars) assert.equal((await me(jar.access)).body.code, 'AUTH_SESSION_REVOKED');
  assert.equal((await me(outside.access)).status, 200);
});

test('a session cannot be refreshed once its user or its tenant is closed', async () => {
  const user = await kf.user();
  const jar = await kf.signIn(user);
  await kf.sql(`UPDATE organizations SET status = 'SUSPENDED' WHERE id = $1`, [user.tenantId]);
  const suspended = await refresh(jar);
  assert.equal(suspended.status, 403);
  assert.equal(suspended.body.code, 'TENANT_SUSPENDED');
  await kf.sql(`UPDATE organizations SET status = 'PAST_DUE' WHERE id = $1`, [user.tenantId]);
  const res = await refresh(jar);
  assert.equal(res.status, 200, 'late payment does not lock a nursery out');
  await kf.sql(`UPDATE users SET status = 'DEACTIVATED' WHERE id = $1`, [user.id]);
  assert.equal((await refresh(res.jar)).body.code, 'AUTH_SESSION_REVOKED');
});

test('AUTH-004 AC1 — a role change makes the token stale at once; a refresh carries the new role', async () => {
  const user = await kf.user({ role: 'TEACHER' });
  const jar = await kf.signIn(user);
  assert.deepEqual((await me(jar.access)).body.data.roles, ['TEACHER']);

  await kf.grant(user, 'ACCOUNTANT');
  await kf.inTenant(user.tenantId, () => sessions().permissionsChanged(user.id));
  const stale = await me(jar.access);
  assert.equal(stale.status, 401);
  assert.equal(stale.body.code, 'AUTH_TOKEN_INVALID');

  const renewed = await me((await refresh(jar)).body.data.access_token);
  assert.deepEqual(renewed.body.data.roles.sort(), ['ACCOUNTANT', 'TEACHER']);
  assert.ok(renewed.body.data.permissions.includes('invoice:read'));
});

test('losing Redis’s data costs one refresh, not the session', async () => {
  const jar = await kf.signIn(await kf.user());
  await kf.forgetSessions();
  assert.equal((await me(jar.access)).body.code, 'AUTH_SESSION_REVOKED');
  const res = await refresh(jar);
  assert.equal((await me(res.body.data.access_token)).status, 200);
});

test('platform staff refresh on the platform plane', async () => {
  const user = await kf.user({ tenantId: null, role: 'SUPER_ADMIN' });
  const res = await refresh(await kf.signIn(user));
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const claims = decodeJwt(res.body.data.access_token);
  assert.equal(claims.tid, null);
  assert.deepEqual(claims.scp, [{ level: 'platform' }]);
  assert.equal((await kf.auditRows(null, 'SEC-TOKEN-001')).length, 1);
});

test('a refresh token for a session that never existed is refused', async () => {
  const { id, tenantId } = await kf.user();
  const token = await kf.app
    .get(TokenService)
    .issue('refresh', { sub: id, tid: tenantId, jti: randomUUID(), gen: 1 }, 60);
  const csrf = kf.csrfFor(decodeJwt(token).jti);
  assert.equal((await refresh({ refresh: token, csrf })).body.code, 'AUTH_TOKEN_INVALID');
});

test('RL-A — the eleventh request in a minute is refused, per client address', async () => {
  const from = (ip) => refresh({}, { headers: { 'x-forwarded-for': ip } });
  const first = await from('203.0.113.7');
  assert.equal(first.headers.get('ratelimit-limit'), '10');
  assert.equal(first.headers.get('ratelimit-remaining'), '9');
  for (let i = 0; i < 9; i += 1) assert.equal((await from('203.0.113.7')).status, 401);
  const refused = await from('203.0.113.7');
  assert.equal(refused.status, 429);
  assert.equal(refused.body.code, 'RATE_LIMITED');
  const wait = Number(refused.headers.get('retry-after'));
  assert.ok(wait >= 1 && wait <= 60, `${wait}`);
  assert.equal((await from('2001:db8::1')).status, 401, 'another address has its own count');
});
