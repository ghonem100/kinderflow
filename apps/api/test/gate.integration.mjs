/**
 * KF-S3-ATT-003, KF-S3-ATT-004 — checking in and out online. NEEDS POSTGRESQL AND REDIS.
 *
 * Run: pnpm --filter @kf/api test:auth
 */
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { attendanceKit, noonZone } from './support/attendance.mjs';
import { authHarness } from './support/auth-harness.mjs';
import { nurseryKit, ok, refused } from './support/nursery.mjs';
import { PICKUP_CASES } from './support/pickup-cases.mjs';

const kf = authHarness();
const { nursery, eventsOf } = nurseryKit(kf);
const { gate, pickupOf, eventRows } = attendanceKit(kf);
before(() => kf.start());
after(() => kf.stop());
beforeEach(() => kf.clearRateLimits());

test('ATT-003 — a check-in opens the day and shows the alerts to acknowledge', async () => {
  const { id, admit, as, branch } = await nursery();
  const child = await admit({
    medical_records: [
      { category: 'ALLERGY', summary: 'Peanuts', is_alert: true },
      { category: 'DIET', summary: 'No sugar', is_alert: true },
      { category: 'OTHER', summary: 'Not an alert', is_alert: false },
    ],
  });
  const desk = await as('RECEPTIONIST', { branchId: branch });
  const [peanuts, sugar] = child.alerts;
  const before = Date.now();
  const receipt = ok(
    await gate(desk, child, 'CHECK_IN', {
      // The server's clock counts, not this one.
      device_recorded_at: '2020-01-01T00:00:00Z',
      acknowledged_alert_ids: [peanuts.id],
    }),
    201,
  );
  assert.ok(Date.parse(receipt.occurred_at) >= before);
  assert.deepEqual(receipt.alerts, [
    { ...peanuts, acknowledged: true },
    { ...sugar, acknowledged: false },
  ]);
  assert.deepEqual(receipt.child, { id: child.id, name: child.name });
  assert.equal(receipt.is_late_pickup, false);
  assert.deepEqual(await eventsOf(id, 'ChildCheckedIn'), [
    {
      child_id: child.id,
      branch_id: branch,
      entry_id: receipt.id,
      occurred_at: receipt.occurred_at,
    },
  ]);
  const [audit] = await kf.auditRows(id, 'ATTENDANCE-RECORDED');
  assert.equal(audit.entity_id, receipt.id);
  assert.equal(audit.actor_id, desk.user.id);
});

test('ATT-003 AC1 — a second check-in is 409 and carries the first one', async () => {
  const { admit, manager, as, room, branch } = await nursery();
  const child = await admit();
  const desk = await as('RECEPTIONIST', { branchId: branch });
  const teacher = await as('TEACHER', { classroomId: room });
  refused(await gate(manager, child, 'CHECK_IN'), 403, 'PERMISSION_DENIED');
  const first = ok(await gate(teacher, child, 'CHECK_IN'), 201);
  const second = await gate(desk, child, 'CHECK_IN');
  refused(second, 409, 'ATTENDANCE_SEQUENCE_CONFLICT');
  assert.deepEqual(second.body.conflict, {
    event_id: first.id,
    direction: 'CHECK_IN',
    occurred_at: first.occurred_at,
  });
  // Nobody who is not here can be collected.
  const other = await admit();
  const person = await pickupOf(other);
  const third = await gate(desk, other, 'CHECK_OUT', { pickup_person_id: person });
  refused(third, 409, 'ATTENDANCE_SEQUENCE_CONFLICT');
  assert.equal('conflict' in third.body, false);
});

test('ATT-003 AC3 — the same event again gives the first answer, with or without its key', async () => {
  const { admit, as, branch } = await nursery();
  const desk = await as('RECEPTIONIST', { branchId: branch });
  const child = await admit();
  const event = {
    client_event_id: randomUUID(),
    device_recorded_at: new Date().toISOString(),
  };
  const key = randomUUID();
  const first = await gate(desk, child, 'CHECK_IN', event, key);
  const replay = await gate(desk, child, 'CHECK_IN', event, key);
  assert.equal(replay.headers.get('idempotency-replayed'), 'true');
  // As after 48 hours, or when Redis lost it.
  const later = await gate(desk, child, 'CHECK_IN', event);
  assert.equal(later.headers.get('idempotency-replayed'), null);
  for (const res of [replay, later]) assert.deepEqual(ok(res, 201), ok(first, 201));
  assert.equal((await eventRows(child)).length, 1);
  refused(await gate(desk, await admit(), 'CHECK_IN', event), 409, 'DUPLICATE_RESOURCE');
  refused(
    await desk.post('/attendance-events', {
      child_id: child.id,
      direction: 'CHECK_IN',
      client_event_id: randomUUID(),
      device_recorded_at: new Date().toISOString(),
    }),
    400,
    'REQUEST_MALFORMED',
  );
});

test('ATT-003 — ten gates at once check a child in once', async () => {
  const { admit, as, branch } = await nursery();
  const desk = await as('RECEPTIONIST', { branchId: branch });
  const child = await admit();
  const answers = await Promise.all(
    Array.from({ length: 10 }, () => gate(desk, child, 'CHECK_IN')),
  );
  const statuses = answers.map(({ status }) => status).sort();
  assert.deepEqual(statuses, [201, ...Array(9).fill(409)]);
  assert.equal((await eventRows(child)).length, 1);
});

test('ATT-004 — BR-01: who may collect the child, asked at the gate', async () => {
  const { id, admit, as, branch } = await nursery({ seats: 30 });
  const desk = await as('RECEPTIONIST', { branchId: branch });
  const sibling = await admit();
  ok(await gate(desk, sibling, 'CHECK_IN'), 201);
  let alarms = 0;
  // A child who left cannot be checked in at all, so that case is not one of the gate.
  for (const { name, columns, asked, refusal } of PICKUP_CASES.filter((c) => !c.child)) {
    const child = await admit();
    ok(await gate(desk, child, 'CHECK_IN'), 201);
    const person = await pickupOf(child, columns);
    const at = asked === 'sibling' ? sibling : child;
    const res = await gate(desk, at, 'CHECK_OUT', { pickup_person_id: person });
    if (refusal === null) {
      const receipt = ok(res, 201);
      assert.deepEqual(receipt.pickup_person, { id: person, full_name: 'Samir' }, name);
      continue;
    }
    alarms += 1;
    refused(res, 403, 'PICKUP_NOT_AUTHORIZED');
    assert.equal((await eventRows(at)).length, 1, `${name}: no event`);
    const rows = await kf.auditRows(id, 'SEC-SAFE-001');
    assert.equal(rows.length, alarms, name);
    const { diff } = rows.at(-1);
    assert.equal(diff.refusal.after, refusal);
    assert.equal(diff.pickup_person_id.after, person);
    assert.equal(diff.blocked.after, true);
  }
  assert.equal((await eventsOf(id, 'UnauthorizedPickupAttempted')).length, alarms);
});

test('ATT-004 — a stranger is refused by name, once for each attempt', async () => {
  const { id, admit, as, branch } = await nursery();
  const desk = await as('RECEPTIONIST', { branchId: branch });
  const child = await admit();
  ok(await gate(desk, child, 'CHECK_IN'), 201);
  refused(await gate(desk, child, 'CHECK_OUT'), 422, 'VAL_PICKUP_PERSON_REQUIRED');
  assert.equal((await kf.auditRows(id, 'SEC-SAFE-001')).length, 0);

  const attempt = { client_event_id: randomUUID(), presented_person: 'Someone Else' };
  for (let tries = 0; tries < 2; tries += 1)
    refused(await gate(desk, child, 'CHECK_OUT', attempt), 403, 'PICKUP_NOT_AUTHORIZED');
  const rows = await kf.auditRows(id, 'SEC-SAFE-001');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].diff.presented_person.after, 'Someone Else');
  assert.equal(rows[0].diff.refusal.after, 'NOT_ON_LIST');
  const [told] = await eventsOf(id, 'UnauthorizedPickupAttempted');
  assert.equal(told.child_id, child.id);
  assert.equal(JSON.stringify(told).includes('Someone'), false, 'names stay out of the queue');

  // The gate said no before the server could: also with a person who is allowed.
  const blocked = { pickup_person_id: await pickupOf(child), blocked_at_gate: true };
  refused(await gate(desk, child, 'CHECK_OUT', blocked), 403, 'PICKUP_NOT_AUTHORIZED');
  assert.equal((await kf.auditRows(id, 'SEC-SAFE-001')).length, 2);
  assert.equal((await eventRows(child)).length, 1);
});

test('ATT-004 AC2 — a pickup after closing time and grace is flagged', async () => {
  const { id, admit, as, branch } = await nursery({ seats: 5 });
  const desk = await as('RECEPTIONIST', { branchId: branch });
  const collect = async (closedAgo) => {
    await kf.sql(
      `UPDATE branches SET timezone = $2::text, late_pickup_grace_minutes = 10,
              closing_time = date_trunc('minute', now() AT TIME ZONE $2::text)::time WHERE id = $1`,
      [branch, noonZone()],
    );
    const child = await admit();
    ok(await gate(desk, child, 'CHECK_IN'), 201);
    await kf.sql(`UPDATE branches SET closing_time = closing_time - $2::interval WHERE id = $1`, [
      branch,
      closedAgo,
    ]);
    const person = await pickupOf(child);
    return ok(await gate(desk, child, 'CHECK_OUT', { pickup_person_id: person }), 201);
  };
  assert.equal((await collect('5 minutes')).is_late_pickup, false);
  const late = await collect('30 minutes');
  assert.equal(late.is_late_pickup, true);
  assert.ok([30, 31].includes(late.late_by_minutes));
  const [flag, ...rest] = await eventsOf(id, 'LatePickupFlagged');
  assert.equal(flag.entry_id, late.id);
  assert.equal(rest.length, 0);
});
