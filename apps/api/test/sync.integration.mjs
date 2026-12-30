/**
 * KF-S3-SYNC-001 to -006 — events recorded offline, the queue of what waits, and what a
 * device gets to work offline. NEEDS POSTGRESQL AND REDIS.
 *
 * Run: pnpm --filter @kf/api test:auth
 */
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { DayClose } from '../dist/modules/attendance/application/day-close.js';
import { AttendanceWorkerModule } from '../dist/modules/attendance/index.js';
import { ago, attendanceKit, noonZone } from './support/attendance.mjs';
import { authHarness } from './support/auth-harness.mjs';
import { nurseryKit, ok, others, refused } from './support/nursery.mjs';

const HOUR = 3_600_000;
const kf = authHarness();
const { nursery: anyNursery, eventsOf } = nurseryKit(kf);
const { gate, offline, sync, pickupOf, eventRows } = attendanceKit(kf);
before(() => kf.start([AttendanceWorkerModule]));
after(() => kf.stop());
beforeEach(() => kf.clearRateLimits());

/** Where it is noon, with somebody at the desk. */
async function nursery(options) {
  const place = await anyNursery(options);
  await kf.sql('UPDATE branches SET timezone = $2 WHERE id = $1', [place.branch, noonZone()]);
  return { ...place, desk: await place.as('RECEPTIONIST', { branchId: place.branch }) };
}
const short = ({ result, code, first_result: first }) =>
  [result, code, first].filter((it) => it !== undefined).join(' ');
const dayOf = async (client, child) =>
  ok(await client.get(`/children/${child.id}/attendance-days`))[0];
const review = (client, id, decision, more = {}) =>
  client.post(`/attendance-events/${id}/review`, { decision, reason: 'Seen on camera', ...more });

test('SYNC-001, -002 — one answer per event; sent again, nothing changes', async () => {
  const { id, admit, desk, manager } = await nursery();
  const foreign = await (await nursery()).admit();
  const [fine, known, stranger] = [await admit(), await admit(), await admit()];
  const uncle = await pickupOf(fine);
  const waiting = await pickupOf(known, {});
  ok(await gate(desk, stranger, 'CHECK_IN'), 201);
  const events = [
    // Not in the order in which they happened.
    offline(fine, 'CHECK_OUT', 1, { pickup_person_id: uncle }),
    offline(fine, 'CHECK_IN', 3),
    offline(known, 'CHECK_IN', 3),
    offline(known, 'CHECK_OUT', 1, { pickup_person_id: waiting }),
    offline(stranger, 'CHECK_IN', 2),
    { client_event_id: randomUUID(), child_id: fine.id, direction: 'SIDEWAYS' },
    offline(foreign, 'CHECK_IN', 1),
  ];
  const key = randomUUID();
  const first = await sync(desk, events, { key });
  const results = ok(first);
  assert.deepEqual(
    results.map((it) => it.client_event_id),
    events.map((it) => it.client_event_id),
  );
  assert.deepEqual(results.map(short), [
    'APPLIED',
    'APPLIED',
    'APPLIED',
    'PENDING_REVIEW PICKUP_NOT_AUTHORIZED',
    'PENDING_REVIEW ATTENDANCE_SEQUENCE_CONFLICT',
    'REJECTED VALIDATION_FAILED',
    'REJECTED RESOURCE_NOT_FOUND',
  ]);
  assert.deepEqual(
    results.map((it) => 'server_event_id' in it),
    [true, true, true, true, true, false, false],
  );
  // QA-002: a child of another nursery is no plain mistake.
  assert.deepEqual(
    (await kf.auditRows(id, 'SEC-PERM-003')).map((row) => row.entity_id),
    [foreign.id],
  );

  const replay = await sync(desk, events, { key });
  // The body has the same clock reading only when it is the same body.
  refused(replay, 409, 'DUPLICATE_RESOURCE');
  // As after 48 hours: a new key, and still no new rows.
  const again = ok(await sync(desk, events));
  assert.deepEqual(again.map(short), [
    'DUPLICATE SYNC_DUPLICATE APPLIED',
    'DUPLICATE SYNC_DUPLICATE APPLIED',
    'DUPLICATE SYNC_DUPLICATE APPLIED',
    'DUPLICATE SYNC_DUPLICATE PENDING_REVIEW',
    'DUPLICATE SYNC_DUPLICATE PENDING_REVIEW',
    'REJECTED VALIDATION_FAILED',
    'REJECTED RESOURCE_NOT_FOUND',
  ]);
  assert.deepEqual(
    again.map((it) => it.server_event_id),
    results.map((it) => it.server_event_id),
  );
  assert.equal((await eventRows(fine)).length, 2);
  assert.equal((await eventRows(known)).length, 2);

  // BR-01 at sync time: the child still counts as here, and there is one alarm.
  assert.equal((await dayOf(manager, known)).state, 'present');
  const [alarm, ...more] = await eventsOf(id, 'UnauthorizedPickupAttempted');
  assert.equal(more.length, 0);
  assert.deepEqual(
    [alarm.child_id, alarm.offline, alarm.blocked, alarm.pickup_person_id],
    [known.id, true, false, waiting],
  );
  assert.equal((await kf.auditRows(id, 'SEC-SAFE-001')).length, 1);
});

test('SYNC-002 — the same request again is the same answer', async () => {
  const { admit, desk } = await nursery();
  const events = [offline(await admit(), 'CHECK_IN', 1)];
  const options = { key: randomUUID(), deviceTime: new Date().toISOString() };
  const first = await sync(desk, events, options);
  const replay = await sync(desk, events, { ...options, header: new Date().toISOString() });
  assert.equal(replay.headers.get('idempotency-replayed'), 'true');
  assert.deepEqual(ok(replay), ok(first));
});

test('SYNC-002 — two tabs that send one event at once record it once', async () => {
  const { admit, desk } = await nursery();
  const child = await admit();
  const events = [offline(child, 'CHECK_IN', 1)];
  const answers = await Promise.all(Array.from({ length: 6 }, () => sync(desk, events)));
  assert.deepEqual(answers.map((res) => ok(res)[0].result).sort(), [
    'APPLIED',
    ...Array(5).fill('DUPLICATE'),
  ]);
  assert.equal((await eventRows(child)).length, 1);
});

test('SYNC-003 — two devices within two minutes are one arrival; later is a conflict', async () => {
  const { admit, desk, manager } = await nursery();
  const [close, apart] = [await admit(), await admit()];
  const at = (seconds) => 2 - seconds / 3600;
  const results = ok(
    await sync(desk, [
      offline(close, 'CHECK_IN', at(0)),
      offline(close, 'CHECK_IN', at(40)),
      offline(apart, 'CHECK_IN', at(0)),
      offline(apart, 'CHECK_IN', at(300)),
    ]),
  );
  assert.deepEqual(results.map(short), [
    'APPLIED',
    'DUPLICATE',
    'APPLIED',
    'PENDING_REVIEW ATTENDANCE_SEQUENCE_CONFLICT',
  ]);
  const day = await dayOf(manager, close);
  assert.equal(day.entries.length, 1);
  const { events } = ok(await manager.get(`/attendance-days/${day.id}`));
  assert.equal(events[1].duplicate_of, results[0].server_event_id);
});

test('SYNC-004 — a clock that is hours off is corrected; one that is days off waits', async () => {
  const { admit, desk } = await nursery();
  const [fast, wrong, future] = [await admit(), await admit(), await admit()];
  // Three hours fast: what it calls one hour from now was two hours ago.
  const [{ result }] = ok(
    await sync(desk, [offline(fast, 'CHECK_IN', -1)], {
      // A stored batch carries an old time in its body, and the header the time of now.
      deviceTime: ago(40),
      header: ago(-3),
    }),
  );
  assert.equal(result, 'APPLIED');
  const [row] = await eventRows(fast);
  assert.ok(Math.abs(row.occurred_at - Date.parse(ago(2))) < 10_000, row.occurred_at);
  assert.ok(Math.abs(row.device_recorded_at - Date.parse(ago(-1))) < 10_000);

  const days = ok(await sync(desk, [offline(wrong, 'CHECK_IN', -72)], { deviceTime: ago(-72) }));
  assert.deepEqual(days.map(short), ['PENDING_REVIEW SYNC_CLOCK_SKEW']);
  // Nothing happened in the future.
  ok(await sync(desk, [offline(future, 'CHECK_IN', -1)]));
  assert.ok((await eventRows(future))[0].occurred_at <= new Date());
});

test('SYNC-001 — an event of a colleague is theirs, if they may record there', async () => {
  const { id, admit, desk, as, room, manager } = await nursery();
  const teacher = await as('TEACHER', { classroomId: room });
  const accountant = await as('ACCOUNTANT');
  const children = [await admit(), await admit(), await admit()];
  const by = [teacher.user.id, accountant.user.id, randomUUID()];
  const results = ok(
    await sync(
      desk,
      children.map((child, i) => offline(child, 'CHECK_IN', 1, { recorded_by: by[i] })),
    ),
  );
  assert.deepEqual(results.map(short), [
    'APPLIED',
    'PENDING_REVIEW PERMISSION_DENIED',
    'PENDING_REVIEW PERMISSION_DENIED',
  ]);
  const { events } = ok(
    await manager.get(`/attendance-days/${(await dayOf(manager, children[0])).id}`),
  );
  assert.equal(events[0].recorded_by.id, teacher.user.id);
  assert.equal(events[0].submitted_by.id, desk.user.id);
  const [audit] = await kf.auditRows(id, 'ATTENDANCE-RECORDED');
  assert.equal(audit.actor_id, desk.user.id);
  // Whoever sends it has to reach the child too.
  const elsewhere = await as('TEACHER', {
    classroomId: await kf.classroom(id, await kf.branch(id)),
  });
  assert.deepEqual(ok(await sync(elsewhere, [offline(children[0], 'CHECK_IN', 1)])).map(short), [
    'REJECTED RESOURCE_NOT_FOUND',
  ]);
});

test('SYNC-005 — every event that waits is in the queue until the manager decides', async () => {
  const { id, admit, desk, manager } = await nursery();
  const [child, sibling] = [await admit(), await admit()];
  const uncle = await pickupOf(sibling);
  const [, unnamed, wrong] = ok(
    await sync(desk, [
      offline(child, 'CHECK_IN', 5),
      offline(child, 'CHECK_OUT', 3),
      offline(child, 'CHECK_OUT', 1, { pickup_person_id: uncle }),
    ]),
  );
  const [blocked] = ok(
    await sync(desk, [
      offline(child, 'CHECK_OUT', 2, { presented_person: 'A stranger', blocked_at_gate: true }),
    ]),
  );
  assert.deepEqual([unnamed, wrong, blocked].map(short), [
    'PENDING_REVIEW VAL_PICKUP_PERSON_REQUIRED',
    'PENDING_REVIEW PICKUP_NOT_AUTHORIZED',
    'PENDING_REVIEW PICKUP_NOT_AUTHORIZED',
  ]);
  const queue = async () => ok(await manager.get('/attendance-reviews'));
  const [first] = await queue();
  assert.equal(first.event.id, unnamed.server_event_id);
  assert.equal(first.event.is_decided, false);
  assert.equal(first.day.state, 'present');
  assert.equal((await queue()).length, 3);
  refused(await desk.get('/attendance-reviews'), 403, 'PERMISSION_DENIED');
  refused(await review(desk, unnamed.server_event_id, 'reject'), 403, 'PERMISSION_DENIED');

  // The child stayed, so nobody collected them.
  for (const decision of ['accept', 'amend'])
    refused(
      await review(manager, blocked.server_event_id, decision),
      409,
      'STATE_TRANSITION_INVALID',
    );
  refused(await review(manager, blocked.server_event_id, 'reject', { reason: ' ' }), 422);
  refused(
    await manager.post(`/attendance-events/${blocked.server_event_id}/review`, {
      decision: 'reject',
    }),
    422,
    'VALIDATION_FAILED',
    '/reason',
  );
  const rejected = ok(await review(manager, blocked.server_event_id, 'reject'));
  assert.equal(rejected.day.state, 'present');
  assert.equal(rejected.events.length, 4, 'the record stays');
  refused(
    await review(manager, blocked.server_event_id, 'reject'),
    409,
    'STATE_TRANSITION_INVALID',
  );

  refused(
    await review(manager, unnamed.server_event_id, 'accept'),
    422,
    'VAL_PICKUP_PERSON_REQUIRED',
  );
  refused(
    await review(manager, wrong.server_event_id, 'accept', { direction: 'CHECK_IN' }),
    422,
    'VALIDATION_FAILED',
    '/decision',
  );
  const accepted = ok(await review(manager, wrong.server_event_id, 'accept'));
  assert.equal(accepted.day.state, 'left');
  // On the list of the sibling, so here only a name.
  assert.deepEqual(accepted.day.entries[1].pickup_person, { id: null, full_name: 'Samir' });
  // The child left already, so an earlier departure does not fit.
  const amended = { direction: 'CHECK_OUT', occurred_at: ago(3), presented_person: 'Mona' };
  refused(
    await review(manager, unnamed.server_event_id, 'amend', amended),
    409,
    'ATTENDANCE_SEQUENCE_CONFLICT',
  );
  assert.deepEqual(
    (await queue()).map(({ event }) => event.id),
    [unnamed.server_event_id],
  );
  ok(await review(manager, unnamed.server_event_id, 'reject'));
  assert.deepEqual(await queue(), []);
  assert.equal((await kf.auditRows(id, 'ATTENDANCE-EVENT-REVIEWED')).length, 3);
  const { manager: other } = await nursery();
  refused(await review(other, unnamed.server_event_id, 'reject'), 404, 'RESOURCE_NOT_FOUND');
});

test('SYNC-005 — what comes after the day closed waits, and completes the day when amended', async () => {
  const { admit, desk, manager } = await nursery();
  const child = await admit();
  const person = await pickupOf(child);
  ok(await sync(desk, [offline(child, 'CHECK_IN', 4)]));
  await kf.app.get(DayClose).closeDue(new Date(Date.now() + 24 * HOUR));
  assert.equal((await dayOf(manager, child)).needs_review, true);
  const [late] = ok(
    await sync(desk, [offline(child, 'CHECK_OUT', 2, { pickup_person_id: person })]),
  );
  assert.equal(short(late), 'PENDING_REVIEW STATE_TRANSITION_INVALID');
  const { day } = ok(
    await review(manager, late.server_event_id, 'amend', {
      direction: 'CHECK_OUT',
      occurred_at: ago(1),
      pickup_person_id: person,
    }),
  );
  assert.deepEqual([day.status, day.needs_review, day.state], ['CLOSED', false, 'left']);
  assert.equal(day.entries[1].is_amended, true);
});

test('SYNC-001 — a child who left the nursery meanwhile is not checked in', async () => {
  const { admit, desk, as } = await nursery();
  const child = await admit();
  const owner = await as('OWNER');
  ok(await owner.post(`/children/${child.id}/withdraw`, { reason: 'Moved' }, child.version));
  const [answer] = ok(await sync(desk, [offline(child, 'CHECK_IN', 1)]));
  assert.equal(short(answer), 'PENDING_REVIEW STATE_TRANSITION_INVALID');
});

test('SYNC-006 — everything a gate needs, and afterwards only what changed', async () => {
  const { id, admit, desk, as, branch, room } = await nursery();
  const child = await admit({
    medical_records: [{ category: 'ALLERGY', summary: 'Peanuts', is_alert: true }],
  });
  const other = await admit();
  const uncle = await pickupOf(child, {
    approved_at: new Date(),
    is_active: true,
    national_id_last4: '4567',
    national_id_ciphertext: 'x',
  });
  await pickupOf(child, {});
  await pickupOf(child, { approved_at: new Date(), is_active: false });
  const arrived = ok(await gate(desk, child, 'CHECK_IN'), 201);
  const stateOf = async (client, since, query = '') =>
    ok(await client.get(`/sync/state?${since ? `since=${since}` : ''}${query}`));
  const childIn = (state, { id: it }) => state.children.find((row) => row.id === it);

  const full = await stateOf(desk);
  assert.equal(full.full, true);
  assert.equal(full.pickup_stale_after_minutes, 120);
  assert.equal(full.branch.id, branch);
  assert.deepEqual(
    full.classrooms.map((it) => it.id),
    [room],
  );
  assert.equal(full.children.length, 2);
  const seen = childIn(full, child);
  assert.equal(seen.alerts[0].summary, 'Peanuts');
  assert.deepEqual(seen.today, {
    state: 'present',
    last_event: { event_id: arrived.id, direction: 'CHECK_IN', occurred_at: arrived.occurred_at },
  });
  assert.deepEqual(
    others(seen.pickups).map(({ status, national_id_masked: masked }) => [status, masked]),
    [
      ['active', '••••4567'],
      ['pending_approval', null],
    ],
  );
  assert.doesNotMatch(JSON.stringify(full), /\+20/, 'no phone numbers of people');

  // Six hours later. Nothing below touches `other`.
  const rewind = (hours) =>
    Promise.all(
      ['children', 'authorized_pickups', 'medical_records', 'consents', 'attendance_days'].map(
        (table) =>
          kf.sql(
            `ALTER TABLE ${table} DISABLE TRIGGER USER;
             UPDATE ${table} SET updated_at = now() - interval '${hours} hours' WHERE tenant_id = '${id}';
             ALTER TABLE ${table} ENABLE TRIGGER USER;`,
          ),
      ),
    );
  await rewind(6);
  await kf.sql(
    `ALTER TABLE attendance_events DISABLE TRIGGER USER;
     UPDATE attendance_events SET created_at = now() - interval '6 hours' WHERE tenant_id = '${id}';
     ALTER TABLE attendance_events ENABLE TRIGGER USER;`,
  );
  const quiet = await stateOf(desk, full.sync_token);
  assert.deepEqual([quiet.full, quiet.children, quiet.removed_child_ids], [false, [], []]);

  await kf.sql(
    'UPDATE authorized_pickups SET is_active = false, updated_at = now() WHERE id = $1',
    [uncle],
  );
  const delta = await stateOf(desk, quiet.sync_token);
  assert.deepEqual(
    delta.children.map((it) => it.id),
    [child.id],
  );
  assert.equal(others(childIn(delta, child).pickups).length, 1);

  await rewind(6);
  ok(await gate(desk, other, 'CHECK_IN'), 201);
  const came = await stateOf(desk, delta.sync_token);
  assert.equal(childIn(came, other).today.state, 'present');
  assert.equal(came.children.length, 1);

  ok(await gate(desk, other, 'CHECK_OUT', { pickup_person_id: await pickupOf(other) }), 201);
  const [{ version }] = await kf.sql('SELECT version FROM children WHERE id = $1', [other.id]);
  const owner = await as('OWNER');
  ok(await owner.post(`/children/${other.id}/withdraw`, { reason: 'Moved' }, version));
  assert.deepEqual((await stateOf(desk, came.sync_token)).removed_child_ids, [other.id]);

  // Another person's token, a made-up one and an old one give everything.
  const colleague = await as('RECEPTIONIST', { branchId: branch });
  for (const [client, token] of [
    [colleague, came.sync_token],
    [desk, 'nonsense'],
    [desk, `${came.sync_token}x`],
  ])
    assert.equal((await stateOf(client, token)).full, true);

  const teacher = await as('TEACHER', { classroomId: room });
  const theirs = await stateOf(teacher);
  assert.equal(childIn(theirs, child).pickups[0].national_id_masked, null);
  assert.equal(theirs.children.length, 1);
});

test('SYNC-006 — which branch, and who may ask', async () => {
  const { id, desk, as, branch, manager, admit, parentOf } = await nursery();
  const foreign = await nursery();
  refused(await desk.get(`/sync/state?branch_id=${foreign.branch}`), 403, 'SCOPE_DENIED');
  for (const client of [manager, await parentOf((await admit()).id)])
    refused(await client.get('/sync/state'), 403, 'PERMISSION_DENIED');
  const second = await kf.branch(id);
  const both = await as('RECEPTIONIST', { branchId: branch });
  await kf.grant(both.user, 'RECEPTIONIST', { branchId: second });
  const { access: token } = await kf.signIn(both.user);
  const ask = (query) => kf.request('GET', `/sync/state${query}`, { token });
  refused(await ask(''), 422, 'VALIDATION_FAILED', '/branch_id');
  assert.equal(ok(await ask(`?branch_id=${second}`)).branch.id, second);
  assert.deepEqual(
    ok(await foreign.manager.get(`/attendance-reviews?filter[branch_id]=${branch}`)),
    [],
  );
});

test('SYNC-001 — a full batch of 200 comes back complete and in time', async () => {
  const { admit, desk } = await nursery({ seats: 12 });
  const children = [];
  for (let i = 0; i < 4; i++) children.push(await admit());
  const people = await Promise.all(children.map((child) => pickupOf(child)));
  // In and out, 25 times each, three minutes apart.
  const events = children.flatMap((child, c) =>
    Array.from({ length: 50 }, (_, i) =>
      offline(child, i % 2 ? 'CHECK_OUT' : 'CHECK_IN', 3 - (i * 3) / 60, {
        ...(i % 2 && { pickup_person_id: people[c] }),
      }),
    ),
  );
  const started = Date.now();
  const results = ok(await sync(desk, events));
  assert.ok(Date.now() - started < 30_000, `${Date.now() - started} ms`);
  assert.deepEqual([...new Set(results.map(short))], ['APPLIED']);
  assert.equal(results.length, 200);
  refused(await sync(desk, [...events, offline(children[0], 'CHECK_IN', 0)]), 422);
});
