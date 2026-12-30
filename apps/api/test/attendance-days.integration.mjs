/**
 * KF-S3-ATT-005 to -008 — closing days, corrections, who is here now, and the history.
 * NEEDS POSTGRESQL AND REDIS.
 *
 * Run: pnpm --filter @kf/api test:auth
 */
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';

import { DayClose } from '../dist/modules/attendance/application/day-close.js';
import { AttendanceWorkerModule } from '../dist/modules/attendance/index.js';
import { ago, attendanceKit, noonZone } from './support/attendance.mjs';
import { authHarness } from './support/auth-harness.mjs';
import { nurseryKit, ok, refused } from './support/nursery.mjs';

const HOUR = 3_600_000;
const kf = authHarness();
const { nursery: anyNursery, eventsOf } = nurseryKit(kf);
const { gate, pickupOf, eventRows } = attendanceKit(kf);
before(() => kf.start([AttendanceWorkerModule]));
after(() => kf.stop());
beforeEach(() => kf.clearRateLimits());

/** Where it is noon, so that an hour ago is today. */
async function nursery(options) {
  const place = await anyNursery(options);
  await kf.sql('UPDATE branches SET timezone = $2 WHERE id = $1', [place.branch, noonZone()]);
  return place;
}
const closeTomorrow = () => kf.app.get(DayClose).closeDue(new Date(Date.now() + 24 * HOUR));
const amend = (client, dayId, body) =>
  client.post(`/attendance-days/${dayId}/amendments`, { reason: 'As the camera shows', ...body });
const dayOf = async (client, child) =>
  ok(await client.get(`/children/${child.id}/attendance-days`))[0];
async function checkIn(client, child) {
  const receipt = ok(await gate(client, child, 'CHECK_IN'), 201);
  return { day: receipt.attendance_day_id, entry: receipt.id };
}

test('ATT-005 — yesterday closes; who never left is flagged and no check-out is invented', async () => {
  const { id, admit, as, branch, manager } = await nursery();
  const desk = await as('RECEPTIONIST', { branchId: branch });
  const [left, forgotten] = [await admit(), await admit()];
  await checkIn(desk, left);
  ok(await gate(desk, left, 'CHECK_OUT', { pickup_person_id: await pickupOf(left) }), 201);
  await checkIn(desk, forgotten);

  await kf.app.get(DayClose).closeDue();
  assert.equal((await dayOf(manager, left)).status, 'OPEN', 'today stays open');

  await closeTomorrow();
  await closeTomorrow();
  const [good, bad] = [await dayOf(manager, left), await dayOf(manager, forgotten)];
  assert.deepEqual([good.status, good.needs_review, good.state], ['CLOSED', false, 'left']);
  assert.deepEqual([bad.status, bad.needs_review, bad.state], ['CLOSED', true, 'present']);
  assert.equal((await eventRows(forgotten)).length, 1);
  const flagged = ok(await manager.get('/attendance-days?filter[needs_review]=true'));
  assert.deepEqual(
    flagged.map(({ child }) => child.id),
    [forgotten.id],
  );
  // Twice, and still one event and one line in the audit log.
  assert.deepEqual(await eventsOf(id, 'AttendanceDayClosed'), [
    { branch_id: branch, date: good.date, closed_count: 2, needs_review_count: 1 },
  ]);
  const audits = await kf.auditRows(id, 'ATTENDANCE-DAY-CLOSED');
  assert.equal(audits.length, 1);
  assert.equal(audits[0].actor_id, null);
});

test('ATT-006 — the manager’s correction completes a closed day; the event stays', async () => {
  const { id, admit, as, branch, manager } = await nursery();
  const desk = await as('RECEPTIONIST', { branchId: branch });
  const child = await admit();
  const uncle = await pickupOf(child);
  const { day, entry } = await checkIn(desk, child);
  await closeTomorrow();
  const [original] = await eventRows(child);

  const earlier = ok(
    await amend(manager, day, {
      kind: 'CORRECT',
      entry_id: entry,
      direction: 'CHECK_IN',
      occurred_at: ago(3),
    }),
    201,
  );
  assert.equal(earlier.status, 'APPROVED');
  assert.equal(earlier.decided_by.id, manager.user.id);
  assert.equal((await dayOf(manager, child)).needs_review, true);

  const out = { kind: 'ADD', direction: 'CHECK_OUT', occurred_at: ago(1) };
  refused(await amend(manager, day, out), 422, 'VAL_PICKUP_PERSON_REQUIRED');
  ok(await amend(manager, day, { ...out, pickup_person_id: uncle }), 201);
  const after = await dayOf(manager, child);
  assert.deepEqual([after.needs_review, after.state, after.status], [false, 'left', 'CLOSED']);
  assert.deepEqual(
    after.entries.map((it) => [it.id === earlier.id, it.is_amended, it.pickup_person?.full_name]),
    [
      [true, true, undefined],
      [false, true, 'Samir'],
    ],
  );

  // Without the check-out it waits for the manager again.
  ok(await amend(manager, day, { kind: 'VOID', entry_id: after.entries[1].id }), 201);
  assert.equal((await dayOf(manager, child)).needs_review, true);

  assert.deepEqual(await eventRows(child), [original]);
  const detail = ok(await manager.get(`/attendance-days/${day}`));
  assert.equal(detail.events[0].recorded_by.id, desk.user.id);
  assert.deepEqual(
    detail.amendments.map(({ kind, entry_id: target }) => [kind, target]),
    [
      ['CORRECT', entry],
      ['ADD', null],
      ['VOID', after.entries[1].id],
    ],
  );
  assert.equal((await eventsOf(id, 'AttendanceAmended')).length, 3);
  assert.equal((await kf.auditRows(id, 'ATTENDANCE-AMENDMENT-APPROVED')).length, 3);
});

test('ATT-006 — other staff ask; it counts once the manager approves', async () => {
  const { id, admit, as, branch, room, manager } = await nursery();
  const teacher = await as('TEACHER', { classroomId: room });
  const desk = await as('RECEPTIONIST', { branchId: branch });
  const child = await admit();
  const { day, entry } = await checkIn(desk, child);
  const correct = (hours) => ({
    kind: 'CORRECT',
    entry_id: entry,
    direction: 'CHECK_IN',
    occurred_at: ago(hours),
  });
  const first = ok(await amend(teacher, day, correct(2)), 201);
  const second = ok(await amend(desk, day, correct(3)), 201);
  const third = ok(await amend(desk, day, { kind: 'VOID', entry_id: entry }), 201);
  assert.deepEqual([first.status, first.decided_by], ['PENDING', null]);
  assert.equal((await dayOf(teacher, child)).entries[0].id, entry, 'nothing changed yet');

  const queue = ok(await manager.get('/attendance-amendments?filter[status]=PENDING'));
  assert.deepEqual(
    queue.map(({ amendment }) => amendment.id),
    [first.id, second.id, third.id],
  );
  assert.equal(queue[0].day.child.id, child.id);
  refused(await desk.get('/attendance-amendments'), 403, 'PERMISSION_DENIED');
  const decide = (client, { id: it }, verb, body) =>
    client.post(`/attendance-amendments/${it}/${verb}`, body);
  refused(await decide(teacher, first, 'approve'), 403, 'PERMISSION_DENIED');

  for (let i = 0; i < 2; i++)
    assert.equal(ok(await decide(manager, first, 'approve')).status, 'APPROVED');
  assert.equal((await dayOf(teacher, child)).entries[0].id, first.id);
  // The others were about an entry that is not there any more.
  refused(await decide(manager, second, 'approve'), 409, 'STATE_TRANSITION_INVALID');
  refused(await decide(manager, second, 'reject', { reason: ' ' }), 422, 'VALIDATION_FAILED');
  const rejected = ok(await decide(manager, second, 'reject', { reason: 'Done already' }));
  assert.deepEqual([rejected.status, rejected.decision_note], ['REJECTED', 'Done already']);
  refused(await decide(manager, second, 'approve'), 409, 'STATE_TRANSITION_INVALID');
  for (const [step, count] of [
    ['REQUESTED', 3],
    ['APPROVED', 1],
    ['REJECTED', 1],
  ])
    assert.equal((await kf.auditRows(id, `ATTENDANCE-AMENDMENT-${step}`)).length, count, step);
});

test('ATT-006 — a correction has to make sense', async () => {
  const { admit, as, branch, manager } = await nursery();
  const desk = await as('RECEPTIONIST', { branchId: branch });
  const [child, sibling] = [await admit(), await admit()];
  const { day, entry } = await checkIn(desk, child);
  const other = await checkIn(desk, sibling);
  const add = { kind: 'ADD', direction: 'CHECK_IN', occurred_at: ago(1) };
  const out = { ...add, direction: 'CHECK_OUT' };
  for (const [body, pointer] of [
    [{ ...add, entry_id: entry }, '/entry_id'],
    [{ kind: 'VOID' }, '/entry_id'],
    [{ kind: 'VOID', entry_id: other.entry }, '/entry_id'],
    [{ kind: 'VOID', entry_id: entry, direction: 'CHECK_IN' }, '/direction'],
    [{ ...add, direction: undefined }, '/direction'],
    [{ ...add, occurred_at: undefined }, '/occurred_at'],
    [{ ...add, occurred_at: ago(-1) }, '/occurred_at'],
    [{ ...add, occurred_at: ago(30) }, '/occurred_at'],
    [{ ...add, reason: '  ' }, '/reason'],
    [{ ...out, pickup_person_id: await pickupOf(sibling) }, '/pickup_person_id'],
  ])
    refused(await amend(manager, day, body), 422, 'VALIDATION_FAILED', pointer);
  const clash = await amend(manager, day, add);
  refused(clash, 409, 'ATTENDANCE_SEQUENCE_CONFLICT');
  assert.equal(clash.body.conflict.event_id, entry);
  // Before the check-in, there was nobody to collect.
  refused(
    await amend(manager, day, { ...out, presented_person: 'Hoda' }),
    409,
    'ATTENDANCE_SEQUENCE_CONFLICT',
  );
  assert.equal((await dayOf(manager, child)).entries.length, 1);
});

test('ATT-007 — who is here now, by classroom, for whoever works there', async () => {
  const { id, admit, as, branch, room, manager, parentOf } = await nursery();
  const annex = await kf.classroom(id, branch);
  const desk = await as('RECEPTIONIST', { branchId: branch });
  const teacher = await as('TEACHER', { classroomId: room });
  await as('TEACHER', { classroomId: room });
  const [here, gone, absent] = [await admit(), await admit(), await admit()];
  for (const child of [here, gone]) await checkIn(desk, child);
  ok(await gate(desk, gone, 'CHECK_OUT', { pickup_person_id: await pickupOf(gone) }), 201);

  const path = `/branches/${branch}/presence`;
  const res = await manager.get(path);
  assert.equal(res.headers.get('cache-control'), 'private, no-store');
  const all = ok(res);
  assert.equal(all.children_present, 1);
  assert.deepEqual(all.classrooms.map(({ classroom_id: it }) => it).sort(), [annex, room].sort());
  const mine = all.classrooms.find((it) => it.classroom_id === room);
  assert.deepEqual(
    [mine.children_enrolled, mine.children_present, mine.staff_assigned, mine.children_per_staff],
    [3, 1, 2, 0.5],
  );
  assert.deepEqual(
    mine.children.map((child) => child.id),
    [here.id],
  );
  assert.deepEqual(
    ok(await teacher.get(path)).classrooms.map((it) => it.classroom_id),
    [room],
  );
  assert.deepEqual(ok(await teacher.get(`/classrooms/${room}/roster`)).ratio, {
    children_present: 1,
    staff_assigned: 2,
  });

  // Fresh at the next request, and also for a child who lost the place in the classroom.
  await checkIn(desk, absent);
  await kf.sql("UPDATE children SET classroom_id = NULL, status = 'PAUSED' WHERE id = $1", [
    absent.id,
  ]);
  const later = ok(await manager.get(path));
  assert.equal(later.children_present, 2);
  assert.equal(later.classrooms.at(-1).classroom_id, null);

  const elsewhere = await as('TEACHER', {
    classroomId: await kf.classroom(id, await kf.branch(id)),
  });
  const parent = await parentOf(here.id);
  for (const outsider of [elsewhere, parent])
    refused(await outsider.get(path), 404, 'RESOURCE_NOT_FOUND');
});

test('ATT-007 — a child who moves to another branch while here is still here, and can go home', async () => {
  const { id, admit, as, branch } = await nursery();
  const elsewhere = await kf.branch(id);
  await kf.sql('UPDATE branches SET timezone = $2 WHERE id = $1', [elsewhere, noonZone()]);
  const owner = await as('OWNER');
  const [desk, newDesk] = [
    await as('RECEPTIONIST', { branchId: branch }),
    await as('RECEPTIONIST', { branchId: elsewhere }),
  ];
  const child = await admit();
  const uncle = await pickupOf(child);
  await checkIn(desk, child);
  const { sync_token: before } = ok(await newDesk.get('/sync/state'));
  const move = { branch_id: elsewhere, classroom_id: null };
  ok(await owner.patch(`/children/${child.id}`, move, child.version));

  const present = async (at) => ok(await owner.get(`/branches/${at}/presence`)).children_present;
  assert.deepEqual([await present(branch), await present(elsewhere)], [0, 1]);
  const state = async (since) => {
    const { children } = ok(await newDesk.get(`/sync/state${since ? `?since=${since}` : ''}`));
    return children.find((it) => it.id === child.id).today.state;
  };
  assert.deepEqual([await state(), await state(before)], ['present', 'present']);

  ok(await gate(newDesk, child, 'CHECK_OUT', { pickup_person_id: uncle }), 201);
  assert.deepEqual([await present(elsewhere), await state(before)], [0, 'left']);
});

test('a child who is in the building is not withdrawn before going home', async () => {
  const { admit, as, branch } = await nursery();
  const owner = await as('OWNER');
  const desk = await as('RECEPTIONIST', { branchId: branch });
  const [child, forgotten] = [await admit(), await admit()];
  const withdraw = ({ id, version }) =>
    owner.post(`/children/${id}/withdraw`, { reason: 'Moved' }, version);
  for (const it of [child, forgotten]) await checkIn(desk, it);
  refused(await withdraw(child), 409, 'STATE_TRANSITION_INVALID');
  ok(await gate(desk, child, 'CHECK_OUT', { pickup_person_id: await pickupOf(child) }), 201);
  ok(await withdraw(child));

  // A check-out that nobody recorded does not hold a child here for ever.
  await closeTomorrow();
  ok(await withdraw(forgotten));
});

test('ATT-007 — a child collected late is counted', async () => {
  const { admit, as, branch, manager } = await nursery();
  await kf.sql("UPDATE branches SET closing_time = '02:00' WHERE id = $1", [branch]);
  const desk = await as('RECEPTIONIST', { branchId: branch });
  const child = await admit();
  await checkIn(desk, child);
  const receipt = ok(
    await gate(desk, child, 'CHECK_OUT', { pickup_person_id: await pickupOf(child) }),
    201,
  );
  assert.equal(receipt.is_late_pickup, true);
  assert.equal(ok(await manager.get(`/branches/${branch}/presence`)).late_pickups_today, 1);
});

test('ATT-008 — the days of a branch and of a child, for whoever may see them', async () => {
  const { id, admit, as, branch, room, manager, parentOf } = await nursery();
  const desk = await as('RECEPTIONIST', { branchId: branch });
  const [child, other] = [await admit(), await admit()];
  const { day } = await checkIn(desk, child);
  await checkIn(desk, other);
  ok(await gate(desk, child, 'CHECK_OUT', { pickup_person_id: await pickupOf(child) }), 201);
  const idsOf = async (client, query = '') =>
    ok(await client.get(`/attendance-days${query}`)).map((it) => it.child.id);

  const parent = await parentOf(child.id);
  assert.deepEqual(await idsOf(parent), [child.id]);
  assert.equal((await dayOf(parent, child)).entries[1].pickup_person.full_name, 'Samir');
  refused(await parent.get(`/children/${other.id}/attendance-days`), 404, 'RESOURCE_NOT_FOUND');
  refused(await parent.get(`/attendance-days/${day}`), 403, 'SCOPE_DENIED');

  const accountant = await as('ACCOUNTANT');
  assert.equal((await idsOf(accountant)).length, 2);
  assert.equal((await dayOf(accountant, child)).entries[1].pickup_person, null);
  assert.doesNotMatch(
    JSON.stringify((await accountant.get(`/attendance-days/${day}`)).body),
    /Samir/,
  );

  assert.equal((await idsOf(manager, `?filter[classroom_id]=${room}`)).length, 2);
  assert.deepEqual(await idsOf(manager, '?filter[date]=2020-01-01'), []);
  const first = await manager.get('/attendance-days?limit=1');
  assert.equal(ok(first).length, 1);
  const cursor = first.body.meta.next_cursor;
  const second = await manager.get(`/attendance-days?limit=1&cursor=${cursor}`);
  assert.notEqual(ok(second)[0].id, ok(first)[0].id);
  assert.equal(second.body.meta.next_cursor, null);

  // Two branches: today is not the same day everywhere, so it has to be said which.
  const owner = await as('OWNER');
  const [lone] = [await kf.branch(id)];
  refused(await owner.get('/attendance-days'), 422, 'VALIDATION_FAILED', '/filter[branch_id]');
  assert.deepEqual(await idsOf(owner, `?filter[branch_id]=${lone}`), []);
  assert.equal((await idsOf(owner, `?filter[branch_id]=${branch}`)).length, 2);

  const foreign = await nursery();
  for (const list of ['attendance-days', 'attendance-amendments'])
    assert.deepEqual(ok(await foreign.manager.get(`/${list}?filter[branch_id]=${branch}`)), []);
});

test('ATT-008 — the history of a child is newest first, within the days asked for', async () => {
  const { id, branch, admit, manager } = await nursery();
  const child = await admit();
  const dates = ['2026-03-01', '2026-03-02', '2026-03-03'];
  for (const [i, date] of dates.entries())
    await kf.sql(
      `INSERT INTO attendance_days (id, tenant_id, child_id, branch_id, date, updated_at)
       VALUES (overlay(gen_random_uuid()::text placing $5 from 1 for 8)::uuid, $1, $2, $3, $4, now())`,
      [id, child.id, branch, date, `0195000${i}`],
    );
  const path = `/children/${child.id}/attendance-days`;
  const read = async (query) => ok(await manager.get(path + query)).map(({ date }) => date);
  assert.deepEqual(await read(''), dates.toReversed());
  assert.deepEqual(await read('?filter[from]=2026-03-02&filter[to]=2026-03-02'), ['2026-03-02']);
  const { body } = await manager.get(`${path}?limit=2`);
  assert.deepEqual(await read(`?limit=2&cursor=${body.meta.next_cursor}`), ['2026-03-01']);
  refused(await manager.get(`${path}?filter[from]=March`), 422, 'VALIDATION_FAILED');
});
