/**
 * KF-S3-ATT-009, KF-S3-QA-003 — who hears about attendance, and every way in which a
 * pickup is refused. NEEDS POSTGRESQL, REDIS AND MAILPIT.
 *
 * Run: pnpm --filter @kf/api test:auth
 */
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';

import { DayClose } from '../dist/modules/attendance/application/day-close.js';
import { AttendanceWorkerModule } from '../dist/modules/attendance/index.js';
import { CommunicationWorkerModule } from '../dist/modules/communication/index.js';
import { MailWorkerModule } from '../dist/shared-kernel/mail/mail.module.js';
import { OutboxWorkerModule } from '../dist/shared-kernel/outbox/outbox.module.js';
import { uniq } from './isolation/coverage.mjs';
import { attendanceKit, noonZone } from './support/attendance.mjs';
import { authHarness } from './support/auth-harness.mjs';
import { nurseryKit, ok, refused } from './support/nursery.mjs';

const HOUR = 3_600_000;
const kf = authHarness();
const { nursery: anyNursery } = nurseryKit(kf);
const { gate, offline, sync, pickupOf, eventRows } = attendanceKit(kf);
// With the worker in the same process.
before(() =>
  kf.start([
    AttendanceWorkerModule,
    CommunicationWorkerModule,
    MailWorkerModule,
    OutboxWorkerModule,
  ]),
);
after(() => kf.stop());
beforeEach(() => kf.clearRateLimits());

/** Where it is noon, with somebody at the desk. */
async function nursery() {
  const place = await anyNursery({ seats: 30 });
  await kf.sql('UPDATE branches SET timezone = $2 WHERE id = $1', [place.branch, noonZone()]);
  const desk = await place.as('RECEPTIONIST', { branchId: place.branch });
  /** A child with a mother who has an account and an address of her own. */
  const family = async () => {
    const email = `${uniq('mother')}@example.test`;
    const child = await place.admit({
      guardians: [
        {
          profile: { full_name: 'Mona Ali', phone: '+201001234567', email },
          relationship: 'MOTHER',
          is_primary: true,
        },
      ],
    });
    return { child, email, parent: await place.parentOf(child.id) };
  };
  return { ...place, desk, family };
}
const told = (user) =>
  kf.sql('SELECT * FROM notifications WHERE user_id = $1 ORDER BY id', [user.id]);
/** What a person was told, once there are `count`, and nothing after that. */
async function notices(user, count) {
  for (let i = 0; i < 150 && (await told(user)).length < count; i++) await delay(100);
  const rows = await told(user);
  assert.equal(rows.length, count, rows.map(({ type }) => type).join());
  return rows;
}

test('ATT-009 AC1 — a parent hears of an arrival within 30 seconds, once', async () => {
  const { desk, family, as, manager } = await nursery();
  const [{ child, parent }, stranger] = [await family(), await family()];
  const receipt = ok(await gate(desk, child, 'CHECK_IN'), 201);
  const [notice] = await notices(parent.user, 1);
  assert.ok(notice.created_at - Date.parse(receipt.occurred_at) < 30_000);
  assert.deepEqual(
    [notice.type, notice.category, notice.channel, notice.status, notice.read_at],
    ['ChildCheckedIn', 'ATTENDANCE', 'IN_APP', 'DELIVERED', null],
  );
  assert.equal(notice.data.entry_id, receipt.id);
  assert.doesNotMatch(JSON.stringify(notice.data), /Laila|ليلى/, 'ids, no names');

  const uncle = await pickupOf(child);
  ok(await gate(desk, child, 'CHECK_OUT', { pickup_person_id: uncle }), 201);
  const rows = await notices(parent.user, 2);
  assert.equal(rows[1].type, 'ChildCheckedOut');
  assert.equal((await told(stranger.parent.user)).length, 0);
  assert.equal((await told(manager.user)).length, 0);
  assert.equal((await told((await as('OWNER')).user)).length, 0);
});

test('ATT-009 — the manager hears of a late pickup and of a day without a check-out', async () => {
  const { desk, family, branch, manager } = await nursery();
  const [late, forgotten] = [await family(), await family()];
  await kf.sql("UPDATE branches SET closing_time = '01:00' WHERE id = $1", [branch]);
  for (const { child } of [late, forgotten]) ok(await gate(desk, child, 'CHECK_IN'), 201);
  const person = await pickupOf(late.child);
  ok(await gate(desk, late.child, 'CHECK_OUT', { pickup_person_id: person }), 201);
  await notices(manager.user, 1);
  await kf.app.get(DayClose).closeDue(new Date(Date.now() + 24 * HOUR));
  const rows = await notices(manager.user, 2);
  assert.deepEqual(
    rows.map(({ type }) => type),
    ['LatePickupFlagged', 'AttendanceDayClosed'],
  );
  const { attendance_day_id: day } = (await eventRows(forgotten.child))[0];
  const correction = {
    kind: 'ADD',
    direction: 'CHECK_OUT',
    occurred_at: new Date().toISOString(),
    presented_person: 'Mona',
    reason: 'She called',
  };
  ok(await manager.post(`/attendance-days/${day}/amendments`, correction), 201);
  const heard = await notices(forgotten.parent.user, 2);
  assert.equal(heard[1].type, 'AttendanceAmended');
});

test('ATT-009 AC2 — a safety alert ignores the choices of a person and quiet hours', async () => {
  const { id, desk, family, manager } = await nursery();
  const { child, email, parent } = await family();
  await kf.sql(
    `UPDATE tenant_settings SET quiet_hours_start = '00:00', quiet_hours_end = '23:59'
      WHERE tenant_id = $1`,
    [id],
  );
  const choose = (category, channel) =>
    kf.sql(
      `INSERT INTO notification_preferences (tenant_id, user_id, category, channel, enabled)
       VALUES ($1, $2, $3::notification_category, $4::notification_channel, false)`,
      [id, parent.user.id, category, channel],
    );
  for (const channel of ['IN_APP', 'PUSH', 'EMAIL', 'SMS']) {
    await choose('ATTENDANCE', channel);
    await assert.rejects(choose('SAFETY', channel), /notification_preferences_safety_check/);
  }
  ok(await gate(desk, child, 'CHECK_IN'), 201);
  refused(
    await gate(desk, child, 'CHECK_OUT', { presented_person: 'Hassan' }),
    403,
    'PICKUP_NOT_AUTHORIZED',
  );
  const [alarm] = await notices(parent.user, 1);
  assert.deepEqual([alarm.type, alarm.category], ['UnauthorizedPickupAttempted', 'SAFETY']);
  assert.equal((await notices(manager.user, 1))[0].category, 'SAFETY');
  const [mail] = await kf.mail(email, 1);
  assert.match(mail.Subject, /تنبيه سلامة/);
  assert.match(mail.Text, /لم يخرج من الحضانة/);
  const [toManager] = await kf.mail(manager.user.email, 1);
  assert.match(toManager.Text, /راجع المحاولة/);
});

test('ATT-009 — without a branch manager, the owner hears it', async () => {
  const { id, desk, family, as, manager } = await nursery();
  const owner = await as('OWNER');
  const { child } = await family();
  await kf.sql(`UPDATE users SET status = 'DEACTIVATED' WHERE id = $1 AND tenant_id = $2`, [
    manager.user.id,
    id,
  ]);
  ok(await gate(desk, child, 'CHECK_IN'), 201);
  refused(await gate(desk, child, 'CHECK_OUT', { presented_person: 'X' }), 403);
  await notices(owner.user, 1);
  assert.equal((await told(manager.user)).length, 0);
});

// KF-S3-QA-003. `change` is what happened to the person since the gate last looked.
const APPROVED = { approved_at: new Date(), is_active: true };
const REVOKED = 'UPDATE authorized_pickups SET is_active = false WHERE id = $1';
const DENIALS = [
  { name: 'waits for approval', columns: {} },
  { name: 'was revoked', columns: { ...APPROVED, is_active: false } },
  { name: 'was removed', columns: { ...APPROVED, is_active: false, deleted_at: new Date() } },
  { name: 'has a permission that ended', columns: { ...APPROVED, valid_until: '2026-01-01' } },
  { name: 'is on the list of another child', columns: APPROVED, ofSibling: true },
  { name: 'is not known', columns: null },
  { name: 'was revoked after the gate got its list', columns: APPROVED, change: REVOKED },
];

test('QA-003 — each refusal: one record, one alarm, and the child is not checked out', async () => {
  const { id, desk, family, manager } = await nursery();
  const { child: sibling } = await family();
  let alarms = 0;
  for (const isOffline of [false, true])
    for (const { name, columns, ofSibling, change } of DENIALS) {
      await kf.clearRateLimits();
      const label = `${isOffline ? 'offline' : 'online'}: the person ${name}`;
      const { child, email, parent } = await family();
      if (isOffline) ok(await sync(desk, [offline(child, 'CHECK_IN', 2)]));
      else ok(await gate(desk, child, 'CHECK_IN'), 201);
      const person = columns && (await pickupOf(ofSibling ? sibling : child, columns));
      if (change) await kf.sql(change, [person]);
      const who = person ? { pickup_person_id: person } : { presented_person: 'Hassan' };

      if (isOffline) {
        const attempt = [offline(child, 'CHECK_OUT', 1, who)];
        const [first] = ok(await sync(desk, attempt));
        assert.deepEqual([first.result, first.code], ['PENDING_REVIEW', 'PICKUP_NOT_AUTHORIZED']);
        // The device never got the answer.
        assert.equal(ok(await sync(desk, attempt))[0].result, 'DUPLICATE', label);
      } else refused(await gate(desk, child, 'CHECK_OUT', who), 403, 'PICKUP_NOT_AUTHORIZED');

      const records = (await kf.auditRows(id, 'SEC-SAFE-001')).filter(
        (row) => row.entity_id === child.id,
      );
      assert.equal(records.length, 1, label);
      const outs = (await eventRows(child)).filter(({ direction }) => direction === 'CHECK_OUT');
      assert.deepEqual(
        outs.map((row) => row.sync_status),
        isOffline ? ['PENDING_REVIEW'] : [],
        label,
      );
      const [day] = ok(await manager.get(`/children/${child.id}/attendance-days`));
      assert.equal(day.state, 'present', label);

      // The arrival and the alarm, in whichever order the worker got to them.
      const heard = (await notices(parent.user, 2)).map(({ category }) => category);
      assert.deepEqual(heard.sort(), ['ATTENDANCE', 'SAFETY'], label);
      await notices(manager.user, ++alarms);
      const [{ Text: text }] = await kf.mail(email, 1);
      // People of another family are not named.
      assert.equal(text.includes('Samir'), person !== null && !ofSibling, label);
      assert.equal(text.includes('لا يمكننا تأكيد'), isOffline, label);
    }
});
