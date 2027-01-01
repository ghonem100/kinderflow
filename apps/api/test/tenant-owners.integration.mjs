/**
 * Helping the owner of a nursery from the platform console: an invitation that did not
 * arrive, and a phone that is gone. NEEDS POSTGRESQL, REDIS AND MAILPIT.
 *
 * Run: pnpm --filter @kf/api test:auth
 */
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { hash } from '@node-rs/argon2';

import { ARGON2_PARAMS } from '../dist/modules/iam/application/password.service.js';
import { MailWorkerModule } from '../dist/shared-kernel/mail/mail.module.js';
import { uniq } from './isolation/coverage.mjs';
import { authHarness } from './support/auth-harness.mjs';
import { ok, refused } from './support/nursery.mjs';

const PASSWORD = 'zt4Wnp8yQa';
const REASON = 'Phone stolen, checked by a call';
const kf = authHarness();
let token;
let passwordHash;
before(async () => {
  passwordHash = await hash(PASSWORD, ARGON2_PARAMS);
  await kf.start([MailWorkerModule]);
  token = (await kf.signIn(await kf.user({ tenantId: null, role: 'SUPER_ADMIN' }))).access;
});
after(() => kf.stop());
beforeEach(() => kf.clearRateLimits());

const address = (name) => `${uniq(name)}@example.test`.toLowerCase();
async function provisioned() {
  const email = address('owner');
  const { tenant } = ok(
    await kf.post('/platform/tenants', {
      token,
      headers: { 'idempotency-key': randomUUID() },
      body: {
        slug: uniq('nursery').toLowerCase().replaceAll('_', '-'),
        name: { ar: 'حضانة النور', en: 'Al Nour' },
        plan: 'SMALL',
        owner: { email, display_name: 'Mona' },
      },
    }),
    201,
  );
  return { id: tenant.id, email };
}
const ownersOf = (id, as = token) => kf.get(`/platform/tenants/${id}/owners`, { token: as });
const invite = (id, body, as = token) =>
  kf.post(`/platform/tenants/${id}/owner-invitation`, { token: as, body });
const reset = (id, userId, body = { reason: REASON }, as = token) =>
  kf.post(`/platform/tenants/${id}/owners/${userId}/reset-second-factor`, { token: as, body });
const linkFor = async (email, count = 1) =>
  /#token=(\S+)/.exec((await kf.mail(email, count))[0].Text)[1];
const accept = (link) =>
  kf.post('/auth/invitations/accept', { body: { token: link, password: PASSWORD } });

test('a wrong address is corrected, and the link that went there stops', async () => {
  const { id, email } = await provisioned();
  const [before_] = ok(await ownersOf(id));
  assert.deepEqual(
    [before_.email, before_.display_name, before_.status, before_.second_factor],
    [email, 'Mona', 'INVITED', false],
  );
  const wrong = await linkFor(email);

  const right = address('right');
  const invited = ok(await invite(id, { email: right.toUpperCase(), display_name: 'Mona Ali' }));
  assert.deepEqual([invited.user_id, invited.email], [before_.user_id, right]);
  assert.ok(Date.parse(invited.invitation_expires_at) > Date.now());
  refused(await accept(wrong), 401, 'AUTH_INVITE_EXPIRED');

  // The same address again: only the newest link works.
  const first = await linkFor(right);
  ok(await invite(id, { email: right, display_name: 'Mona Ali' }));
  const second = await linkFor(right, 2);
  assert.notEqual(second, first);
  refused(await accept(first), 401, 'AUTH_INVITE_EXPIRED');
  await kf.enrollApp(ok(await accept(second)));

  const owners = ok(await ownersOf(id));
  assert.deepEqual(
    owners.map((o) => [o.display_name, o.status, o.invitation_expires_at, o.second_factor]),
    [['Mona Ali', 'ACTIVE', null, true]],
  );
  // From now on it would be a way to take the nursery over.
  refused(
    await invite(id, { email: address('thief'), display_name: 'x' }),
    409,
    'STATE_TRANSITION_INVALID',
  );
  assert.equal((await kf.auditRows(id, 'USER-INVITED')).length, 2);
});

test('an address of somebody else there, and a closed nursery, are refused', async () => {
  const { id } = await provisioned();
  const teacher = await kf.user({ tenantId: id, role: 'TEACHER' });
  refused(await invite(id, { email: teacher.email, display_name: 'x' }), 409, 'DUPLICATE_RESOURCE');
  await kf.sql(`UPDATE organizations SET status = 'SUSPENDED' WHERE id = $1`, [id]);
  refused(
    await invite(id, { email: address('new'), display_name: 'x' }),
    409,
    'STATE_TRANSITION_INVALID',
  );
  refused(await invite(randomUUID(), { email: address('new'), display_name: 'x' }), 404);
});

test('a lost phone: the app goes, every session ends, and the nursery can read why', async () => {
  const { id } = await kf.tenant();
  await kf.settings(id);
  const owner = await kf.user({ tenantId: id, role: 'OWNER', passwordHash });
  const login = async () =>
    ok(await kf.post('/auth/login', { body: { email: owner.email, password: PASSWORD } }));
  refused(await reset(id, owner.id), 409, 'STATE_TRANSITION_INVALID');

  const { access_token: session } = await kf.enrollApp(await login());
  refused(await reset(id, owner.id, { reason: 'short' }), 422);
  const done = ok(await reset(id, owner.id));
  assert.equal(done.second_factor, false);
  assert.equal((await kf.get('/auth/me', { token: session })).status, 401);
  assert.equal((await login()).mfa_step, 'enroll');
  const [, entry] = await kf.auditRows(id, 'SEC-AUTH-006');
  assert.equal(entry.diff.reason.after, REASON);
  assert.equal((await kf.mail(owner.email, 2)).length, 2);
});

test('only an owner of that nursery, and only by platform staff', async () => {
  const { id } = await kf.tenant();
  const other = await kf.tenant();
  const owner = await kf.user({ tenantId: id, role: 'OWNER' });
  const teacher = await kf.user({ tenantId: id, role: 'TEACHER' });
  refused(await reset(other.id, owner.id), 404, 'RESOURCE_NOT_FOUND');
  refused(await reset(id, teacher.id), 404, 'RESOURCE_NOT_FOUND');
  assert.deepEqual(
    ok(await ownersOf(id)).map(({ user_id: userId }) => userId),
    [owner.id],
  );
  const { access } = await kf.signIn(owner);
  refused(await ownersOf(id, access), 403);
  refused(await invite(id, { email: address('x'), display_name: 'x' }, access), 403);
  refused(await reset(id, owner.id, undefined, access), 403);
});
