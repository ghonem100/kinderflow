/**
 * KF-S4-ACT-002 to -004 — what a teacher logs about the children of the classroom.
 * NEEDS POSTGRESQL AND REDIS.
 *
 * Run: pnpm --filter @kf/api test:auth
 */
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { activity, log, logAll, PAYLOADS, syncActivities } from './support/activities.mjs';
import { ago, noonZone } from './support/attendance.mjs';
import { authHarness } from './support/auth-harness.mjs';
import { nurseryKit, ok, refused } from './support/nursery.mjs';

const HOUR = 3_600_000;
const kf = authHarness();
const { nursery: anyNursery, eventsOf } = nurseryKit(kf);
before(() => kf.start());
after(() => kf.stop());
beforeEach(() => kf.clearRateLimits());

/** Where it is noon, with a teacher in the classroom. */
async function nursery(options) {
  const place = await anyNursery(options);
  await kf.sql('UPDATE branches SET timezone = $2 WHERE id = $1', [place.branch, noonZone()]);
  return { ...place, teacher: await place.as('TEACHER', { classroomId: place.room }) };
}
const rowsOf = (child) =>
  kf.sql('SELECT * FROM activity_entries WHERE child_id = $1 ORDER BY id', [child.id]);
const short = ({ result, code }) => [result, code].filter(Boolean).join(' ');
/** As if somebody had approved the report of the day. */
const approve = async (child, by) => {
  const set = (columns) =>
    kf.sql(`UPDATE daily_reports SET ${columns} WHERE child_id = $1`, [child.id]);
  await set(`status = 'DRAFTING'`);
  await set(`status = 'PENDING_REVIEW', content_en = 'A day', content_source = 'TEMPLATE'`);
  await set(`status = 'APPROVED', approved_at = now(), approved_by = '${by.user.id}'`);
};

test('ACT-002, -003 — every type is logged, kept as it was written, and opens the report', async () => {
  const { id, room, admit, teacher } = await nursery();
  const child = await admit();
  for (const type of Object.keys(PAYLOADS)) {
    const entry = ok(await log(teacher, child, type), 201);
    assert.deepEqual(entry.payload, PAYLOADS[type]);
    assert.equal(entry.payload_version, 1);
    assert.equal(entry.classroom_id, room);
    assert.equal(entry.can_edit, true);
    assert.deepEqual(entry.recorded_by, { id: teacher.user.id, display_name: 'Mona' });
  }
  const nap = ok(
    await log(teacher, child, 'NAP', { payload: { started_at: ago(2), ended_at: ago(1) } }),
    201,
  );
  assert.equal(nap.occurred_at, nap.payload.started_at);

  const reports = await kf.sql('SELECT status FROM daily_reports WHERE child_id = $1', [child.id]);
  assert.deepEqual(reports, [{ status: 'EMPTY' }]);
  const events = await eventsOf(id, 'ActivityLogged');
  assert.deepEqual(
    events.map((event) => event.activity_type).sort(),
    [...Object.keys(PAYLOADS).sort(), 'NAP'].sort(),
  );
  // What was noted about a child is not copied into the log.
  const audit = JSON.stringify(await kf.auditRows(id, 'ACTIVITY-LOGGED'));
  assert.equal(audit.includes(PAYLOADS.NOTE.text), false);
});

test('ACT-002 — a wrong payload is refused at its own path, and a dose never comes this way', async () => {
  const { admit, teacher } = await nursery();
  const child = await admit();
  const send = (type, payload, more) => log(teacher, child, type, { payload, ...more });
  refused(await send('MEAL', { meal: 'LUNCH' }), 422, 'VALIDATION_FAILED', '/payload/amount_eaten');
  refused(await send('MOOD', { mood: 'HAPPY', extra: 1 }), 422, 'VALIDATION_FAILED', '/payload');
  refused(
    await send('NAP', { started_at: ago(1), ended_at: ago(2) }),
    422,
    'VALIDATION_FAILED',
    '/payload/ended_at',
  );
  refused(
    await send('MEDICATION_ADMIN', {
      administration_id: randomUUID(),
      medication_name: 'x',
      dose: 'x',
      route: 'x',
    }),
    422,
    'VALIDATION_FAILED',
    '/type',
  );
  assert.deepEqual(await rowsOf(child), []);
});

test('ACT-003 — today or yesterday, and never ahead of the clock', async () => {
  const { admit, teacher } = await nursery();
  const child = await admit();
  const at = (hours) => log(teacher, child, 'MEAL', { occurred_at: ago(hours) });
  const yesterday = ok(await at(24), 201);
  const today = ok(await at(1), 201);
  assert.equal(Date.parse(today.date) - Date.parse(yesterday.date), 24 * HOUR);
  refused(await at(48), 422, 'VALIDATION_FAILED', '/occurred_at');
  refused(await at(-1), 422, 'VALIDATION_FAILED', '/occurred_at');
  refused(
    await log(teacher, child, 'NAP', { payload: { started_at: ago(50), ended_at: ago(49) } }),
    422,
    'VALIDATION_FAILED',
    '/payload/started_at',
  );
});

test('ACT-003 — sent twice, logged once', async () => {
  const { admit, teacher } = await nursery();
  const [child, sibling] = [await admit(), await admit()];
  const body = activity(child);
  const send = (key, more) =>
    teacher.post('/activity-entries', { ...body, ...more }, undefined, { 'idempotency-key': key });
  const key = randomUUID();
  const first = ok(await send(key), 201);
  assert.equal((await send(key)).headers.get('idempotency-replayed'), 'true');
  // As after 48 hours.
  assert.equal(ok(await send(randomUUID()), 201).id, first.id);
  refused(await send(randomUUID(), { child_id: sibling.id }), 409, 'DUPLICATE_RESOURCE');
  refused(
    await send(randomUUID(), { type: 'NOTE', payload: PAYLOADS.NOTE }),
    409,
    'DUPLICATE_RESOURCE',
  );
  // Two taps at the same moment.
  const twin = activity(sibling);
  const twins = await Promise.all(
    [1, 2].map(() =>
      teacher.post('/activity-entries', twin, undefined, { 'idempotency-key': randomUUID() }),
    ),
  );
  assert.equal(new Set(twins.map((res) => ok(res, 201).id)).size, 1);
  assert.equal((await rowsOf(child)).length + (await rowsOf(sibling)).length, 2);
});

test('ACT-003 — only for the children of the classroom', async () => {
  const { id, branch, admit, as, manager, parentOf } = await nursery();
  const child = await admit();
  const other = await as('TEACHER', { classroomId: await kf.classroom(id, branch) });
  refused(await log(other, child), 404, 'RESOURCE_NOT_FOUND');
  refused(await log(manager, child), 403);
  refused(await log(await parentOf(child.id), child), 403);
  assert.deepEqual(await rowsOf(child), []);
});

test('ACT-003 — a whole classroom at once, each child on their own', async () => {
  const { id, room, admit, teacher } = await nursery();
  const stranger = await (await nursery()).admit();
  const [first, second] = [await admit(), await admit()];
  const results = ok(await logAll(teacher, [first, stranger, second]));
  assert.deepEqual(results.map(short), ['APPLIED', 'REJECTED RESOURCE_NOT_FOUND', 'APPLIED']);
  assert.deepEqual(
    results.map((it) => 'server_event_id' in it),
    [true, false, true],
  );
  assert.deepEqual(
    (await kf.auditRows(id, 'SEC-PERM-003')).map((row) => row.entity_id),
    [stranger.id],
  );
  refused(
    await logAll(teacher, [first], { payload: { meal: 'LUNCH' } }),
    422,
    'VALIDATION_FAILED',
    '/payload/amount_eaten',
  );
  const listed = ok(await teacher.get(`/classrooms/${room}/activity-entries`));
  assert.deepEqual(
    listed.map((it) => it.child.id),
    [second.id, first.id],
  );
});

test('ACT-004 — what was recorded offline: times on our clock, one answer each', async () => {
  const { id, room, branch, admit, as, teacher } = await nursery();
  const child = await admit();
  const colleague = await as('TEACHER', { classroomId: room });
  const outsider = await as('TEACHER', { classroomId: await kf.classroom(id, branch) });
  // The tablet is two hours ahead.
  const ahead = 2 * HOUR;
  const at = (hours) => new Date(Date.parse(ago(hours)) + ahead).toISOString();
  const events = [
    activity(child, 'MEAL', { device_recorded_at: at(3) }),
    activity(child, 'NAP', {
      device_recorded_at: at(1),
      payload: { started_at: at(2.5), ended_at: at(1.5) },
    }),
    activity(child, 'MOOD', { device_recorded_at: at(1), recorded_by: colleague.user.id }),
    activity(child, 'MOOD', { device_recorded_at: at(1), recorded_by: outsider.user.id }),
    activity(child, 'MEAL', { device_recorded_at: at(70) }),
    { client_event_id: randomUUID(), child_id: child.id, type: 'MEAL', payload: {} },
  ];
  const deviceTime = new Date(Date.now() + ahead);
  const results = ok(await syncActivities(teacher, events, { deviceTime }));
  assert.deepEqual(results.map(short), [
    'APPLIED',
    'APPLIED',
    'APPLIED',
    'REJECTED SCOPE_DENIED',
    'REJECTED VALIDATION_FAILED',
    'REJECTED VALIDATION_FAILED',
  ]);
  const [meal, nap, mood] = await rowsOf(child);
  const near = (actual, hours) =>
    assert.ok(Math.abs(new Date(actual) - Date.parse(ago(hours))) < 10_000, `${actual}`);
  near(meal.occurred_at, 3);
  near(nap.occurred_at, 2.5);
  near(nap.payload.ended_at, 1.5);
  assert.deepEqual([mood.recorded_by, mood.submitted_by], [colleague.user.id, teacher.user.id]);

  const again = ok(await syncActivities(teacher, events, { deviceTime }));
  assert.deepEqual(again.slice(0, 3).map(short), Array(3).fill('DUPLICATE SYNC_DUPLICATE'));
  assert.deepEqual(
    again.slice(0, 3).map((it) => it.server_event_id),
    [meal.id, nap.id, mood.id],
  );
  assert.equal((await rowsOf(child)).length, 3);

  const lost = [activity(child)];
  const wrongYear = new Date(Date.now() - 400 * 24 * HOUR);
  assert.deepEqual(ok(await syncActivities(teacher, lost, { deviceTime: wrongYear })).map(short), [
    'REJECTED SYNC_CLOCK_SKEW',
  ]);
});

test('ACT-003, FL-07 — a mistake is corrected or removed by whoever made it', async () => {
  const { id, room, admit, as, teacher } = await nursery();
  const child = await admit();
  const colleague = await as('TEACHER', { classroomId: room });
  const entry = ok(await log(teacher, child), 201);
  const path = `/activity-entries/${entry.id}`;
  const payload = { meal: 'LUNCH', amount_eaten: 'SOME' };

  refused(await colleague.patch(path, { payload }, 1), 403, 'SCOPE_DENIED');
  refused(await colleague.delete(path), 403, 'SCOPE_DENIED');
  const [seen] = ok(await colleague.get(`/classrooms/${room}/activity-entries`));
  assert.equal(seen.can_edit, false);

  refused(await teacher.patch(path, { payload }), 400, 'REQUEST_MALFORMED');
  refused(await teacher.patch(path, { payload }, 7), 409, 'VERSION_CONFLICT');
  refused(
    await teacher.patch(path, { payload: PAYLOADS.MOOD }, 1),
    422,
    'VALIDATION_FAILED',
    '/payload/meal',
  );
  refused(
    await teacher.patch(path, { occurred_at: ago(24) }, 1),
    422,
    'VALIDATION_FAILED',
    '/occurred_at',
  );
  const changed = ok(await teacher.patch(path, { payload, occurred_at: ago(1) }, 1));
  assert.deepEqual(changed.payload, payload);
  assert.equal(changed.version, 2);
  assert.deepEqual(ok(await teacher.patch(path, {}, 2)).version, 2);

  assert.equal((await teacher.delete(path)).status, 204);
  refused(await teacher.delete(path), 404, 'RESOURCE_NOT_FOUND');
  assert.deepEqual(ok(await teacher.get(`/classrooms/${room}/activity-entries`)), []);
  const [row] = await rowsOf(child);
  assert.ok(row.deleted_at);
  for (const action of ['ACTIVITY-UPDATED', 'ACTIVITY-REMOVED'])
    assert.equal((await kf.auditRows(id, action)).length, 1, action);
});

test('FL-07 — an approved day takes nothing more', async () => {
  const { room, admit, teacher } = await nursery();
  const child = await admit();
  const entry = ok(await log(teacher, child), 201);
  await approve(child, teacher);
  const path = `/activity-entries/${entry.id}`;
  const refusedAs = 'REPORT_ALREADY_APPROVED';
  refused(await log(teacher, child, 'MOOD'), 422, refusedAs);
  refused(await teacher.patch(path, { payload: PAYLOADS.MEAL }, 1), 422, refusedAs);
  refused(await teacher.delete(path), 422, refusedAs);
  assert.deepEqual(ok(await logAll(teacher, [child])).map(short), [`REJECTED ${refusedAs}`]);
  assert.equal(ok(await teacher.get(`/classrooms/${room}/activity-entries`))[0].can_edit, false);
  // The day before has a report of its own.
  ok(await log(teacher, child, 'MOOD', { occurred_at: ago(24) }), 201);
});

test('ACT-003 — the log of a classroom: by day, by child, page by page, and nobody else’s', async () => {
  const { id, branch, room, admit, as, manager, parentOf, teacher } = await nursery();
  const [first, second] = [await admit(), await admit()];
  const ids = [];
  for (const child of [first, second, first]) ids.unshift(ok(await log(teacher, child), 201).id);
  const old = ok(await log(teacher, first, 'NOTE', { occurred_at: ago(24) }), 201);
  const path = `/classrooms/${room}/activity-entries`;
  const page = await teacher.get(`${path}?limit=2`);
  assert.deepEqual(
    ok(page).map((it) => it.id),
    ids.slice(0, 2),
  );
  const next = await teacher.get(`${path}?limit=2&cursor=${page.body.meta.next_cursor}`);
  assert.deepEqual(
    ok(next).map((it) => it.id),
    ids.slice(2),
  );
  assert.equal(next.body.meta.next_cursor, null);
  const read = async (query) => ok(await manager.get(`${path}?${query}`)).map((it) => it.id);
  assert.deepEqual(await read(`filter[child_id]=${second.id}`), [ids[1]]);
  assert.deepEqual(await read(`filter[date]=${old.date}`), [old.id]);

  const otherRoom = await kf.classroom(id, branch);
  const other = await as('TEACHER', { classroomId: otherRoom });
  refused(await other.get(path), 404, 'RESOURCE_NOT_FOUND');
  refused(await (await parentOf(first.id)).get(path), 404, 'RESOURCE_NOT_FOUND');

  // A child who moves at noon brings the morning along, and leaves nothing behind.
  await kf.sql('UPDATE children SET classroom_id = $2 WHERE id = $1', [first.id, otherRoom]);
  assert.equal(ok(await other.get(`/classrooms/${otherRoom}/activity-entries`)).length, 2);
  assert.deepEqual(
    ok(await teacher.get(path)).map((it) => it.id),
    [ids[1]],
  );
});
