/**
 * KF-S1-AUTH-003, KF-S1-IAM-004 — sign-in, sign-out, who am I. NEEDS POSTGRESQL
 * AND REDIS. The real app over HTTP.
 *
 * Run: pnpm --filter @kf/api test:auth
 */
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

import { hash } from '@node-rs/argon2';
import { decodeJwt } from 'jose';

import { ARGON2_PARAMS } from '../dist/modules/iam/application/password.service.js';
import { uniq } from './isolation/coverage.mjs';
import { authHarness } from './support/auth-harness.mjs';

const PASSWORD = 'kd8Rmq2vTz';
const kf = authHarness();
let passwordHash;
before(async () => {
  passwordHash = await hash(PASSWORD, ARGON2_PARAMS);
  await kf.start();
});
after(() => kf.stop());
beforeEach(() => kf.clearRateLimits());

/** Not an owner, who needs a second step (second-factor.integration.mjs). */
const member = (options = {}) => kf.user({ passwordHash, role: 'ACCOUNTANT', ...options });
const login = (email, password = PASSWORD, tenant, options = {}) =>
  kf.post('/auth/login', { body: { email, password, ...(tenant ? { tenant } : {}) }, ...options });
/** What a client can see of an answer, without what differs between any two. */
const visible = ({ status, body, headers }) => ({
  status,
  body: { ...body, trace_id: undefined },
  headers: [...headers.keys()].sort(),
});

test('AC1 — valid credentials give a token for the user’s tenant and the refresh cookie', async () => {
  const user = await member({ role: 'TEACHER' });
  const res = await login(user.email.toUpperCase(), PASSWORD, undefined, {
    headers: { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0) Chrome/140.0 Safari/537.36' },
  });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const claims = decodeJwt(res.body.data.access_token);
  assert.equal(claims.sub, user.id);
  assert.equal(claims.tid, user.tenantId);
  assert.deepEqual(claims.rls, ['TEACHER']);
  assert.ok(!JSON.stringify(res.body).includes(res.jar.refresh));

  assert.equal((await kf.post('/auth/refresh', { jar: res.jar })).status, 200);
  const [family] = await kf.sql('SELECT * FROM refresh_token_families WHERE id = $1', [claims.jti]);
  assert.equal(family.device_label, 'Chrome, Windows');
  assert.equal(family.ip, '127.0.0.1');
  const [row] = await kf.auditRows(user.tenantId, 'SEC-AUTH-001');
  assert.equal(row.actor_id, user.id);
  const [{ last_login_at }] = await kf.sql('SELECT last_login_at FROM users WHERE id = $1', [
    user.id,
  ]);
  assert.ok(last_login_at);
});

test('no answer says whether an account exists', async () => {
  const user = await member();
  const invited = await kf.user({ status: 'INVITED' });
  const twin = await member();
  await member({ email: twin.email }); // the same address at another nursery
  const wrong = visible(await login(user.email, 'wrong password'));
  assert.equal(wrong.body.code, 'AUTH_INVALID_CREDENTIALS');
  for (const [name, res] of Object.entries({
    unknown: await login('nobody@example.test'),
    invited: await login(invited.email),
    ambiguous: await login(twin.email),
    'wrong nursery': await login(user.email, PASSWORD, 'some-other-nursery'),
  }))
    assert.deepEqual(visible(res), wrong, name);
});

test('the slug picks the account when an address has several', async () => {
  const email = `${uniq('twin')}@example.test`;
  for (let i = 0; i < 2; i += 1) {
    const tenant = await kf.tenant();
    await member({ tenantId: tenant.id, email });
    const res = await login(email, PASSWORD, tenant.slug);
    assert.equal(res.status, 200);
    assert.equal(decodeJwt(res.body.data.access_token).tid, tenant.id);
  }
});

test('AC2 — the fifth failure locks the address, with or without an account', async () => {
  const user = await member();
  const seen = {};
  for (const email of [user.email, `${uniq('ghost')}@example.test`]) {
    const answers = [];
    for (let i = 0; i < 5; i += 1) answers.push(await login(email, 'wrong password'));
    answers.push(await login(email)); // the right password, too late
    await kf.clearRateLimits();
    seen[email] = answers.map(visible);
    assert.deepEqual(
      answers.map((a) => a.body.code),
      [...Array(4).fill('AUTH_INVALID_CREDENTIALS'), ...Array(2).fill('AUTH_ACCOUNT_LOCKED')],
    );
  }
  const [known, unknown] = Object.values(seen);
  // The rate-limit count differs by nothing but its number.
  assert.deepEqual(known, unknown);
  const events = await kf.auditRows(user.tenantId, 'SEC-AUTH-004');
  assert.equal(events.length, 1);
  assert.equal(events[0].entity_id, user.id);
  assert.equal((await kf.auditRows(user.tenantId, 'SEC-AUTH-002')).length, 5);
});

test('each failed sign-in is a line that alerts can count by where it came from', async () => {
  const user = await member();
  const from = (ip) => ({ headers: { 'x-forwarded-for': ip } });
  const start = kf.logs.lines.length;
  for (let i = 0; i < 6; i += 1)
    await login(user.email, 'wrong password', undefined, from('198.51.100.77'));
  await login(`${uniq('ghost')}@example.test`, 'wrong password', undefined, from('198.51.100.78'));
  await login((await member()).email, PASSWORD, undefined, from('198.51.100.79'));

  const lines = kf.logs.lines
    .slice(start)
    .filter(({ security_event: event }) => event === 'SEC-AUTH-002');
  assert.deepEqual(
    lines.map(({ reason }) => reason),
    [...Array(5).fill('password'), 'locked', 'password'],
  );
  const places = lines.map(({ from: place }) => place);
  assert.match(places[0], /^[0-9a-f]{16}$/);
  assert.equal(new Set(places.slice(0, 6)).size, 1);
  assert.notEqual(places[6], places[0]);
  assert.doesNotMatch(JSON.stringify(lines), /198\.51\.100|@example/);
});

test('parallel guesses get no more than five tries, and a success starts over', async () => {
  const user = await member();
  const from = (i) => ({ headers: { 'x-forwarded-for': `198.51.100.${i}` } });
  const burst = await Promise.all(
    Array.from({ length: 20 }, (_, i) => login(user.email, `guess ${i}`, undefined, from(i))),
  );
  assert.ok(burst.every((r) => r.status !== 200));
  const checked = await kf.auditRows(user.tenantId, 'SEC-AUTH-002');
  assert.ok(checked.length <= 5, `${checked.length} guesses reached the password check`);

  const other = await member();
  for (let round = 0; round < 2; round += 1) {
    for (let i = 0; i < 4; i += 1) await login(other.email, 'typo', undefined, from(round));
    assert.equal((await login(other.email, PASSWORD, undefined, from(round))).status, 200);
  }
});

test('AC3 — a suspended nursery’s user is told so, and gets no token', async () => {
  const { id: tenantId } = await kf.tenant({ status: 'SUSPENDED' });
  const user = await member({ tenantId });
  const res = await login(user.email);
  assert.equal(res.status, 403);
  assert.equal(res.body.code, 'TENANT_SUSPENDED');
  assert.deepEqual(res.headers.getSetCookie(), []);
  assert.deepEqual(
    await kf.sql('SELECT 1 FROM refresh_token_families WHERE user_id = $1', [user.id]),
    [],
  );
  // A wrong password does not reveal the suspension.
  assert.equal((await login(user.email, 'wrong')).body.code, 'AUTH_INVALID_CREDENTIALS');
});

test('a failure for an unknown address is on the platform’s chain, without the address', async () => {
  const before = (await kf.auditRows(null, 'SEC-AUTH-002')).length;
  await login('stranger@example.test');
  const rows = await kf.auditRows(null, 'SEC-AUTH-002');
  assert.equal(rows.length, before + 1);
  assert.doesNotMatch(JSON.stringify(rows.at(-1)), /stranger/);
});

test('an old hash is upgraded at sign-in', async () => {
  const weak = await hash(PASSWORD, { ...ARGON2_PARAMS, timeCost: 1 });
  const user = await member({ passwordHash: weak });
  assert.equal((await login(user.email)).status, 200);
  const [row] = await kf.sql('SELECT password_hash FROM users WHERE id = $1', [user.id]);
  assert.match(row.password_hash, /t=2/);
  assert.equal((await login(user.email)).status, 200);
});

test('AUTH-006 AC1 — signing out ends the session at once and clears both cookies', async () => {
  const user = await member();
  const { body, jar } = await login(user.email);
  const token = body.data.access_token;
  const out = await kf.post('/auth/logout', { token });
  assert.equal(out.status, 204);
  assert.match(out.headers.getSetCookie().join('\n'), /kf_refresh=;[^\n]*\n?kf_csrf=;/);
  assert.equal((await kf.get('/auth/me', { token })).body.code, 'AUTH_SESSION_REVOKED');
  assert.equal((await kf.post('/auth/refresh', { jar })).body.code, 'AUTH_SESSION_REVOKED');
  const [row] = await kf.auditRows(user.tenantId, 'SEC-AUTH-003');
  assert.equal(row.actor_id, user.id);
  assert.equal((await kf.post('/auth/logout')).body.code, 'AUTH_REQUIRED');
});

test('IAM-004 — me carries the user, the tenant, the roles and their scopes', async () => {
  const tenant = await kf.tenant();
  const user = await member({ tenantId: tenant.id, role: null });
  const branchId = await kf.branch(tenant.id);
  await kf.grant(user, 'BRANCH_MANAGER', { branchId });
  const { body } = await login(user.email);
  const res = await kf.get('/auth/me', { token: body.data.access_token });
  assert.equal(res.headers.get('cache-control'), 'no-store');
  assert.deepEqual(res.body.data, {
    id: user.id,
    email: user.email,
    display_name: 'Mona',
    tenant_id: tenant.id,
    tenant: { id: tenant.id, slug: tenant.slug, name: { ar: 'حضانة', en: 'Nursery' } },
    roles: [{ role: 'BRANCH_MANAGER', scope: 'branch', branch_id: branchId, classroom_id: null }],
  });
});

test('platform staff sign in, see no tenant, and sign out', async () => {
  const user = await member({ tenantId: null, role: 'SUPER_ADMIN' });
  const { body } = await login(user.email);
  const { access_token: token } = await kf.enrollApp(body.data);
  const me = await kf.get('/auth/me', { token });
  assert.equal(me.status, 200, JSON.stringify(me.body));
  assert.equal(me.body.data.tenant, null);
  assert.equal((await kf.post('/auth/logout', { token })).status, 204);
});
