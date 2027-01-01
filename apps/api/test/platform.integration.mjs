/**
 * KF-S1-TENANT-008 — provisioning, the tenant registry and the first SUPER_ADMIN,
 * over HTTP. NEEDS POSTGRESQL, REDIS AND MAILPIT.
 *
 * Run: pnpm --filter @kf/api test:auth
 */
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { execFile } from 'node:child_process';
import { generateKeyPairSync, randomUUID } from 'node:crypto';
import { fileURLToPath, URL } from 'node:url';
import process from 'node:process';
import { promisify } from 'node:util';

import { InvitationService } from '../dist/modules/iam/index.js';
import { MailWorkerModule } from '../dist/shared-kernel/mail/mail.module.js';
import { uniq } from './isolation/coverage.mjs';
import { AuthFixtureModule, authHarness } from './support/auth-harness.mjs';

const PASSWORD = 'zt4Wnp8yQa';
/** The command and the API have to sign with one key. */
const SIGNING_KEY = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({
  type: 'pkcs8',
  format: 'pem',
});
const kf = authHarness();
let staff;
before(async () => {
  await kf.start([AuthFixtureModule, MailWorkerModule], {
    KF_JWT_PRIVATE_KEY: Buffer.from(SIGNING_KEY).toString('base64'),
  });
  staff = await admin();
});
after(() => kf.stop());
beforeEach(() => kf.clearRateLimits());

async function admin() {
  const user = await kf.user({ tenantId: null, role: 'SUPER_ADMIN' });
  return { ...user, token: (await kf.signIn(user)).access };
}
const wanted = (over) => ({
  slug: uniq('nursery').toLowerCase().replaceAll('_', '-'),
  name: { ar: 'حضانة النور', en: 'Al Nour' },
  plan: 'MEDIUM',
  owner: { email: `${uniq('Owner')}@example.test`, display_name: 'منى' },
  ...over,
});
const provision = (body, { key = randomUUID(), as = staff } = {}) =>
  kf.post('/platform/tenants', {
    token: as.token,
    body,
    headers: key === null ? {} : { 'idempotency-key': key },
  });
const ok = (res, status = 200) => {
  assert.equal(res.status, status, JSON.stringify(res.body));
  return res.body.data;
};
const refused = (res, status, code) => {
  assert.equal(res.status, status, JSON.stringify(res.body));
  assert.equal(res.body.code, code);
};
const organizations = (slug) => kf.sql('SELECT * FROM organizations WHERE slug = $1', [slug]);
const tokenFor = async (email, count = 1) => {
  const [mail] = await kf.mail(email.toLowerCase(), count);
  return /\/accept-invite#token=(\S+)/.exec(mail.Text)[1];
};
const accept = (token) =>
  kf.post('/auth/invitations/accept', { body: { token, password: PASSWORD } });
/** An owner needs an authenticator app from the first sign-in (DISC-051). */
const arrive = async (token) => kf.enrollApp(ok(await accept(token)));
const keysOf = async () => kf.redis.keys('kf:idempotency:*');

test('AC1 — the owner of a new nursery gets an email and can open the first branch', async () => {
  const body = wanted({ contact_phone: '+20 100 000 0000' });
  const made = ok(await provision(body), 201);
  assert.equal(made.tenant.status, 'PROVISIONING');
  assert.equal(made.plan, 'MEDIUM');
  assert.equal(made.owner.email, body.owner.email.toLowerCase());
  const { id } = made.tenant;

  const [settings] = await kf.sql('SELECT * FROM tenant_settings WHERE tenant_id = $1', [id]);
  assert.deepEqual(
    [settings.locale, settings.timezone, settings.quiet_hours_start, settings.quiet_hours_end],
    ['ar-EG', 'Africa/Cairo', '20:00:00', '08:00:00'],
  );
  assert.deepEqual([settings.billing_cycle_day, settings.retention_years], [1, 5]);
  const [entry] = await kf.auditRows(id, 'TENANT-PROVISIONED');
  assert.deepEqual([entry.actor_id, entry.entity_id], [staff.id, id]);
  assert.equal((await kf.auditRows(id, 'SEC-PERM-001')).length, 1);

  const { access_token: token } = await arrive(await tokenFor(body.owner.email));
  const me = ok(await kf.get('/auth/me', { token }));
  assert.deepEqual(
    me.roles.map(({ role }) => role),
    ['OWNER'],
  );
  assert.equal(ok(await kf.get('/subscription', { token })).plan, 'MEDIUM');
  const branch = await kf.post('/branches', {
    token,
    body: {
      name: { ar: 'المعادي', en: 'Maadi' },
      timezone: 'Africa/Cairo',
      closing_time: '16:00',
    },
  });
  ok(branch, 201);
  assert.equal(
    ok(await kf.get(`/platform/tenants/${id}`, { token: staff.token })).status,
    'ACTIVE',
  );
});

test('AC2 — the same key gives the first response and makes nothing new', async () => {
  const body = wanted();
  const key = randomUUID();
  const first = await provision(body, { key });
  ok(first, 201);
  const again = await provision(body, { key });
  assert.deepEqual([again.status, again.body], [201, first.body]);
  assert.equal(first.headers.get('idempotency-replayed'), null);
  assert.equal(again.headers.get('idempotency-replayed'), 'true');
  assert.equal((await organizations(body.slug)).length, 1);

  refused(await provision(wanted(), { key }), 409, 'DUPLICATE_RESOURCE');
  // The key belongs to the person who chose it.
  ok(await provision(wanted(), { key, as: await admin() }), 201);
});

test('AC2 — a repeat that Redis has forgotten finds the nursery and sends a new link', async () => {
  const body = wanted();
  const key = randomUUID();
  const first = ok(await provision(body, { key }), 201);
  const old = await tokenFor(body.owner.email);
  await kf.redis.del(await keysOf());
  const again = ok(await provision(body, { key }), 201);
  assert.deepEqual([again.tenant, again.owner.user_id], [first.tenant, first.owner.user_id]);
  await kf.mail(body.owner.email.toLowerCase(), 2);
  refused(await accept(old), 401, 'AUTH_INVITE_EXPIRED');
  assert.equal((await kf.auditRows(first.tenant.id, 'TENANT-PROVISIONED')).length, 1);
});

test('AC2 — five identical requests at once make one nursery', async () => {
  const body = wanted();
  const key = randomUUID();
  const statuses = (
    await Promise.all(Array.from({ length: 5 }, () => provision(body, { key })))
  ).map(({ status }) => status);
  assert.ok(statuses.includes(201));
  assert.ok(statuses.every((status) => status === 201 || status === 409));
  const made = await organizations(body.slug);
  assert.equal(made.length, 1);
  assert.equal((await kf.sql('SELECT 1 FROM users WHERE tenant_id = $1', [made[0].id])).length, 1);
});

test('AC3 — a failure at the last step leaves nothing, and the key can be used again', async (t) => {
  const body = wanted();
  const key = randomUUID();
  const users = async () => (await kf.sql('SELECT count(*)::int AS n FROM users'))[0].n;
  const before = await users();
  const broken = t.mock.method(kf.app.get(InvitationService, { strict: false }), 'issue', () =>
    Promise.reject(new Error('no luck')),
  );
  refused(await provision(body, { key }), 500, 'INTERNAL_ERROR');
  assert.equal((await organizations(body.slug)).length, 0);
  assert.equal(await users(), before);
  broken.mock.restore();
  ok(await provision(body, { key }), 201);
});

test('a slug is unique, and the key is required', async () => {
  const body = wanted();
  ok(await provision(body), 201);
  refused(await provision(wanted({ slug: body.slug })), 409, 'DUPLICATE_RESOURCE');
  for (const key of [null, 'again'])
    refused(await provision(wanted(), { key }), 400, 'REQUEST_MALFORMED');
  refused(await provision(wanted({ slug: 'Not A Slug' })), 422, 'VALIDATION_FAILED');
});

test('the registry lists every nursery to platform staff and to nobody else', async () => {
  const { id } = await kf.tenant({ status: 'SUSPENDED' });
  const { id: other } = await kf.tenant({ status: 'SUSPENDED' });
  const get = (path, token = staff.token) => kf.get(`/platform/tenants${path}`, { token });
  const seen = [];
  let cursor = '';
  do {
    const page = await get(`?filter[status]=SUSPENDED&limit=1${cursor}`);
    ok(page);
    seen.push(...page.body.data);
    cursor = page.body.meta.next_cursor && `&cursor=${page.body.meta.next_cursor}`;
  } while (cursor);
  assert.deepEqual(seen.map((row) => row.id).sort(), [id, other].sort());
  refused(await get('?filter[status]=NONE'), 422, 'VALIDATION_FAILED');
  refused(await get(`/${randomUUID()}`), 404, 'RESOURCE_NOT_FOUND');

  const owner = await kf.user({ tenantId: other });
  const token = (await kf.signIn(owner)).access;
  for (const path of ['', `/${other}`]) refused(await get(path, token), 403, 'PERMISSION_DENIED');
  refused(await provision(wanted(), { as: { token } }), 403, 'PERMISSION_DENIED');
});

test('the command invites a SUPER_ADMIN, who can then sign in', async () => {
  const email = `${uniq('Boss')}@example.test`;
  const command = fileURLToPath(new URL('../dist/invite-platform-admin.js', import.meta.url));
  const runWith = (env, ...args) =>
    promisify(execFile)(process.execPath, [command, ...args], { env }).then(
      ({ stdout }) => ({ code: 0, output: stdout }),
      ({ code, stderr }) => ({ code, output: stderr }),
    );
  const run = (...args) => runWith(kf.env, ...args);
  assert.equal((await run('not-an-address', 'Mona')).code, 2);
  const keyless = await runWith({ ...kf.env, KF_JWT_PRIVATE_KEY: '' }, email, 'Mona');
  assert.equal(keyless.code, 1);
  assert.match(keyless.output, /Set KF_JWT_PRIVATE_KEY/);

  const first = await run(email, 'Mona');
  assert.equal(first.code, 0, first.output);
  const old = await tokenFor(email);
  assert.equal((await run(email, 'Mona')).code, 0);
  await kf.mail(email.toLowerCase(), 2);
  refused(await accept(old), 401, 'AUTH_INVITE_EXPIRED');

  const challenge = ok(await accept(await tokenFor(email, 2)));
  assert.equal(challenge.access_token, undefined, 'a password alone opens no session');
  const { access_token: token, secret } = await kf.enrollApp(challenge);
  ok(await kf.get('/platform/tenants', { token }));
  const again = await run(email, 'Mona');
  assert.equal(again.code, 1);
  assert.match(again.output, /already has an account/);
  const { mfa_token } = ok(await kf.post('/auth/login', { body: { email, password: PASSWORD } }));
  const { access_token: signedIn } = ok(
    await kf.post('/auth/mfa/verify', { body: { mfa_token, code: kf.codeOf(secret, 1) } }),
  );
  ok(await provision(wanted(), { as: { token: signedIn } }), 201);
});

test('the command invites the owner again, and somebody else until one has signed in', async () => {
  const command = fileURLToPath(new URL('../dist/invite-owner.js', import.meta.url));
  const run = (...args) =>
    promisify(execFile)(process.execPath, [command, ...args], { env: kf.env }).then(
      ({ stdout }) => ({ code: 0, output: stdout }),
      ({ code, stderr }) => ({ code, output: stderr }),
    );
  const body = wanted();
  const { tenant } = ok(await provision(body), 201);
  const old = await tokenFor(body.owner.email);
  assert.equal((await run(body.slug, body.owner.email)).code, 2);
  assert.match((await run(uniq('no').toLowerCase(), body.owner.email, 'x')).output, /no nursery/);

  // The same address: a new link, and the old one stops.
  assert.equal((await run(body.slug, body.owner.email, 'Mona')).code, 0);
  await kf.mail(body.owner.email.toLowerCase(), 2);
  refused(await accept(old), 401, 'AUTH_INVITE_EXPIRED');

  // The address was wrong: the link that went there stops.
  const [{ Text: text }] = await kf.mail(body.owner.email.toLowerCase(), 2);
  const wrong = /#token=(\S+)/.exec(text)[1];
  const right = `${uniq('Right')}@example.test`;
  const sent = await run(body.slug, right, 'Mona');
  assert.equal(sent.code, 0, sent.output);
  refused(await accept(wrong), 401, 'AUTH_INVITE_EXPIRED');
  const { access_token: token } = await arrive(await tokenFor(right));
  const me = ok(await kf.get('/auth/me', { token }));
  assert.deepEqual(
    me.roles.map(({ role }) => role),
    ['OWNER'],
  );
  assert.equal((await kf.auditRows(tenant.id, 'USER-INVITED')).length, 2);

  // From now on it would be a way in.
  const late = await run(body.slug, `${uniq('Thief')}@example.test`, 'x');
  assert.equal(late.code, 1);
  assert.match(late.output, /has an owner who has signed in/);
});
