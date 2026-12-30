/**
 * KF-S4-RPT-004, KF-S4-ACT-008 and KF-S4-QA-002 — what a family sees of a day, and which
 * photos with it (BR-13, BR-19, DISC-044). NEEDS POSTGRESQL AND REDIS.
 *
 * Run: pnpm --filter @kf/api test:auth
 */
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';

import { log } from './support/activities.mjs';
import { attendanceKit, noonZone } from './support/attendance.mjs';
import { authHarness } from './support/auth-harness.mjs';
import { nurseryKit, ok, refused } from './support/nursery.mjs';

const kf = authHarness();
const { nursery: anyNursery } = nurseryKit(kf);
const { gate } = attendanceKit(kf);
before(() => kf.start());
after(() => kf.stop());
beforeEach(() => kf.clearRateLimits());

const CONSENTS = ['PHOTO_INTERNAL', 'PHOTO_GROUP'];
const consenting = (types = CONSENTS) => ({
  consents: types.map((type) => ({ type, granted: true })),
});

/** Where it is noon, with one child whose family agreed to photos. */
async function nursery() {
  const place = await anyNursery();
  await kf.sql('UPDATE branches SET timezone = $2 WHERE id = $1', [place.branch, noonZone()]);
  const child = await place.admit(consenting());
  return {
    ...place,
    child,
    parent: await place.parentOf(child.id),
    teacher: await place.as('TEACHER', { classroomId: place.room }),
    desk: await place.as('RECEPTIONIST', { branchId: place.branch }),
  };
}
const feedOf = async (person, child, query = '') =>
  ok(await person.get(`/children/${child.id}/feed${query}`));
const upload = (person, type, ownerId, more = {}) =>
  person.post(
    '/media/uploads',
    {
      filename: 'photo.jpg',
      mime: 'image/jpeg',
      size: 1000,
      owner_type: type,
      owner_id: ownerId,
      ...more,
    },
    undefined,
    { 'idempotency-key': randomUUID() },
  );
/** As if the worker had prepared it. media.integration.mjs has the real way there. */
const settle = (id, status = 'READY') =>
  kf.sql(
    `UPDATE media_assets SET status = $2, attached_at = now(), sha256 = repeat('0', 64) WHERE id = $1`,
    [id, status],
  );
async function photo(...args) {
  const { id } = ok(await upload(...args), 201);
  await settle(id);
  return id;
}
const reportOf = async (person, child, date) =>
  ok(await person.get(`/daily-reports?filter[date]=${date}`)).find(
    (it) => it.child.id === child.id,
  );
/** Drafted, opened and approved, like a teacher does. */
async function publish(teacher, child, date) {
  const report = await reportOf(teacher, child, date);
  const path = `/daily-reports/${report.id}`;
  const { version } = ok(await teacher.post(`${path}/request-draft`, undefined, report.version));
  ok(await teacher.post(`${path}/open`));
  const { preview } = ok(await teacher.get(path));
  ok(await teacher.post(`${path}/approve`, undefined, version));
  return { path, preview };
}
const idsIn = (value) => JSON.stringify(value);

test('RPT-004 — check-ins and doses at once, the rest with the report', async () => {
  const { child, parent, teacher, desk, manager } = await nursery();
  assert.deepEqual(await feedOf(parent, child), []);
  ok(await gate(desk, child, 'CHECK_IN'), 201);
  const { id: entryId, date } = ok(
    await log(teacher, child, 'NOTE', { payload: { text: 'WAITS-FOR-APPROVAL' } }),
    201,
  );
  const [today, ...older] = await feedOf(parent, child);
  assert.equal(older.length, 0);
  assert.deepEqual([today.date, today.timezone, today.report], [date, noonZone(), null]);
  assert.deepEqual(
    today.attendance.map(({ direction }) => direction),
    ['CHECK_IN'],
  );
  assert.doesNotMatch(idsIn(today), /WAITS-FOR-APPROVAL/);

  const [{ id }] = await kf.sql(
    `INSERT INTO medication_authorizations (tenant_id, child_id, medication_name, dosage, route, status,
                                            approved_at, starts_at, ends_at, window_start, window_end,
                                            signed_by, signature_ref, signed_name)
     SELECT tenant_id, id, 'Syrup', '5 ml', 'oral', 'APPROVED', now(), now() - interval '2 days',
            now() + interval '2 days', '00:00', '23:59', $2, 'paper:x', 'Mona'
       FROM children WHERE id = $1 RETURNING id`,
    [child.id, parent.guardianId],
  );
  ok(
    await teacher.post(
      '/medication-administrations',
      { client_event_id: randomUUID(), authorization_id: id },
      undefined,
      { 'idempotency-key': randomUUID() },
    ),
    201,
  );
  const [dosed] = await feedOf(parent, child);
  assert.deepEqual(
    dosed.medications.map((it) => [it.medication_name, it.dose]),
    [['Syrup', '5 ml']],
  );

  const { preview } = await publish(teacher, child, date);
  const [done] = await feedOf(parent, child);
  assert.deepEqual(
    done.report.activities.map(({ id }) => id),
    [entryId],
    'a dose is not in the report',
  );
  const { published_at: publishedAt, teacher_name: teacherName } = done.report;
  assert.ok(publishedAt && teacherName);
  assert.deepEqual(
    done.report,
    { ...preview, published_at: publishedAt, teacher_name: teacherName },
    'the preview is what the family gets',
  );
  assert.deepEqual(await feedOf(manager, child), [done], 'staff see what the family sees');
});

test('ACT-008 — only the author adds a photo, with the consent, until the approval', async () => {
  const { child, parent, teacher, manager, admit, as, room } = await nursery();
  const entry = ok(await log(teacher, child, 'MEAL'), 201);
  const ask = (person, id = entry.id, more) => upload(person, 'activity_entry', id, more);
  refused(await ask(manager), 403, 'PERMISSION_DENIED');
  refused(await ask(await as('TEACHER', { classroomId: room })), 403, 'SCOPE_DENIED');
  refused(await ask(teacher, randomUUID()), 404);
  refused(await ask(teacher, entry.id, { child_ids: [child.id] }), 422, 'VALIDATION_FAILED');
  refused(await ask(teacher, entry.id, { mime: 'application/pdf' }), 422, 'MEDIA_TYPE_UNSUPPORTED');

  const shy = await admit(consenting(['DATA_PROCESSING']));
  const other = ok(await log(teacher, shy, 'MEAL'), 201);
  refused(await ask(teacher, other.id), 403, 'CONSENT_REQUIRED');

  const listed = async (person = teacher) =>
    ok(await person.get(`/classrooms/${room}/activity-entries?filter[child_id]=${child.id}`))[0]
      .media;
  const { id } = ok(await ask(teacher), 201);
  assert.deepEqual(await listed(), [], 'the upload was not confirmed');
  await settle(id, 'PROCESSING');
  assert.deepEqual(await listed(), [{ id, thumb_url: null }]);
  await settle(id);
  assert.match((await listed(manager))[0].thumb_url, /^http/);

  refused(await parent.get(`/media/${id}`), 404);
  const { preview } = await publish(teacher, child, entry.date);
  assert.deepEqual(
    preview.activities[0].media.map((it) => it.id),
    [id],
  );
  const { child_ids: childIds, owner_id: ownerId } = ok(await parent.get(`/media/${id}`));
  assert.deepEqual([childIds, ownerId], [[child.id], entry.id]);
  refused(await ask(teacher), 422, 'REPORT_ALREADY_APPROVED');
});

test('ACT-008 — a photo goes with its activity', async () => {
  const { child, teacher } = await nursery();
  const entry = ok(await log(teacher, child, 'MEAL'), 201);
  const id = await photo(teacher, 'activity_entry', entry.id);
  ok(await teacher.get(`/media/${id}`));
  assert.equal((await teacher.delete(`/activity-entries/${entry.id}`)).status, 204);
  refused(await teacher.get(`/media/${id}`), 404);
});

test('DISC-053 — a teacher deletes a photo of their own activity until the approval, and no other file', async () => {
  const { child, teacher, manager, as, room } = await nursery();
  const entry = ok(await log(teacher, child, 'MEAL'), 201);
  const wrong = await photo(teacher, 'activity_entry', entry.id);
  const kept = await photo(teacher, 'activity_entry', entry.id);
  const wall = await photo(teacher, 'classroom_photo', room, { child_ids: [child.id] });

  const colleague = await as('TEACHER', { classroomId: room });
  refused(await colleague.delete(`/media/${wrong}`), 403, 'SCOPE_DENIED');
  refused(await teacher.delete(`/media/${wall}`), 403, 'SCOPE_DENIED');
  const elsewhere = await (await nursery()).teacher.delete(`/media/${wrong}`);
  refused(elsewhere, 404);

  assert.equal((await teacher.delete(`/media/${wrong}`)).status, 204);
  refused(await teacher.get(`/media/${wrong}`), 404);
  const { preview } = await publish(teacher, child, entry.date);
  assert.deepEqual(
    preview.activities[0].media.map(({ id }) => id),
    [kept],
  );
  refused(await teacher.delete(`/media/${kept}`), 422, 'REPORT_ALREADY_APPROVED');
  assert.equal((await manager.delete(`/media/${kept}`)).status, 204);
});

test('QA-002 — no answer to a family names a photo that it may not see', async () => {
  const { child, parent, teacher, manager, admit, room } = await nursery();
  const friend = await admit(consenting());
  // Fine for the classroom wall, not for other families.
  const inside = await admit(consenting(['PHOTO_INTERNAL']));
  const entry = ok(await log(teacher, child, 'MEAL'), 201);
  const ofClassroom = (children) =>
    photo(teacher, 'classroom_photo', room, { child_ids: children.map(({ id }) => id) });
  const own = await photo(teacher, 'activity_entry', entry.id);
  const group = await ofClassroom([child, friend]);
  const hidden = {
    'with a child whose family said no': await ofClassroom([child, inside]),
    'without the child': await ofClassroom([friend]),
    'of another day': await ofClassroom([child]),
    'that failed the check': await ofClassroom([child]),
    'that came after the approval': await ofClassroom([child]),
  };
  await kf.sql(`UPDATE media_assets SET created_at = now() - interval '2 days' WHERE id = $1`, [
    hidden['of another day'],
  ]);
  await settle(hidden['that failed the check'], 'QUARANTINED');

  const answers = async () => [
    await feedOf(parent, child),
    ok(await parent.get(`/children/${child.id}/daily-reports`)),
    (await parent.get(`/children/${child.id}/daily-reports/${entry.date}`)).body,
  ];
  // Before the approval, nothing of it at all.
  for (const answer of await answers())
    for (const id of [own, group, entry.id, ...Object.values(hidden)])
      assert.equal(idsIn(answer).includes(id), false);
  await publish(teacher, child, entry.date);
  await kf.sql(`UPDATE media_assets SET attached_at = now() + interval '1 minute' WHERE id = $1`, [
    hidden['that came after the approval'],
  ]);

  for (const answer of await answers()) {
    assert.ok(idsIn(answer).includes(own) && idsIn(answer).includes(group));
    for (const [why, id] of Object.entries(hidden))
      assert.equal(idsIn(answer).includes(id), false, `a photo ${why}`);
  }
  const [day] = await feedOf(parent, child);
  for (const { id } of [...day.report.media, ...day.report.activities[0].media])
    ok(await parent.get(`/media/${id}`));

  // A consent that is taken back counts from the next request.
  const takeBack = async (kid, type) => {
    const { version } = ok(await manager.get(`/children/${kid.id}/consents`));
    const [{ guardian_id: guardianId }] = await kf.sql(
      'SELECT guardian_id FROM child_guardians WHERE child_id = $1',
      [kid.id],
    );
    const body = { guardian_id: guardianId, consents: [{ type, granted: false }] };
    ok(await manager.put(`/children/${kid.id}/consents`, body, version));
  };
  await takeBack(friend, 'PHOTO_GROUP');
  for (const answer of await answers()) assert.equal(idsIn(answer).includes(group), false);
  await takeBack(child, 'PHOTO_INTERNAL');
  for (const answer of await answers()) assert.equal(idsIn(answer).includes(own), false);
  refused(await parent.get(`/media/${own}`), 403, 'CONSENT_REQUIRED');
});

test('RPT-004 — each child has a feed, page by page, in half a second', async (t) => {
  const { id, branch, room, child, parent, teacher, admit } = await nursery();
  const sister = await admit();
  await kf.sql(
    `INSERT INTO child_guardians (tenant_id, child_id, guardian_id, relationship, is_primary)
     SELECT tenant_id, $1, id, 'MOTHER', false FROM guardians WHERE id = $2`,
    [sister.id, parent.guardianId],
  );
  // Sixty published days with eight activities, for the child and eleven others.
  const others = [child, sister];
  for (let i = 0; i < 10; i += 1) others.push(await admit());
  const kids = others.map((it) => it.id);
  await kf.sql(
    `INSERT INTO daily_reports (tenant_id, child_id, branch_id, classroom_id, date)
     SELECT $1, kid, $2, $3, current_date - day FROM unnest($4::uuid[]) kid, generate_series(1, 60) day`,
    [id, branch, room, kids],
  );
  await kf.sql(
    `INSERT INTO activity_entries (tenant_id, child_id, branch_id, classroom_id, date, type, payload,
                                   payload_version, occurred_at, device_recorded_at, client_event_id, recorded_by)
     SELECT $1, kid, $2, $3, current_date - day, 'NOTE', jsonb_build_object('text', kid::text), 1,
            now() - make_interval(days => day), now(), gen_random_uuid(), $5
       FROM unnest($4::uuid[]) kid, generate_series(1, 60) day, generate_series(1, 8)`,
    [id, branch, room, kids, teacher.user.id],
  );
  const every = (set, ...values) =>
    kf.sql(`UPDATE daily_reports SET ${set} WHERE tenant_id = $1`, [id, ...values]);
  await every(`status = 'DRAFTING'`);
  await every(`status = 'PENDING_REVIEW', content_en = 'A day', content_source = 'TEMPLATE'`);
  await every(`status = 'APPROVED', approved_at = now(), approved_by = $2`, teacher.user.id);
  await every(`status = 'PUBLISHED', published_at = now()`);

  const seen = [];
  let cursor = '';
  do {
    const res = await parent.get(`/children/${child.id}/feed?limit=25${cursor}`);
    seen.push(...ok(res));
    const next = res.body.meta.next_cursor;
    cursor = next && `&cursor=${encodeURIComponent(next)}`;
  } while (cursor);
  const dates = seen.map(({ date }) => date);
  assert.deepEqual(dates, [...new Set(dates)].sort().reverse());
  assert.equal(dates.length, 60);
  assert.equal(idsIn(seen).includes(sister.id), false);
  const hers = await feedOf(parent, sister);
  assert.ok(hers.length > 0 && !idsIn(hers).includes(child.id));

  const times = [];
  for (let i = 0; i < 20; i += 1) {
    const from = performance.now();
    await feedOf(parent, child);
    times.push(performance.now() - from);
  }
  times.sort((a, b) => a - b);
  const slowest = times[18];
  assert.ok(slowest < 500, `the first page took ${Math.round(slowest)} ms (95th percentile)`);
  t.diagnostic(`feed, first page: p50 ${times[9].toFixed(0)} ms, p95 ${slowest.toFixed(0)} ms`);
});
