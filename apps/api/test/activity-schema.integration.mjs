/**
 * KF-S4-ACT-001 — M-005d against a real database. NEEDS POSTGRESQL.
 *
 * Row isolation is probed per table by the isolation harness, and doses are covered in
 * child-schema. This suite covers what the database holds itself: BR-13, FL-07 and the
 * payload of a nap.
 *
 * Run: pnpm --filter @kf/api test:schema
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { scratchDatabase, withClient } from './isolation/db.mjs';

const db = scratchDatabase('kf_act_schema');
const A = randomUUID();
const ids = { branch: randomUUID(), classroom: randomUUID(), user: randomUUID() };
const violates = (constraint) => ({ constraint });

const session = async (c) => {
  await c.query('BEGIN');
  await c.query(`SELECT set_config('app.tenant_id', $1, true)`, [A]);
};
/** Statements in one transaction as kf_api; the last result's rows. */
const tx = (...statements) =>
  withClient(db.urls.api, async (c) => {
    await session(c);
    let rows;
    for (const [text, values] of statements) ({ rows } = await c.query(text, values));
    await c.query('COMMIT');
    return rows;
  });
const insert = (table, row) => [
  `INSERT INTO ${table} (${Object.keys(row).join(', ')})
   VALUES (${Object.keys(row).map((_, i) => `$${i + 1}`)}) RETURNING *`,
  Object.values(row),
];
const add = async (table, row) =>
  (await tx(insert(table, { id: randomUUID(), tenant_id: A, ...row })))[0];

const place = () => ({ branch_id: ids.branch, classroom_id: ids.classroom });
const newReport = async () => {
  const child = await add('children', {
    branch_id: ids.branch,
    name_ar: 'ليلى',
    name_en: 'Laila',
    date_of_birth: '2024-03-01',
  });
  return add('daily_reports', { child_id: child.id, ...place(), date: '2026-09-01' });
};
const entry = (report, over = {}) => ({
  id: randomUUID(),
  tenant_id: A,
  child_id: report.child_id,
  ...place(),
  date: '2026-09-01',
  type: 'MOOD',
  payload: { mood: 'HAPPY' },
  payload_version: 1,
  occurred_at: '2026-09-01T09:00:00Z',
  device_recorded_at: '2026-09-01T09:00:00Z',
  client_event_id: randomUUID(),
  recorded_by: ids.user,
  ...over,
});
const set = (report, assignments) => [
  `UPDATE daily_reports SET ${assignments} WHERE id = $1`,
  [report.id],
];
const DRAFTING = `status = 'DRAFTING'`;
const REVIEW = `status = 'PENDING_REVIEW', content_ar = 'يوم جميل', content_source = 'TEMPLATE'`;
const approval = () => `status = 'APPROVED', approved_by = '${ids.user}', approved_at = now()`;
const PUBLISH = `status = 'PUBLISHED', published_at = now()`;

before(async () => {
  await db.create();
  db.migrateAndSeed();
  const name = { name_ar: 'ح', name_en: 'N' };
  await tx(
    insert('organizations', { id: A, slug: 'a', ...name }),
    insert('branches', {
      id: ids.branch,
      tenant_id: A,
      ...name,
      timezone: 'Africa/Cairo',
      closing_time: '16:00',
    }),
    insert('classrooms', {
      id: ids.classroom,
      tenant_id: A,
      branch_id: ids.branch,
      ...name,
      capacity: 10,
      age_min_months: 1,
      age_max_months: 72,
    }),
    insert('users', { id: ids.user, tenant_id: A, email: 'm@example.test', full_name: 'M' }),
  );
});
after(() => db.drop());

test('BR-13 — a report is published out of an approval and out of nothing else', async () => {
  const path = [DRAFTING, REVIEW, approval(), PUBLISH];
  for (let reached = 0; reached < path.length; reached += 1) {
    const report = await newReport();
    for (const step of path.slice(0, reached)) await tx(set(report, step));
    for (const [at, step] of path.entries()) {
      // The next step is allowed, and a refused report may be drafted again.
      if (at === reached || (reached === 2 && at === 0)) continue;
      // Repeating the last step does not change the state, and is covered below.
      if (at === reached - 1 && at < 2) continue;
      await assert.rejects(tx(set(report, step)), { code: '23514' }, `${reached} -> ${at}`);
    }
  }
  await assert.rejects(
    add('daily_reports', {
      child_id: (await newReport()).child_id,
      ...place(),
      date: '2026-09-02',
      status: 'PUBLISHED',
      content_ar: 'x',
      content_source: 'EDITED',
      approved_by: ids.user,
      approved_at: new Date(),
      published_at: new Date(),
    }),
    violates('daily_reports_transition_check'),
  );
});

test('BR-13 — published_at alone, or an approval by nobody, is refused', async () => {
  const report = await newReport();
  await tx(set(report, DRAFTING), set(report, REVIEW));
  const refused = violates('daily_reports_approved_check');
  await assert.rejects(tx(set(report, 'published_at = now()')), refused);
  await assert.rejects(tx(set(report, `status = 'APPROVED'`)), refused);
  await assert.rejects(tx(set(report, `status = 'APPROVED', approved_at = now()`)), refused);
});

test('what was approved is what waited for the review, and it never changes', async () => {
  const report = await newReport();
  await tx(set(report, DRAFTING), set(report, REVIEW));
  const immutable = violates('daily_reports_approved_immutable');
  await assert.rejects(tx(set(report, `${approval()}, content_ar = 'غيره'`)), immutable);
  await tx(set(report, approval()), set(report, PUBLISH));
  for (const change of [`content_ar = 'غيره'`, `content_en = 'x'`, 'published_at = now()'])
    await assert.rejects(tx(set(report, change)), immutable, change);
  await assert.rejects(
    tx([`DELETE FROM daily_reports WHERE id = $1`, [report.id]]),
    violates('daily_reports_immutable'),
  );
});

test('FL-07 — an approved report freezes the activities of its day, but not a dose', async () => {
  const report = await newReport();
  const mood = await add('activity_entries', entry(report));
  await tx(set(report, DRAFTING), set(report, REVIEW), set(report, approval()));
  const frozen = violates('activity_entries_frozen_check');
  await assert.rejects(add('activity_entries', entry(report)), frozen);
  await assert.rejects(
    tx([`UPDATE activity_entries SET deleted_at = now() WHERE id = $1`, [mood.id]]),
    frozen,
  );
  // Another day of the same child is open.
  await add('activity_entries', entry(report, { date: '2026-09-02' }));
  await add('activity_entries', entry(report, { type: 'MEDICATION_ADMIN', payload: {} }));
});

test('an activity that is being saved is not overtaken by the approval', async () => {
  const report = await newReport();
  await tx(set(report, DRAFTING), set(report, REVIEW));
  await withClient(db.urls.api, (teacher) =>
    withClient(db.urls.api, async (reviewer) => {
      await session(reviewer);
      await session(teacher);
      await reviewer.query(...set(report, approval()));
      const late = teacher.query(...insert('activity_entries', entry(report)));
      const outcome = assert.rejects(late, violates('activity_entries_frozen_check'));
      await reviewer.query('COMMIT');
      await outcome;
    }),
  );
});

test('AC2, AC3 — types and naps are checked, and a recorded dose never changes', async () => {
  const report = await newReport();
  await assert.rejects(add('activity_entries', entry(report, { type: 'PARTY' })), {
    code: '22P02',
  });
  const nap = (started_at, ended_at) =>
    add('activity_entries', entry(report, { type: 'NAP', payload: { started_at, ended_at } }));
  const refused = violates('activity_entries_nap_check');
  await assert.rejects(nap('2026-09-01T10:00:00Z', '2026-09-01T09:59:00Z'), refused);
  await assert.rejects(nap('2026-09-01T10:00:00Z', undefined), refused);
  await nap('2026-09-01T10:00:00Z', '2026-09-01T13:30:00+03:00');

  const immutable = violates('activity_entries_immutable');
  const dose = await add(
    'activity_entries',
    entry(report, { type: 'MEDICATION_ADMIN', payload: {} }),
  );
  for (const text of [
    `UPDATE activity_entries SET deleted_at = now() WHERE id = $1`,
    `UPDATE activity_entries SET payload = '{"dose":"x"}' WHERE id = $1`,
    `DELETE FROM activity_entries WHERE id = $1`,
  ])
    await assert.rejects(tx([text, [dose.id]]), immutable);
  const mood = await add('activity_entries', entry(report));
  await assert.rejects(
    tx([`UPDATE activity_entries SET date = '2026-09-02' WHERE id = $1`, [mood.id]]),
    immutable,
  );
});

test('a draft is kept as it was made', async () => {
  const report = await newReport();
  const draft = await add('report_drafts', {
    daily_report_id: report.id,
    source: 'TEMPLATE',
    content_ar: 'x',
    input_hash: '0'.repeat(64),
  });
  await assert.rejects(
    tx([`UPDATE report_drafts SET content_ar = 'y' WHERE id = $1`, [draft.id]]),
    violates('report_drafts_immutable'),
  );
  // Who wrote it is always known (KF-S5-AI-002).
  const by = { daily_report_id: draft.daily_report_id, input_hash: draft.input_hash };
  for (const over of [{ source: 'AI' }, { source: 'TEMPLATE', model: 'x' }])
    await assert.rejects(
      add('report_drafts', { ...by, content_ar: 'y', ...over }),
      violates('report_drafts_ai_check'),
    );
});
