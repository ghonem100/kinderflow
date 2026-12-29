/**
 * KF-S4-RPT-001 to -003 — a daily report from the check-in to the family (BR-13, FL-07,
 * UXD-04). NEEDS POSTGRESQL AND REDIS.
 *
 * Run: pnpm --filter @kf/api test:auth
 */
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';

import { ReportDays } from '../dist/modules/activities/application/report-days.js';
import { ReportOpener } from '../dist/modules/activities/application/report-opener.js';
import { log } from './support/activities.mjs';
import { ago, attendanceKit, noonZone } from './support/attendance.mjs';
import { authHarness } from './support/auth-harness.mjs';
import { keysOf, nurseryKit, ok, refused } from './support/nursery.mjs';
import { PrismaService } from '../dist/shared-kernel/database/prisma.service.js';

const kf = authHarness();
const { nursery: anyNursery, eventsOf } = nurseryKit(kf);
const { gate } = attendanceKit(kf);
before(() => kf.start());
after(() => kf.stop());
beforeEach(() => kf.clearRateLimits());

/** Where it is noon, with a teacher and the day of one child. */
async function nursery() {
  const place = await anyNursery();
  await kf.sql('UPDATE branches SET timezone = $2 WHERE id = $1', [place.branch, noonZone()]);
  const teacher = await place.as('TEACHER', { classroomId: place.room });
  const child = await place.admit();
  return { ...place, teacher, child };
}
const today = async (client, child) => {
  const { date } = ok(await log(client, child, 'MOOD'), 201);
  return { date, ...(await reportOf(client, child, date)) };
};
const reportOf = async (client, child, date) =>
  ok(await client.get(`/daily-reports?filter[date]=${date}`)).find(
    (it) => it.child.id === child.id,
  );
const at = (report, action = '') => `/daily-reports/${report.id}${action && `/${action}`}`;
/** A report that waits for its review. */
async function drafted(place) {
  const report = await today(place.teacher, place.child);
  return ok(await place.teacher.post(at(report, 'request-draft'), undefined, report.version));
}

test('RPT-001 — whoever comes has a report, once, and it is empty', async () => {
  const { id, as, branch, child, admit, teacher, room } = await nursery();
  const desk = await as('RECEPTIONIST', { branchId: branch });
  ok(await gate(desk, child, 'CHECK_IN'), 201);
  const [data] = await eventsOf(id, 'ChildCheckedIn');
  let handle;
  const prisma = kf.app.get(PrismaService);
  new ReportOpener({ on: (_, handler) => (handle = handler) }, prisma, new ReportDays(prisma));
  const arrive = () => kf.inTenant(id, () => handle({ data }));
  await arrive();
  await arrive();
  const rows = await kf.sql('SELECT * FROM daily_reports WHERE child_id = $1', [child.id]);
  assert.equal(rows.length, 1);

  // Without a classroom, nobody writes about the child yet.
  const waiting = await admit();
  await kf.sql(
    `UPDATE children SET classroom_id = NULL, status = 'ADMITTED', enrolled_on = NULL WHERE id = $1`,
    [waiting.id],
  );
  await kf.inTenant(id, () => handle({ data: { ...data, child_id: waiting.id } }));
  assert.equal((await kf.sql('SELECT 1 FROM daily_reports WHERE tenant_id = $1', [id])).length, 1);

  const date = rows[0].date.toLocaleDateString('en-CA');
  const report = await reportOf(teacher, child, date);
  assert.deepEqual(
    [report.status, report.content_source, report.coverage, report.classroom_id],
    ['EMPTY', null, { activity_count: 0, missing: ['MEAL', 'NAP', 'MOOD'] }, room],
  );
  // Nothing to write about, nothing to read, nothing to approve.
  const same = ok(await teacher.post(at(report, 'request-draft'), undefined, 1));
  assert.deepEqual(
    [same.status, same.version, same.content, same.preview],
    ['EMPTY', 1, null, null],
  );
  const refusals = [
    await teacher.post(at(report, 'open')),
    await teacher.post(at(report, 'approve'), undefined, 1),
    await teacher.post(at(report, 'reject'), { note: 'x' }, 1),
    await teacher.patch(at(report), { content: { ar: 'س', en: null } }, 1),
  ];
  for (const res of refusals) refused(res, 409, 'STATE_TRANSITION_INVALID');
});

test('RPT-002, -003 — drafted, opened, approved, and what was previewed is what is published', async () => {
  const { id, child, teacher, parentOf } = await nursery();
  await log(teacher, child, 'MEAL');
  await log(teacher, child, 'NOTE');
  const parent = await parentOf(child.id);
  const report = await today(teacher, child);
  assert.deepEqual(report.coverage, { activity_count: 3, missing: ['NAP'] });
  const family = `/children/${child.id}/daily-reports`;

  const draft = ok(await teacher.post(at(report, 'request-draft'), undefined, report.version));
  assert.equal(draft.status, 'PENDING_REVIEW');
  assert.equal(draft.content_source, 'TEMPLATE');
  assert.match(draft.content.en, /^Laila’s day at nursery\nMeals: lunch \(ate all of it\)\./);
  assert.match(draft.content.ar, /^يوم ليلى في الحضانة/);
  assert.equal(draft.is_stale, false);
  assert.equal(draft.opened_at, null);
  assert.equal(draft.activities.length, 3);
  refused(await parent.get(`${family}/${report.date}`), 404, 'RESOURCE_NOT_FOUND');
  assert.deepEqual(ok(await parent.get(family)), []);

  // Asking again for the same day changes nothing.
  const again = ok(await teacher.post(at(report, 'request-draft'), undefined, draft.version));
  assert.equal(again.version, draft.version);
  const drafts = () =>
    kf.sql('SELECT * FROM report_drafts WHERE daily_report_id = $1', [report.id]);
  assert.equal((await drafts()).length, 1);
  assert.equal((await kf.auditRows(id, 'REPORT-DRAFTED')).length, 1);

  // UXD-04. Reading the report through the list or by id is not opening it.
  ok(await teacher.get(at(report)));
  refused(
    await teacher.post(at(report, 'approve'), undefined, draft.version),
    422,
    'REPORT_NOT_OPENED',
  );
  const opened = ok(await teacher.post(at(report, 'open')));
  assert.equal(opened.version, draft.version);
  assert.ok(opened.opened_at);
  assert.equal(ok(await teacher.post(at(report, 'open'))).opened_at, opened.opened_at);

  refused(await teacher.post(at(report, 'approve'), undefined, 1), 409, 'VERSION_CONFLICT');
  const published = ok(await teacher.post(at(report, 'approve'), undefined, opened.version));
  assert.equal(published.status, 'PUBLISHED');
  assert.deepEqual(published.approved_by, { id: teacher.user.id, display_name: 'Mona' });

  const seen = ok(await parent.get(`${family}/${report.date}`));
  assert.deepEqual(seen, published.preview);
  assert.deepEqual(seen, {
    ...opened.preview,
    teacher_name: 'Mona',
    published_at: seen.published_at,
  });
  assert.deepEqual(ok(await parent.get(family)), [seen]);
  // FL-10: nothing about how it came to be.
  for (const key of keysOf(seen))
    assert.doesNotMatch(key, /draft|review|source|status|stale|^version$|opened|missing/);

  for (const type of ['ReportApproved', 'ReportPublished'])
    assert.deepEqual(await eventsOf(id, type), [
      {
        child_id: child.id,
        branch_id: published.preview && (await branchOf(child)),
        report_id: report.id,
        date: report.date,
      },
    ]);
  for (const action of ['REPORT-APPROVED', 'REPORT-PUBLISHED'])
    assert.equal((await kf.auditRows(id, action)).length, 1, action);
  assert.equal((await kf.auditRows(id, 'REPORT-APPROVED-FOR-TEACHER')).length, 0);

  // FL-07: from here on it stays as it is.
  const body = { content: { ar: null, en: 'Other words' } };
  for (const res of [
    await teacher.patch(at(report), body, published.version),
    await teacher.post(at(report, 'request-draft'), undefined, published.version),
    await teacher.post(at(report, 'approve'), undefined, published.version),
    await teacher.post(at(report, 'reject'), { note: 'x' }, published.version),
  ])
    refused(res, 422, 'REPORT_ALREADY_APPROVED');
  assert.equal(ok(await teacher.post(at(report, 'open'))).version, published.version);
});
const branchOf = async (child) =>
  (await kf.sql('SELECT branch_id FROM children WHERE id = $1', [child.id]))[0].branch_id;

test('RPT-003 — a person writes their own words, and others have to read them again', async () => {
  const place = await nursery();
  const { id, child, teacher, manager } = place;
  const draft = await drafted(place);
  ok(await teacher.post(at(draft, 'open')));
  ok(await manager.post(at(draft, 'open')));
  const send = (content, version = draft.version) => teacher.patch(at(draft), { content }, version);
  refused(await send({ ar: null, en: null }), 422, 'VALIDATION_FAILED');
  refused(await send({ en: 'Only one' }), 422, 'VALIDATION_FAILED');
  refused(await manager.patch(at(draft), { content: { ar: null, en: 'x' } }, draft.version), 403);

  const edited = ok(await send({ ar: 'يوم جميل', en: null }));
  assert.deepEqual(
    [edited.status, edited.content_source, edited.content, edited.version],
    ['PENDING_REVIEW', 'EDITED', { ar: 'يوم جميل', en: null }, draft.version + 1],
  );
  assert.ok(edited.opened_at);
  assert.equal(ok(await manager.get(at(draft))).opened_at, null);
  refused(
    await manager.post(at(draft, 'approve'), undefined, edited.version),
    422,
    'REPORT_NOT_OPENED',
  );

  // The day goes on. The text says so, and the draft replaces what was written.
  await log(teacher, child, 'MEAL');
  assert.equal(ok(await teacher.get(at(draft))).is_stale, true);
  const redrafted = ok(await teacher.post(at(draft, 'request-draft'), undefined, edited.version));
  assert.deepEqual(
    [redrafted.content_source, redrafted.is_stale, redrafted.opened_at],
    ['TEMPLATE', false, null],
  );
  assert.match(redrafted.content.en, /Meals/);
  const audit = JSON.stringify(await kf.auditRows(id, 'REPORT-EDITED'));
  assert.ok(audit.includes('content_ar') && !audit.includes('يوم جميل'));
});

test('RPT-003 — sent back with a note, which the family never sees', async () => {
  const place = await nursery();
  const { id, child, teacher, manager, parentOf } = place;
  const draft = await drafted(place);
  ok(await teacher.post(at(draft, 'open')));
  refused(await manager.post(at(draft, 'reject'), {}, draft.version), 422, 'VALIDATION_FAILED');
  const back = ok(await manager.post(at(draft, 'reject'), { note: 'Add the nap' }, draft.version));
  assert.deepEqual([back.status, back.review_note], ['DRAFTING', 'Add the nap']);
  assert.equal(ok(await teacher.get(at(draft))).opened_at, null);
  refused(
    await teacher.post(at(draft, 'approve'), undefined, back.version),
    409,
    'STATE_TRANSITION_INVALID',
  );
  assert.equal((await kf.auditRows(id, 'REPORT-REJECTED')).length, 1);

  const fixed = ok(
    await teacher.patch(at(draft), { content: { ar: null, en: 'With a nap' } }, back.version),
  );
  assert.equal(fixed.status, 'PENDING_REVIEW');
  assert.equal(fixed.review_note, 'Add the nap');
  // The manager approves for a teacher who is away, and the log says so.
  ok(await manager.post(at(draft, 'open')));
  ok(await manager.post(at(draft, 'approve'), undefined, fixed.version));
  assert.equal((await kf.auditRows(id, 'REPORT-APPROVED-FOR-TEACHER')).length, 1);
  assert.equal((await kf.auditRows(id, 'REPORT-APPROVED')).length, 0);
  const parent = await parentOf(child.id);
  const seen = ok(await parent.get(`/children/${child.id}/daily-reports/${draft.date}`));
  assert.equal(JSON.stringify(seen).includes('Add the nap'), false);
  assert.deepEqual(seen.content, { ar: null, en: 'With a nap' });
});

test('UXD-04 — a nursery may turn the rule off', async () => {
  const place = await nursery();
  const owner = await place.as('OWNER');
  const settings = ok(await owner.get('/settings'));
  assert.equal(settings.require_report_open, true);
  ok(await owner.patch('/settings', { require_report_open: false }, settings.version));
  const draft = await drafted(place);
  ok(await place.teacher.post(at(draft, 'approve'), undefined, draft.version));
});

test('BR-13 — an approval and a late activity do not pass each other', async () => {
  const place = await nursery();
  const { child, teacher } = place;
  const draft = await drafted(place);
  ok(await teacher.post(at(draft, 'open')));
  const [approval, late] = await Promise.all([
    teacher.post(at(draft, 'approve'), undefined, draft.version),
    log(teacher, child, 'MEAL'),
  ]);
  ok(approval);
  // Either it came first and is in the report, or it is refused.
  const report = ok(await teacher.get(at(draft)));
  assert.equal(late.status, report.activities.length === 2 ? 201 : 422);
});

test('RPT-003 — the queue: by day, classroom and state; and only for its staff', async () => {
  const place = await nursery();
  const { id, branch, room, child, admit, as, manager, parentOf, teacher } = place;
  const draft = await drafted(place);
  const other = await admit();
  const second = await today(teacher, other);
  const queue = `/daily-reports?filter[date]=${draft.date}`;
  const ids = async (client, query = '') => ok(await client.get(queue + query)).map((it) => it.id);
  assert.deepEqual(await ids(teacher), [draft.id, second.id]);
  assert.deepEqual(await ids(manager, '&filter[status]=EMPTY'), [second.id]);
  assert.deepEqual(await ids(manager, `&filter[classroom_id]=${room}&limit=1`), [draft.id]);
  refused(await teacher.get('/daily-reports'), 422, 'VALIDATION_FAILED');

  const stranger = await as('TEACHER', { classroomId: await kf.classroom(id, branch) });
  const parent = await parentOf(child.id);
  for (const person of [stranger, parent]) {
    assert.deepEqual(await ids(person), []);
    refused(await person.get(at(draft)), 404, 'RESOURCE_NOT_FOUND');
  }
  refused(await stranger.post(at(draft, 'open')), 404, 'RESOURCE_NOT_FOUND');
  for (const action of ['open', 'approve', 'reject', 'request-draft'])
    refused(await parent.post(at(draft, action), undefined, 1), 403);
  const stray = await parentOf(other.id);
  refused(await stray.get(`/children/${child.id}/daily-reports`), 404, 'RESOURCE_NOT_FOUND');
});

test('RPT-004 — the reports of a child, newest first, page by page', async () => {
  const { child, teacher, parentOf } = await nursery();
  const dates = [];
  // Yesterday is written down after today.
  for (const hours of [0, 24]) {
    const { date } = ok(await log(teacher, child, 'MOOD', { occurred_at: ago(hours) }), 201);
    dates.push(date);
    let report = await reportOf(teacher, child, date);
    report = ok(await teacher.post(at(report, 'request-draft'), undefined, report.version));
    ok(await teacher.post(at(report, 'open')));
    ok(await teacher.post(at(report, 'approve'), undefined, report.version));
  }
  const parent = await parentOf(child.id);
  const path = `/children/${child.id}/daily-reports?limit=1`;
  const first = await parent.get(path);
  const next = await parent.get(`${path}&cursor=${first.body.meta.next_cursor}`);
  assert.deepEqual(
    [...ok(first), ...ok(next)].map((it) => it.date),
    dates,
  );
  assert.equal(next.body.meta.next_cursor, null);
  for (const wrong of ['2026-02-30', 'today', '2020-01-01'])
    refused(await parent.get(`/children/${child.id}/daily-reports/${wrong}`), 404);
});
