/**
 * KF-S4-ACT-005 to -007 — medication from the family's signature to the dose, and what a
 * classroom still has to do (FL-08). NEEDS POSTGRESQL AND REDIS.
 *
 * Run: pnpm --filter @kf/api test:auth
 */
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { log } from './support/activities.mjs';
import { attendanceKit, noonZone } from './support/attendance.mjs';
import { authHarness } from './support/auth-harness.mjs';
import { nurseryKit, ok, refused } from './support/nursery.mjs';

const kf = authHarness();
const { nursery: anyNursery, eventsOf } = nurseryKit(kf);
const { gate } = attendanceKit(kf);
before(() => kf.start());
after(() => kf.stop());
beforeEach(() => kf.clearRateLimits());

const zone = noonZone();
const dayAt = (days) =>
  new Date(Date.now() + days * 86_400_000).toLocaleDateString('en-CA', { timeZone: zone });

/** Where it is noon, with a parent, a teacher and a desk. */
async function nursery() {
  const place = await anyNursery();
  await kf.sql('UPDATE branches SET timezone = $2 WHERE id = $1', [place.branch, zone]);
  const child = await place.admit();
  return {
    ...place,
    child,
    parent: await place.parentOf(child.id),
    teacher: await place.as('TEACHER', { classroomId: place.room }),
    desk: await place.as('RECEPTIONIST', { branchId: place.branch }),
  };
}
const form = (more = {}) => ({
  medication_name: 'Paracetamol',
  dose: '5 ml',
  route: 'Oral',
  window_start: '10:00',
  window_end: '15:00',
  valid_from: dayAt(0),
  valid_until: dayAt(3),
  signature: { signed_name: 'Mona Ali' },
  ...more,
});
const at = ({ id }, permit, action) =>
  `/children/${id}/medication-authorizations${permit ? `/${permit.id}/${action}` : ''}`;
const ask = (person, child, more) => person.post(at(child), form(more));
const approve = (person, child, permit, version = permit.version) =>
  person.post(at(child, permit, 'approve'), undefined, version);
/** What the family asked for and the manager approved. */
const approved = async ({ parent, manager, child }, more) =>
  ok(await approve(manager, child, ok(await ask(parent, child, more), 201)));
const give = (person, permit, { id = randomUUID(), key = randomUUID(), ...more } = {}) =>
  person.post(
    '/medication-administrations',
    { client_event_id: id, authorization_id: permit.id, ...more },
    undefined,
    { 'idempotency-key': key },
  );
const invalid = (res, code) => {
  refused(res, 422, 'MED_AUTH_INVALID', '/authorization_id');
  assert.equal(res.body.errors[0].code, code);
};

test('ACT-005 — a parent signs, and nothing holds before the manager approves', async () => {
  const { id, parent, manager, teacher, desk, child } = await nursery();
  const permit = ok(await ask(parent, child, { instructions: 'After food' }), 201);
  const { signed_at: signedAt, ...signature } = permit.signature;
  assert.ok(Date.now() - Date.parse(signedAt) < 60_000);
  assert.deepEqual(signature, {
    guardian_id: parent.guardianId,
    signed_name: 'Mona Ali',
    on_paper: false,
  });
  assert.deepEqual(
    [permit.status, permit.is_effective, permit.valid_from, permit.valid_until, permit.version],
    ['PENDING', false, dayAt(0), dayAt(3), 1],
  );
  assert.deepEqual([permit.window_start, permit.window_end], ['10:00', '15:00']);
  invalid(await give(teacher, permit), 'not_approved');

  for (const person of [parent, teacher, desk])
    refused(await approve(person, child, permit), 403, 'PERMISSION_DENIED');
  refused(await approve(manager, child, permit, 7), 409, 'VERSION_CONFLICT');
  const done = ok(await approve(manager, child, permit));
  assert.deepEqual([done.status, done.is_effective, done.version], ['APPROVED', true, 2]);
  assert.equal(ok(await approve(manager, child, permit)).version, 2, 'a second press');

  const log = await kf.auditRows(id, 'MED-AUTH-APPROVED');
  assert.equal(log.length, 1);
  for (const action of ['MED-AUTH-CREATED', 'MED-AUTH-APPROVED'])
    assert.doesNotMatch(JSON.stringify(await kf.auditRows(id, action)), /Paracetamol|5 ml|Mona/);
});

test('ACT-005 — staff who hold the paper say whose it is', async () => {
  const { desk, parent, teacher, child, admit, guardiansOf } = await nursery();
  const signed = (guardianId) => ({
    signature: { signed_name: 'Mona Ali', guardian_id: guardianId },
  });
  refused(await ask(desk, child), 422, 'VALIDATION_FAILED', '/signature/guardian_id');
  const other = await admit();
  const [{ guardian }] = await guardiansOf(other.id);
  refused(
    await ask(desk, child, signed(guardian.id)),
    422,
    'VALIDATION_FAILED',
    '/signature/guardian_id',
  );
  const permit = ok(await ask(desk, child, signed(parent.guardianId)), 201);
  assert.equal(permit.signature.on_paper, true);
  // A parent signs for nobody else, and a teacher does not take papers.
  refused(
    await ask(parent, child, signed(parent.guardianId)),
    422,
    'VALIDATION_FAILED',
    '/signature/guardian_id',
  );
  refused(await ask(teacher, child, signed(parent.guardianId)), 403, 'PERMISSION_DENIED');
  refused(await ask(parent, other), 404);

  for (const [pointer, more] of [
    ['/window_end', { window_end: '10:00' }],
    ['/valid_until', { valid_until: dayAt(-1) }],
    ['/valid_until', { valid_until: dayAt(400) }],
  ])
    refused(await ask(parent, child, more), 422, 'VALIDATION_FAILED', pointer);
});

test('ACT-005 — a family that changes its mind waits for nobody', async () => {
  const place = await nursery();
  const { parent, manager, teacher, child } = place;
  const revoke = (person, permit) =>
    person.post(at(child, permit, 'revoke'), { reason: 'Feels better' });
  const permit = await approved(place);
  refused(await revoke(teacher, permit), 403, 'PERMISSION_DENIED');
  const gone = ok(await revoke(parent, permit));
  assert.deepEqual(
    [gone.status, gone.is_effective, gone.revoke_reason],
    ['REVOKED', false, 'Feels better'],
  );
  assert.equal(ok(await revoke(parent, permit)).version, gone.version);
  invalid(await give(teacher, permit), 'revoked');
  refused(await approve(manager, child, gone), 409, 'STATE_TRANSITION_INVALID');

  const early = ok(await ask(parent, child), 201);
  assert.equal(ok(await revoke(parent, early)).status, 'REVOKED');
  assert.deepEqual(
    ok(await parent.get(at(child))).map(({ id }) => id),
    [early.id, permit.id],
    'the newest first, withdrawn ones too',
  );
});

test('ACT-005 — what waits for the manager, and only of whom one reaches', async () => {
  const { id, manager, as, parent, teacher, child, admit } = await nursery();
  const [first, second] = [ok(await ask(parent, child), 201), ok(await ask(parent, child), 201)];
  ok(await approve(manager, child, second));
  const list = async (person, query = '') =>
    ok(await person.get(`/medication-authorizations${query}`)).map((it) => it.id);
  assert.deepEqual(await list(manager, '?filter[status]=PENDING'), [first.id]);
  assert.deepEqual(await list(teacher), [first.id, second.id]);
  assert.deepEqual(await list(manager, `?filter[branch_id]=${randomUUID()}`), []);

  const page = await manager.get('/medication-authorizations?limit=1');
  const cursor = encodeURIComponent(page.body.meta.next_cursor);
  assert.deepEqual(await list(manager, `?limit=1&cursor=${cursor}`), [second.id]);

  const stranger = await as('TEACHER', {
    classroomId: await kf.classroom(id, await kf.branch(id)),
  });
  assert.deepEqual(await list(stranger), []);
  const { manager: other } = await nursery();
  assert.deepEqual(await list(other), []);
  const sibling = await admit();
  assert.deepEqual(ok(await manager.get(at(sibling))), []);
});

test('ACT-006 — a dose is what was authorized, by whom and when, once a day', async () => {
  const place = await nursery();
  const { id, parent, manager, teacher, desk, child, room } = place;
  const permit = await approved(place);
  for (const person of [parent, manager, desk])
    refused(await give(person, permit), 403, 'PERMISSION_DENIED');

  const mine = { id: randomUUID(), note: 'Took it well' };
  const dose = ok(await give(teacher, permit, mine), 201);
  assert.deepEqual(
    [dose.child_id, dose.medication_name, dose.dose, dose.route, dose.note, dose.given_by.id],
    [child.id, 'Paracetamol', '5 ml', 'Oral', 'Took it well', teacher.user.id],
  );
  assert.ok(Math.abs(Date.now() - Date.parse(dose.given_at)) < 60_000);
  // The answer got lost and the tablet asks again, with the same key or a new one.
  assert.equal(ok(await give(teacher, permit, mine), 201).id, dose.id);
  invalid(await give(teacher, permit), 'already_given');

  const second = await approved(place, { medication_name: 'Syrup' });
  refused(await give(teacher, second, mine), 409, 'DUPLICATE_RESOURCE');

  for (const person of [parent, manager, teacher])
    assert.deepEqual(ok(await person.get(`/children/${child.id}/medication-administrations`)), [
      dose,
    ]);
  refused(await desk.get(`/children/${child.id}/medication-administrations`), 403);

  // It is in the day of the classroom, for good.
  const [entry] = ok(await teacher.get(`/classrooms/${room}/activity-entries`));
  assert.deepEqual(entry.payload, {
    administration_id: dose.id,
    medication_name: 'Paracetamol',
    dose: '5 ml',
    route: 'Oral',
  });
  assert.equal(entry.can_edit, false);
  assert.ok((await teacher.delete(`/activity-entries/${entry.id}`)).status >= 400);
  const [event, ...more] = await eventsOf(id, 'MedicationAdministered');
  assert.deepEqual([event.administration_id, more.length], [dose.id, 0]);
  const [audited, ...others] = await kf.auditRows(id, 'MED-ADMINISTERED');
  assert.equal(others.length, 0);
  assert.doesNotMatch(JSON.stringify(audited), /Paracetamol|5 ml|Took it/);
});

test('ACT-006 — two teachers at the same moment give one dose', async () => {
  const place = await nursery();
  const { as, room, teacher } = place;
  const permit = await approved(place);
  const colleague = await as('TEACHER', { classroomId: room });
  const answers = await Promise.all([give(teacher, permit), give(colleague, permit)]);
  assert.deepEqual(answers.map(({ status }) => status).sort(), [201, 422]);
  const rows = await kf.sql(
    'SELECT 1 FROM medication_administrations WHERE authorization_id = $1',
    [permit.id],
  );
  assert.equal(rows.length, 1);
});

test('ACT-006 — outside the window or the days there is no dose, and the time is named', async () => {
  const place = await nursery();
  const { teacher } = place;
  const later = await approved(place, { window_start: '18:00', window_end: '19:00' });
  const res = await give(teacher, later);
  invalid(res, 'outside_window');
  assert.match(res.body.errors[0].message, /18:00 to 19:00/);
  invalid(await give(teacher, await approved(place, { valid_from: dayAt(1) })), 'outside_dates');
  const elsewhere = await kf.classroom(place.id, place.branch);
  const stranger = await place.as('TEACHER', { classroomId: elsewhere });
  refused(await give(stranger, later), 404);
});

test('ACT-007 — what a classroom still has to do, for whom came today', async () => {
  const place = await nursery();
  const { parent, teacher, desk, child, room, as, id, branch } = place;
  const due = async (person = teacher) => ok(await person.get(`/classrooms/${room}/care-due`));
  const now = await approved(place);
  await approved(place, { medication_name: 'Late', window_start: '18:00', window_end: '19:00' });
  await approved(place, { medication_name: 'Early', window_start: '06:00', window_end: '07:00' });
  await approved(place, { medication_name: 'Tomorrow', valid_from: dayAt(1) });
  ok(await ask(parent, child, { medication_name: 'Waiting' }), 201);

  assert.deepEqual(await due(), { date: dayAt(0), medications: [], gaps: [] }, 'nobody came');
  ok(await gate(desk, child, 'CHECK_IN'), 201);
  const states = async () =>
    (await due()).medications.map((it) => [it.medication_name, it.state, it.given_at !== null]);
  assert.deepEqual(await states(), [
    ['Early', 'MISSED', false],
    ['Paracetamol', 'DUE', false],
    ['Late', 'UPCOMING', false],
  ]);
  ok(await give(teacher, now), 201);
  assert.deepEqual((await states())[1], ['Paracetamol', 'GIVEN', true]);

  assert.deepEqual((await due()).gaps, [
    { child: { id: child.id, name: child.name }, missing: ['MEAL', 'NAP', 'MOOD'] },
  ]);
  ok(await log(teacher, child, 'MOOD'), 201);
  ok(await log(teacher, child, 'MEAL'), 201);
  assert.deepEqual((await due()).gaps[0].missing, ['NAP']);

  refused(await parent.get(`/classrooms/${room}/care-due`), 404);
  const stranger = await as('TEACHER', { classroomId: await kf.classroom(id, branch) });
  refused(await stranger.get(`/classrooms/${room}/care-due`), 404);
});
