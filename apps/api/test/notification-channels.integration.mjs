/**
 * KF-S5-NOTIF-001, -002 and -004 — how a notification leaves the app, what a person chose,
 * and that nothing holds a safety alert back. NEEDS POSTGRESQL, REDIS AND MAILPIT.
 * The push services are stubbed; the encryption is real.
 *
 * Run: pnpm --filter @kf/api test:auth
 */
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { setTimeout as delay } from 'node:timers/promises';
import { generateVAPIDKeys } from 'web-push';

import { NotificationCleanup } from '../dist/modules/communication/application/notification-cleanup.js';
import { NotificationDispatch } from '../dist/modules/communication/application/notification-dispatch.js';
import { inboxOf, isPushService } from '../dist/modules/communication/domain/notification.js';
import { CommunicationWorkerModule } from '../dist/modules/communication/index.js';
import { MailTransport } from '../dist/shared-kernel/mail/mail-transport.js';
import { MailWorkerModule } from '../dist/shared-kernel/mail/mail.module.js';
import { OutboxWorkerModule } from '../dist/shared-kernel/outbox/outbox.module.js';
import { QueueRegistry } from '../dist/shared-kernel/queue/queue.registry.js';
import { attendanceKit, noonZone } from './support/attendance.mjs';
import { authHarness } from './support/auth-harness.mjs';
import { nurseryKit, ok, refused } from './support/nursery.mjs';

const webPushDir = fs.realpathSync(
  new globalThis.URL('../node_modules/web-push/package.json', import.meta.url),
);
const ece = createRequire(webPushDir)('http_ece');
const vapid = generateVAPIDKeys();
const kf = authHarness();
const { nursery: anyNursery } = nurseryKit(kf);
const { gate } = attendanceKit(kf);

/** What the push services got, and what they answer for an endpoint. Default: 201. */
const pushed = [];
const answers = new Map();
const realFetch = globalThis.fetch;
before(async () => {
  globalThis.fetch = async (url, init) => {
    if (!isPushService(String(url))) return realFetch(url, init);
    pushed.push({ url, ...init });
    return new globalThis.Response(null, { status: answers.get(url) ?? 201 });
  };
  await kf.start([CommunicationWorkerModule, MailWorkerModule, OutboxWorkerModule], {
    KF_VAPID_PUBLIC_KEY: vapid.publicKey,
    KF_VAPID_PRIVATE_KEY: vapid.privateKey,
    KF_VAPID_SUBJECT: 'mailto:ops@example.test',
    KF_QUEUE_BACKOFF_MS: '2',
    KF_LOG_LEVEL: 'error',
  });
});
after(async () => {
  await kf.stop();
  globalThis.fetch = realFetch;
});
beforeEach(() => kf.clearRateLimits());

async function nursery() {
  const place = await anyNursery();
  await kf.sql('UPDATE branches SET timezone = $2 WHERE id = $1', [place.branch, noonZone()]);
  const child = await place.admit();
  const desk = await place.as('RECEPTIONIST', { branchId: place.branch });
  return { ...place, child, desk, parent: await place.parentOf(child.id) };
}
function browser() {
  const ecdh = crypto.createECDH('prime256v1');
  ecdh.generateKeys();
  const auth = crypto.randomBytes(16);
  const endpoint = `https://fcm.googleapis.com/fcm/send/${crypto.randomUUID()}`;
  return {
    endpoint,
    body: {
      endpoint,
      expirationTime: null,
      keys: { p256dh: ecdh.getPublicKey('base64url'), auth: auth.toString('base64url') },
    },
    got: () => pushed.filter(({ url }) => url === endpoint),
    read: ({ body }) =>
      JSON.parse(
        ece.decrypt(Buffer.from(body), {
          version: 'aes128gcm',
          privateKey: ecdh,
          authSecret: auth.toString('base64url'),
        }),
      ),
  };
}
const subscribe = (person, { body }) => person.post('/push-subscriptions', body);
const choose = (person, ...preferences) => person.put('/notification-preferences', { preferences });
const CATEGORIES = ['ATTENDANCE', 'REPORTS', 'INCIDENTS', 'MESSAGES', 'ANNOUNCEMENTS', 'BILLING'];
const CHANNELS = ['IN_APP', 'PUSH', 'EMAIL', 'SMS'];
const all = (enabled) =>
  CATEGORIES.flatMap((category) => CHANNELS.map((channel) => ({ category, channel, enabled })));

async function until(what, get) {
  for (let i = 0; i < 150; i++) {
    const value = await get();
    if (value) return value;
    await delay(100);
  }
  return assert.fail(`no ${what}`);
}
/** By channel, once none is on its way that may leave now. */
async function told(person, type) {
  const rows = await until(type, async () => {
    const found = await kf.sql('SELECT * FROM notifications WHERE user_id = $1 AND type = $2', [
      person.user.id,
      type,
    ]);
    const busy = found.some((it) => it.status === 'PENDING' && it.send_at === null);
    return found.length > 0 && !busy && found;
  });
  return Object.fromEntries(rows.map((row) => [row.channel, row]));
}
const statuses = (rows) => Object.fromEntries(Object.entries(rows).map(([k, v]) => [k, v.status]));
const quietAllDay = (tenantId) =>
  kf.sql(
    `UPDATE tenant_settings SET quiet_hours_start = '00:00', quiet_hours_end = '23:59'
      WHERE tenant_id = $1`,
    [tenantId],
  );
const alarm = async (desk, child) => {
  ok(await gate(desk, child, 'CHECK_IN'), 201);
  refused(await gate(desk, child, 'CHECK_OUT', { presented_person: 'Hassan' }), 403);
};
const errors = (msg) => kf.logs.lines.filter((line) => line.msg === msg);

test('NOTIF-002 — each person has their own choices, and SAFETY is not one of them', async () => {
  const { parent, manager, as } = await nursery();
  const owner = await as('OWNER');
  const {
    channels,
    push_public_key: key,
    preferences,
  } = ok(await parent.get('/notification-preferences'));
  assert.deepEqual(channels, ['IN_APP', 'PUSH', 'EMAIL'], 'no provider for SMS');
  assert.equal(key, vapid.publicKey);
  assert.equal(preferences.length, 28);
  const on = (channel) =>
    preferences.filter((it) => it.channel === channel && it.enabled).map((it) => it.category);
  assert.deepEqual(on('IN_APP').sort(), [...CATEGORIES, 'SAFETY'].sort());
  assert.deepEqual(on('PUSH').sort(), [...CATEGORIES, 'SAFETY'].sort());
  assert.deepEqual(on('EMAIL').sort(), ['ANNOUNCEMENTS', 'BILLING', 'INCIDENTS', 'SAFETY']);
  assert.deepEqual(on('SMS'), ['SAFETY']);

  const email = { category: 'REPORTS', channel: 'EMAIL', enabled: true };
  const changed = ok(await choose(parent, email));
  const find = (list) => list.find((it) => it.category === 'REPORTS' && it.channel === 'EMAIL');
  assert.deepEqual(find(changed.preferences), { ...email, is_locked: false });
  ok(await choose(parent, { ...email, enabled: false }, email));
  assert.ok(find(ok(await parent.get('/notification-preferences')).preferences).enabled);
  assert.ok(!find(ok(await manager.get('/notification-preferences')).preferences).enabled);
  // Also a manager and an owner choose for themselves, and for nobody else (DISC-047).
  ok(await choose(parent, { ...email, enabled: false }));
  for (const person of [manager, owner]) {
    assert.ok(find(ok(await choose(person, email)).preferences).enabled);
    refused(
      await choose(person, { category: 'SAFETY', channel: 'EMAIL', enabled: false }),
      422,
      'VALIDATION_FAILED',
    );
  }
  assert.ok(!find(ok(await parent.get('/notification-preferences')).preferences).enabled);
  ok(await choose(parent, email));

  const off = await choose(
    parent,
    { ...email, enabled: false },
    { category: 'SAFETY', channel: 'PUSH', enabled: false },
  );
  refused(off, 422, 'VALIDATION_FAILED');
  assert.equal(off.body.errors[0].pointer, '/preferences/1');
  const now = ok(await parent.get('/notification-preferences')).preferences;
  assert.ok(find(now).enabled, 'nothing of a refused change counts');
  assert.ok(now.filter((it) => it.category === 'SAFETY').every((it) => it.enabled && it.is_locked));
});

test('a browser belongs to whoever signed in to it last, and only a push service is called', async () => {
  const { parent, manager } = await nursery();
  const phone = browser();
  const { id } = ok(await subscribe(parent, phone), 201);
  assert.equal(ok(await subscribe(parent, phone), 201).id, id, 'the same browser');
  for (const endpoint of [
    'https://169.254.169.254/latest',
    'https://fcm.googleapis.com.evil.example/x',
    'https://fcm.googleapis.com:8443/x',
    'https://user@fcm.googleapis.com/x',
    'https://push.apple.com.example.org/x',
  ]) {
    const res = await parent.post('/push-subscriptions', { ...phone.body, endpoint });
    refused(res, 422, 'VALIDATION_FAILED');
  }
  refused(await manager.delete(`/push-subscriptions/${id}`), 404);
  ok(await subscribe(manager, phone), 201);
  refused(await parent.delete(`/push-subscriptions/${id}`), 404);
  assert.equal((await manager.delete(`/push-subscriptions/${id}`)).status, 204);

  const phones = Array.from({ length: 11 }, browser);
  for (const it of phones) ok(await subscribe(parent, it), 201);
  const rows = await kf.sql('SELECT endpoint FROM push_subscriptions WHERE user_id = $1', [
    parent.user.id,
  ]);
  assert.equal(rows.length, 10);
  assert.ok(!rows.some((it) => it.endpoint === phones[0].endpoint), 'the oldest gave way');
});

test('NOTIF-001 — it goes out by every channel that is on, without a name', async () => {
  const { child, desk, parent } = await nursery();
  const [phone, tablet] = [browser(), browser()];
  for (const it of [phone, tablet]) ok(await subscribe(parent, it), 201);
  answers.set(tablet.endpoint, 410);
  ok(await choose(parent, { category: 'ATTENDANCE', channel: 'EMAIL', enabled: true }));
  await kf.sql(`UPDATE users SET email = email || '.eg' WHERE id = $1`, [parent.user.id]);
  ok(await gate(desk, child, 'CHECK_IN'), 201);
  const rows = await told(parent, 'ChildCheckedIn');
  assert.deepEqual(statuses(rows), { IN_APP: 'DELIVERED', PUSH: 'SENT', EMAIL: 'SENT' });
  const [push] = phone.got();
  assert.equal(phone.got().length, 1);
  assert.deepEqual(phone.read(push), { type: 'ChildCheckedIn', url: '/parent/inbox' });
  assert.equal(push.redirect, 'error');
  assert.match(push.headers.Authorization, /^vapid t=/);
  const [mail] = await kf.mail(`${parent.user.email}.eg`, 1);
  assert.match(mail.Text, /\/parent\/inbox/);
  assert.doesNotMatch(mail.Subject + mail.Text, /ليلى|Laila/);
  const left = await kf.sql('SELECT endpoint FROM push_subscriptions WHERE user_id = $1', [
    parent.user.id,
  ]);
  assert.deepEqual(left, [{ endpoint: phone.endpoint }], 'the browser that is gone is forgotten');
  assert.equal((await parent.get('/notifications')).body.data.length, 1, 'one in the inbox');
});

test('BR-18 — quiet hours hold back what rings, and not what the app shows', async () => {
  const { id, child, desk, parent } = await nursery();
  const phone = browser();
  ok(await subscribe(parent, phone), 201);
  await quietAllDay(id);
  ok(await choose(parent, { category: 'ATTENDANCE', channel: 'EMAIL', enabled: true }));
  ok(await gate(desk, child, 'CHECK_IN'), 201);
  const rows = await told(parent, 'ChildCheckedIn');
  assert.deepEqual(statuses(rows), { IN_APP: 'DELIVERED', PUSH: 'PENDING', EMAIL: 'PENDING' });
  assert.ok(rows.PUSH.send_at > new Date());
  const dispatch = kf.app.get(NotificationDispatch, { strict: false });
  await dispatch.sendDue();
  await delay(300);
  assert.equal(phone.got().length, 0);

  // Meanwhile the person changes their mind about one of the two.
  ok(await choose(parent, { category: 'ATTENDANCE', channel: 'EMAIL', enabled: false }));
  await kf.sql('UPDATE notifications SET send_at = now() WHERE user_id = $1 AND send_at > now()', [
    parent.user.id,
  ]);
  await Promise.all([dispatch.sendDue(), dispatch.sendDue()]);
  await until('push', () => phone.got().length > 0);
  await until('settled', async () => {
    const found = await told(parent, 'ChildCheckedIn');
    return found.PUSH.status === 'SENT' && !found.EMAIL;
  });
  await dispatch.sendDue();
  await delay(300);
  assert.equal(phone.got().length, 1);
});

test('NOTIF-004 — everything off and quiet hours: the safety alert arrives by each channel', async () => {
  const { id, child, desk, parent, manager } = await nursery();
  const phone = browser();
  ok(await subscribe(parent, phone), 201);
  await quietAllDay(id);
  ok(await choose(parent, ...all(false)));
  await alarm(desk, child);
  const rows = await told(parent, 'UnauthorizedPickupAttempted');
  assert.deepEqual(statuses(rows), { IN_APP: 'DELIVERED', PUSH: 'SENT' });
  const [push] = phone.got();
  assert.equal(phone.got().length, 1, 'and nothing of the arrival');
  assert.equal(phone.read(push).type, 'UnauthorizedPickupAttempted');
  assert.equal(push.headers.Urgency, 'high');
  const count = await kf.sql(
    `SELECT count(*)::int AS n FROM notifications WHERE user_id = $1 AND category <> 'SAFETY'`,
    [parent.user.id],
  );
  assert.equal(count[0].n, 0);

  const pinned = '/notifications?filter[unacknowledged]=true';
  const { body } = await parent.get(pinned);
  assert.equal(body.meta.unacknowledged_count, 1);
  const path = `/notifications/${body.data[0].id}/acknowledge`;
  refused(await manager.post(path), 404);
  const done = ok(await parent.post(path));
  assert.ok(done.acknowledged_at && done.read_at);
  assert.equal(done.child.id, child.id);
  assert.equal(
    ok(await parent.post(path)).acknowledged_at,
    done.acknowledged_at,
    'the first counts',
  );
  const after = await parent.get(pinned);
  assert.deepEqual([after.body.data, after.body.meta.unacknowledged_count], [[], 0]);
});

test('only a safety alert is acknowledged', async () => {
  const { child, desk, parent } = await nursery();
  ok(await gate(desk, child, 'CHECK_IN'), 201);
  const { IN_APP: row } = await told(parent, 'ChildCheckedIn');
  refused(await parent.post(`/notifications/${row.id}/acknowledge`), 422, 'VALIDATION_FAILED');
});

test('NOTIF-001 AC1, AC2 — a provider is down: retries, dead letter, alert, and the app shows it', async (t) => {
  const { child, desk, parent } = await nursery();
  const phone = browser();
  ok(await subscribe(parent, phone), 201);
  answers.set(phone.endpoint, 503);
  ok(await choose(parent, { category: 'ATTENDANCE', channel: 'EMAIL', enabled: true }));
  const transport = kf.app.get(MailTransport, { strict: false });
  const { mock } = t.mock.method(transport, 'send', () => Promise.reject(new Error('421 down')));
  await alarm(desk, child);
  const rows = await told(parent, 'ChildCheckedIn');
  assert.deepEqual(statuses(rows), { IN_APP: 'DELIVERED', PUSH: 'FAILED', EMAIL: 'FAILED' });
  const tried = mock.calls.filter(({ arguments: [to, mail] }) =>
    [to === parent.user.email, /inbox/.test(mail.text)].every(Boolean),
  );
  assert.equal(tried.length, 8);
  const queues = kf.app.get(QueueRegistry, { strict: false });
  for (const channel of ['EMAIL', 'PUSH']) {
    const dead = await queues
      .deadLetterQueue(`notifications-${channel.toLowerCase()}`)
      .getWaiting();
    const entry = dead.find(({ data }) => data.data.notificationId === rows[channel].id);
    assert.equal(entry.data.attemptsMade, 8);
    assert.deepEqual(Object.keys(entry.data.data).sort(), ['notificationId', 'tenantId']);
  }
  const heard = errors('a notification was not delivered').map((it) => it.notificationId);
  assert.ok(heard.includes(rows.EMAIL.id) && heard.includes(rows.PUSH.id));

  // NOTIF-004 AC3.
  const safety = await told(parent, 'UnauthorizedPickupAttempted');
  assert.deepEqual(statuses(safety), { IN_APP: 'DELIVERED', PUSH: 'FAILED' });
  assert.equal(
    errors('a safety alert was not delivered').filter((it) => it.notificationId === safety.PUSH.id)
      .length,
    1,
  );
  await until('alert for the email', () => errors('a safety alert was not delivered by email')[0]);
});

test('NOTIF-003 — old notifications go, and a safety alert waits for its acknowledgment', async () => {
  const { child, desk, parent } = await nursery();
  await alarm(desk, child);
  await told(parent, 'UnauthorizedPickupAttempted');
  await told(parent, 'ChildCheckedIn');
  const cleanup = kf.app.get(NotificationCleanup, { strict: false });
  const later = (days) => new Date(Date.now() + days * 86_400_000);
  const left = async () => (await parent.get('/notifications')).body.data.map(({ type }) => type);
  await cleanup.run(later(89));
  assert.equal((await left()).length, 2);
  await cleanup.run(later(91));
  assert.deepEqual(await left(), ['UnauthorizedPickupAttempted']);
  const [{ id }] = (await parent.get('/notifications')).body.data;
  ok(await parent.post(`/notifications/${id}/acknowledge`));
  await cleanup.run(later(91));
  assert.deepEqual(await left(), []);
});

test('the link leads to the app that the person opens', () => {
  assert.equal(inboxOf(['PARENT']), '/parent/inbox');
  assert.equal(inboxOf(['PARENT', 'TEACHER']), '/teacher/inbox');
  for (const role of ['OWNER', 'BRANCH_MANAGER', 'RECEPTIONIST', 'ACCOUNTANT'])
    assert.equal(inboxOf([role, 'PARENT']), '/console/inbox');
});
