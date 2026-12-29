/**
 * KF-S4-RPT-006 — the drafts are there before the branch closes, once. NEEDS POSTGRESQL
 * AND REDIS.
 *
 * Run: pnpm --filter @kf/api test:auth
 */
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';

import {
  DraftSchedule,
  REPORTS_QUEUE,
} from '../dist/modules/activities/application/draft-schedule.js';
import { ActivitiesWorkerModule } from '../dist/modules/activities/index.js';
import { OutboxWorkerModule } from '../dist/shared-kernel/outbox/outbox.module.js';
import { QueueRegistry } from '../dist/shared-kernel/queue/queue.registry.js';
import { log } from './support/activities.mjs';
import { noonZone } from './support/attendance.mjs';
import { authHarness } from './support/auth-harness.mjs';
import { nurseryKit, ok } from './support/nursery.mjs';

const kf = authHarness();
const { nursery: anyNursery } = nurseryKit(kf);
// With the worker in the same process.
before(() => kf.start([ActivitiesWorkerModule, OutboxWorkerModule], { KF_QUEUE_BACKOFF_MS: '10' }));
after(() => kf.stop());
beforeEach(() => kf.clearRateLimits());

const schedule = () => kf.app.get(DraftSchedule);
/** Where it is noon and the branch closes at `closing`. */
async function nursery(closing = '12:30') {
  const place = await anyNursery();
  await kf.sql('UPDATE branches SET timezone = $2, closing_time = $3 WHERE id = $1', [
    place.branch,
    noonZone(),
    closing,
  ]);
  const teacher = await place.as('TEACHER', { classroomId: place.room });
  const child = await place.admit();
  const { date } = ok(await log(teacher, child, 'MOOD'), 201);
  const report = async (of = child) =>
    ok(await teacher.get(`/daily-reports?filter[date]=${date}`)).find(
      (it) => it.child.id === of.id,
    );
  const due = async () => (await schedule().due()).filter((job) => job.tenantId === place.id);
  return { ...place, teacher, child, date, report, due };
}
async function until(check) {
  for (let i = 0; i < 100; i++) {
    const found = await check();
    if (found) return found;
    await delay(100);
  }
  return assert.fail('it did not happen');
}

test('RPT-006 — a classroom is drafted in the hour before closing, and only once', async () => {
  const place = await nursery();
  const { id, admit, teacher, room, date, report, due } = place;
  const quiet = await admit();
  await kf.sql(
    `INSERT INTO daily_reports (tenant_id, child_id, branch_id, classroom_id, date)
     VALUES ($1, $2, $3, $4, $5)`,
    [id, quiet.id, place.branch, room, date],
  );
  const early = await nursery('18:00');
  assert.deepEqual(await early.due(), [], 'not yet');
  assert.deepEqual(await due(), [{ tenantId: id, classroomId: room, date }]);

  await schedule().queueDue();
  await schedule().queueDue();
  const drafted = await until(async () => {
    const row = await report();
    return row.status === 'PENDING_REVIEW' && row;
  });
  assert.equal(drafted.content_source, 'TEMPLATE');
  assert.equal((await report(quiet)).status, 'EMPTY', 'nothing to tell');
  assert.equal((await early.report()).status, 'EMPTY');
  assert.deepEqual(await due(), []);

  // Again for the same classroom and day, and by two workers at the same time.
  const job = { tenantId: id, classroomId: room, date };
  await Promise.all([schedule().draft(job), schedule().draft(job)]);
  assert.equal((await report()).version, drafted.version);
  const drafts = await kf.sql('SELECT requested_by FROM report_drafts WHERE daily_report_id = $1', [
    drafted.id,
  ]);
  assert.deepEqual(drafts, [{ requested_by: null }]);
  const audits = await kf.auditRows(id, 'REPORT-DRAFTED');
  assert.deepEqual(
    audits.map((row) => row.actor_id),
    [null],
  );

  // What a teacher sent back is the teacher's.
  const path = `/daily-reports/${drafted.id}`;
  ok(await teacher.post(`${path}/open`));
  ok(await teacher.post(`${path}/reject`, { note: 'Needs a warmer tone' }, drafted.version));
  assert.deepEqual(await due(), []);
  await schedule().draft(job);
  assert.equal((await report()).status, 'DRAFTING');
});

test('RPT-006 — what fails is tried again, holds up no other child, and ends in the DLQ', async () => {
  const { id, admit, teacher, child, room, date, report } = await nursery();
  const other = await admit();
  ok(await log(teacher, other, 'MOOD'), 201);
  const worker = schedule();
  const { drafter } = worker;
  let tries = 0;
  worker.drafter = {
    write: (...args) => drafter.write(...args),
    prepare: (row, by) => {
      if (row.childId !== child.id) return drafter.prepare(row, by);
      tries += 1;
      throw new Error('no draft today');
    },
  };
  try {
    await worker.queueDue();
    const queues = kf.app.get(QueueRegistry);
    const dead = await until(async () =>
      (await queues.deadLetterQueue(REPORTS_QUEUE).getJobs()).find(
        ({ data }) => data.data.classroomId === room,
      ),
    );
    assert.deepEqual(dead.data.data, { tenantId: id, classroomId: room, date });
    assert.equal(tries, dead.data.maxAttempts);
    assert.ok(tries > 1);
    assert.equal((await report(other)).status, 'PENDING_REVIEW');
    assert.equal((await report()).status, 'EMPTY');
  } finally {
    worker.drafter = drafter;
  }
  await worker.draft({ tenantId: id, classroomId: room, date });
  assert.equal((await report()).status, 'PENDING_REVIEW');
});
