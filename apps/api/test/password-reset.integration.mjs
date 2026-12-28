/**
 * KF-S1-AUTH-009 — forgotten passwords, up to the email. NEEDS POSTGRESQL, REDIS
 * AND MAILPIT. The real app over HTTP, with the mail worker in the same process.
 *
 * Run: pnpm --filter @kf/api test:auth
 */
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';

import { decodeJwt } from 'jose';

import { PasswordService } from '../dist/modules/iam/application/password.service.js';
import { TokenService } from '../dist/modules/iam/application/token.service.js';
import { MailWorkerModule } from '../dist/shared-kernel/mail/mail.module.js';
import { uniq } from './isolation/coverage.mjs';
import { AuthFixtureModule, authHarness } from './support/auth-harness.mjs';

const NEW_PASSWORD = 'zt4Wnp8yQa';
const kf = authHarness();
before(() => kf.start([AuthFixtureModule, MailWorkerModule]));
after(() => kf.stop());
beforeEach(() => kf.clearRateLimits());

const forgot = (email) => kf.post('/auth/password/forgot', { body: { email } });
const reset = (token, password = NEW_PASSWORD) =>
  kf.post('/auth/password/reset', { body: { token, password } });
const login = (email, password) => kf.post('/auth/login', { body: { email, password } });
const tokenIn = (mail) => /\/reset-password#token=(\S+)/.exec(mail.Text)[1];

test('AC1 — the answer is the same for an address that has no account', async () => {
  const user = await kf.user();
  const known = await forgot(user.email);
  const unknown = await forgot('nobody@example.test');
  for (const res of [known, unknown]) {
    assert.equal(res.status, 202);
    assert.equal(res.body, undefined);
  }
  assert.deepEqual([...known.headers.keys()].sort(), [...unknown.headers.keys()].sort());
  await kf.mail(user.email);
});

test('AC2 — a reset sets the password, signs every device out and tells the user', async () => {
  const user = await kf.user();
  const jars = [await kf.signIn(user), await kf.signIn(user)];
  await forgot(user.email);
  const [mail] = await kf.mail(user.email);
  assert.equal(mail.Subject, 'إعادة تعيين كلمة المرور');
  assert.match(mail.HTML, /dir="rtl"/);
  assert.match(mail.Text, /http:\/\/localhost:3001\/reset-password#token=/);

  assert.equal((await reset(tokenIn(mail))).status, 204);
  for (const jar of jars) {
    const res = await kf.get('/fixture/whoami', { token: jar.access });
    assert.equal(res.body.code, 'AUTH_SESSION_REVOKED');
    assert.equal((await kf.post('/auth/refresh', { jar })).body.code, 'AUTH_SESSION_REVOKED');
  }
  assert.equal((await login(user.email, NEW_PASSWORD)).status, 200);

  const events = await kf.auditRows(user.tenantId, 'SEC-AUTH-005');
  assert.deepEqual(
    events.map((e) => [e.actor_id, e.diff]),
    [
      [null, {}],
      [user.id, { password_hash: { changed: true } }],
    ],
  );
  const mails = await kf.mail(user.email, 2);
  assert.ok(mails.some((m) => m.Subject === 'تم تغيير كلمة المرور'));
});

test('AC3 — a link that was used, replaced, tampered with or made up is refused', async () => {
  const user = await kf.user();
  await forgot(user.email);
  const [first] = await kf.mail(user.email);
  // A second request inside a minute sends nothing and leaves the first link alone.
  await forgot(user.email);
  await delay(300);
  assert.equal((await kf.mail(user.email)).length, 1);

  await kf.sql(
    `UPDATE users SET reset_expires_at = reset_expires_at - interval '2 minutes' WHERE id = $1`,
    [user.id],
  );
  await forgot(user.email);
  const tokens = (await kf.mail(user.email, 2)).map(tokenIn);
  const replaced = tokenIn(first);
  const current = tokens.find((t) => t !== replaced);

  const unsolicited = await kf.app
    .get(TokenService)
    .issue(
      'reset',
      { sub: user.id, tid: user.tenantId, nonce: randomBytes(16).toString('hex') },
      60,
    );
  for (const token of [replaced, `${current}x`, unsolicited, 'nonsense']) {
    const res = await reset(token);
    assert.equal(res.status, 401);
    assert.equal(res.body.code, 'AUTH_RESET_TOKEN_INVALID');
  }
  const weak = await reset(current, 'password123');
  assert.equal(weak.status, 422);
  assert.equal(weak.body.errors[0].code, 'PASSWORD_BREACHED');

  // Refusing the weak password did not spend the link; using it twice at once does.
  const both = await Promise.all([reset(current), reset(current)]);
  assert.deepEqual(both.map((r) => r.status).sort(), [204, 401]);
  assert.equal((await reset(current)).body.code, 'AUTH_RESET_TOKEN_INVALID');
});

test('a link expires after 15 minutes', async () => {
  const user = await kf.user();
  await forgot(user.email);
  const [mail] = await kf.mail(user.email);
  await kf.sql(`UPDATE users SET reset_expires_at = now() WHERE id = $1`, [user.id]);
  assert.equal((await reset(tokenIn(mail))).body.code, 'AUTH_RESET_TOKEN_INVALID');
  const { exp, iat } = decodeJwt(tokenIn(mail));
  assert.equal(exp - iat, 900);
});

test('one email per nursery, and none for an account that cannot sign in', async () => {
  const email = `${uniq('twin')}@example.test`;
  await kf.user({ email });
  await kf.user({ email });
  await kf.user({ email, status: 'DEACTIVATED' });
  await kf.user({ email, tenantId: (await kf.tenant({ status: 'SUSPENDED' })).id });
  await forgot(email);
  await kf.mail(email, 2);
  await delay(300);
  assert.equal((await kf.mail(email, 2)).length, 2);
});

test('a lock is announced to the user, and a reset lifts it', async () => {
  const passwordHash = await kf.app.get(PasswordService).hash('kd8Rmq2vTz');
  const user = await kf.user({ passwordHash });
  await kf.sql(`UPDATE users SET locale = 'en' WHERE id = $1`, [user.id]);
  for (let i = 0; i < 5; i += 1) await login(user.email, 'wrong password');
  const [locked] = await kf.mail(user.email);
  assert.equal(locked.Subject, 'Sign-in is paused on your account');
  await forgot(user.email);
  const mails = await kf.mail(user.email, 2);
  await reset(tokenIn(mails.find((m) => m.Subject === 'Reset your password')));
  assert.equal((await login(user.email, NEW_PASSWORD)).status, 200);
});
