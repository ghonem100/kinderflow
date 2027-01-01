/**
 * RBAC §1.1, SEC-AUTH-006, DISC-051 — the second factor of platform staff and owners. NEEDS POSTGRESQL
 * AND REDIS. The real app over HTTP.
 *
 * Run: pnpm --filter @kf/api test:auth
 */
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';
import { promisify } from 'node:util';

import { hash } from '@node-rs/argon2';

import { ARGON2_PARAMS } from '../dist/modules/iam/application/password.service.js';
import { TokenService } from '../dist/modules/iam/application/token.service.js';
import { MailWorkerModule } from '../dist/shared-kernel/mail/mail.module.js';
import { authHarness } from './support/auth-harness.mjs';

const PASSWORD = 'kd8Rmq2vTz';
const kf = authHarness();
let passwordHash;
before(async () => {
  passwordHash = await hash(PASSWORD, ARGON2_PARAMS);
  await kf.start([MailWorkerModule]);
});
after(() => kf.stop());
beforeEach(() => kf.clearRateLimits());

const staff = () => kf.user({ passwordHash, tenantId: null, role: 'SUPER_ADMIN' });
const ok = (res) => {
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return res.body.data;
};
const refused = (res, status, code) => {
  assert.deepEqual([res.status, res.body?.code], [status, code]);
  assert.equal(res.jar.refresh, undefined);
};
const challenge = async ({ email }) =>
  ok(await kf.post('/auth/login', { body: { email, password: PASSWORD } }));
const enroll = (mfa_token) => kf.post('/auth/mfa/enroll', { body: { mfa_token } });
const verify = (mfa_token, code) => kf.post('/auth/mfa/verify', { body: { mfa_token, code } });
const rowOf = async (user) =>
  (await kf.sql('SELECT * FROM mfa_enrollments WHERE user_id = $1', [user.id]))[0];
const audited = async (user, action) =>
  (await kf.auditRows(null, action)).filter((row) => row.entity_id === user.id).length;
/** Lets a code of this moment count again. */
const forgetStep = (user) =>
  kf.sql('UPDATE mfa_enrollments SET last_used_step = NULL WHERE user_id = $1', [user.id]);

test('a password alone gives platform staff no session', async () => {
  const user = await staff();
  const res = await kf.post('/auth/login', { body: { email: user.email, password: PASSWORD } });
  const { mfa_token, mfa_step, ...rest } = ok(res);
  assert.equal(mfa_step, 'enroll');
  assert.deepEqual(rest, { expires_in: 600 });
  assert.deepEqual(res.jar, {});
  assert.equal(res.headers.get('cache-control'), 'no-store');
  assert.equal((await kf.get('/auth/me', { token: mfa_token })).status, 401);
  assert.equal((await kf.post('/auth/refresh', { jar: { refresh: mfa_token } })).status, 401);
  const families = await kf.sql('SELECT 1 FROM refresh_token_families WHERE user_id = $1', [
    user.id,
  ]);
  assert.equal(families.length, 0);
  assert.equal(await audited(user, 'SEC-AUTH-001'), 0);
});

test('in a nursery only the owner is asked for a code', async () => {
  const owner = await kf.user({ passwordHash, role: 'OWNER' });
  const asked = await challenge(owner);
  assert.deepEqual([asked.mfa_step, asked.access_token], ['enroll', undefined]);
  const { access_token: token } = await kf.enrollApp(asked);
  assert.equal((await kf.get('/auth/me', { token })).status, 200);
  assert.equal((await challenge(owner)).mfa_step, 'verify');
  for (const role of ['BRANCH_MANAGER', 'ACCOUNTANT', 'RECEPTIONIST', 'TEACHER', 'PARENT'])
    assert.ok((await challenge(await kf.user({ passwordHash, role }))).access_token, role);
});

test('the first code sets the app up, opens the session and brings the recovery codes', async () => {
  const user = await staff();
  const { mfa_token } = await challenge(user);
  const first = ok(await enroll(mfa_token));
  const { secret, otpauth_url } = ok(await enroll(mfa_token));
  assert.notEqual(first.secret, secret);
  assert.equal(new URL(otpauth_url).searchParams.get('secret'), secret);
  refused(await verify(mfa_token, kf.codeOf(first.secret)), 401, 'AUTH_MFA_CODE_INVALID');

  const res = await verify(mfa_token, kf.codeOf(secret));
  const { access_token: token, recovery_codes: codes } = ok(res);
  assert.equal(codes.length, 10);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  ok(await kf.get('/platform/tenants', { token }));
  assert.equal((await kf.post('/auth/refresh', { jar: res.jar })).status, 200);

  const row = await rowOf(user);
  assert.ok(row.verified_at);
  assert.ok(!JSON.stringify(row).includes(secret));
  assert.ok(!codes.some((code) => JSON.stringify(row).includes(code)));
  assert.equal(await audited(user, 'SEC-AUTH-006'), 1);
  assert.equal(await audited(user, 'SEC-AUTH-001'), 1);
  // Somebody with the password cannot put their own app in its place.
  refused(await enroll(mfa_token), 403, 'MFA_REQUIRED');
  refused(await enroll((await challenge(user)).mfa_token), 403, 'MFA_REQUIRED');
});

test('later a code signs in once, and brings no recovery codes', async () => {
  const user = await staff();
  const { secret } = await kf.enrollApp(await challenge(user));
  const { mfa_token, mfa_step } = await challenge(user);
  assert.equal(mfa_step, 'verify');
  refused(await verify(mfa_token, kf.codeOf(secret)), 401, 'AUTH_MFA_CODE_INVALID');

  // Two at once with one code: one gets in.
  await forgetStep(user);
  const code = kf.codeOf(secret);
  const both = await Promise.all([verify(mfa_token, code), verify(mfa_token, code)]);
  assert.deepEqual(both.map(({ status }) => status).sort(), [200, 401]);
  const winner = both.find(({ status }) => status === 200);
  assert.equal(winner.body.data.recovery_codes, undefined);
});

test('a recovery code signs in once, however it is typed', async () => {
  const user = await staff();
  const { recovery_codes: codes } = await kf.enrollApp(await challenge(user));
  const { mfa_token } = await challenge(user);
  ok(await verify(mfa_token, codes[3].toLowerCase().replaceAll('-', ' ')));
  refused(await verify(mfa_token, codes[3]), 401, 'AUTH_MFA_CODE_INVALID');
  ok(await verify(mfa_token, codes[4]));
  assert.equal((await rowOf(user)).recovery_code_hashes.length, 8);
});

test('five wrong codes lock the second step, and the right one waits too', async () => {
  const user = await staff();
  const { recovery_codes: codes } = await kf.enrollApp(await challenge(user));
  const { mfa_token } = await challenge(user);
  for (let i = 0; i < 4; i += 1)
    refused(await verify(mfa_token, 'AAAA-AAAA-AAAA-AAAA'), 401, 'AUTH_MFA_CODE_INVALID');
  refused(await verify(mfa_token, 'AAAA-AAAA-AAAA-AAAA'), 403, 'AUTH_ACCOUNT_LOCKED');
  refused(await verify(mfa_token, codes[0]), 403, 'AUTH_ACCOUNT_LOCKED');
  // A new password step does not start the count again.
  refused(await verify((await challenge(user)).mfa_token, codes[0]), 403, 'AUTH_ACCOUNT_LOCKED');
  assert.equal(await audited(user, 'SEC-AUTH-002'), 5);
  assert.equal(await audited(user, 'SEC-AUTH-004'), 1);
});

test('a challenge ends with its time, with the password and with the account', async () => {
  const user = await staff();
  const { mfa_token } = await challenge(user);
  const tokens = kf.app.get(TokenService);
  const { claims } = await tokens.verify('mfa', mfa_token);
  const { sub, tid, pwd } = claims;
  refused(
    await enroll(await tokens.issue('mfa', { sub, tid, pwd }, -1)),
    401,
    'AUTH_TOKEN_EXPIRED',
  );
  const session = await kf.signIn(user);
  for (const other of ['nonsense', session.access, session.refresh])
    refused(await enroll(other), 401, 'AUTH_TOKEN_INVALID');

  const { secret } = ok(await enroll(mfa_token));
  await kf.sql(`UPDATE users SET password_hash = 'other' WHERE id = $1`, [user.id]);
  refused(await verify(mfa_token, kf.codeOf(secret)), 401, 'AUTH_TOKEN_INVALID');
  await kf.sql(`UPDATE users SET password_hash = $2, status = 'DEACTIVATED' WHERE id = $1`, [
    user.id,
    passwordHash,
  ]);
  refused(await verify(mfa_token, kf.codeOf(secret)), 401, 'AUTH_TOKEN_INVALID');
});

test('the command takes the app away, ends the sessions and says so by email', async () => {
  const user = await staff();
  const command = fileURLToPath(new URL('../dist/reset-second-factor.js', import.meta.url));
  const run = (...args) =>
    promisify(execFile)(process.execPath, [command, ...args], { env: kf.env }).then(
      ({ stdout }) => ({ code: 0, output: stdout }),
      ({ code, stderr }) => ({ code, output: stderr }),
    );
  assert.equal((await run('not-an-address')).code, 2);
  const none = await run(user.email);
  assert.deepEqual([none.code, /No platform account/.test(none.output)], [1, true], none.output);

  const { access_token: token } = await kf.enrollApp(await challenge(user));
  const done = await run(user.email.toUpperCase());
  assert.equal(done.code, 0, done.output);
  assert.equal(await rowOf(user), undefined);
  assert.equal((await kf.get('/auth/me', { token })).status, 401);
  assert.equal((await challenge(user)).mfa_step, 'enroll');
  assert.equal(await audited(user, 'SEC-AUTH-006'), 2);
  const mails = await kf.mail(user.email, 2);
  assert.deepEqual(mails.map(({ Subject }) => Subject).sort(), [
    'تم ربط تطبيق المصادقة بحسابك',
    'تمت إزالة تطبيق المصادقة',
  ]);
});

test('the logs hold no secret, code or challenge', async () => {
  const user = await staff();
  const { mfa_token } = await challenge(user);
  const { secret, recovery_codes: codes } = await kf.enrollApp({ mfa_token });
  const text = JSON.stringify(kf.logs);
  for (const value of [mfa_token, secret, ...codes]) assert.ok(!text.includes(value));
});
