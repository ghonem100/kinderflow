/**
 * KF-S7-ANLY-001 and -002 — the daily figures: worked out from the domain tables, corrected
 * when they are wrong, and the same after they were thrown away. NEEDS POSTGRESQL AND REDIS.
 *
 * Run: pnpm --filter @kf/api test:auth
 */
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import process from 'node:process';
import { after, before, beforeEach, test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import assert from 'node:assert/strict';

import { AnalyticsWorkerModule, Projector } from '../dist/modules/analytics/index.js';
import { ProjectionWorker } from '../dist/modules/analytics/application/projection-worker.js';
import { AuditWorkerModule } from '../dist/shared-kernel/audit/audit.module.js';
import { AuditPartitions } from '../dist/shared-kernel/audit/audit-partitions.js';
import { OutboxWorkerModule } from '../dist/shared-kernel/outbox/outbox.module.js';
import { QueueRegistry } from '../dist/shared-kernel/queue/queue.registry.js';
import { attendanceKit } from './support/attendance.mjs';
import { authHarness } from './support/auth-harness.mjs';
import { billingKit } from './support/billing.mjs';
import { iso, ok } from './support/nursery.mjs';

const kf = authHarness();
const { family } = billingKit(kf);
const { gate } = attendanceKit(kf);
before(() => kf.start([AnalyticsWorkerModule, AuditWorkerModule, OutboxWorkerModule]));
after(() => kf.stop());
beforeEach(() => kf.clearRateLimits());

const DAY = 86_400_000;
const projector = () => kf.app.get(Projector, { strict: false });
/** What the day is at the nursery, and so many days before it. */
const ago = (days = 0) =>
  iso(
    new Date(
      Date.parse(new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format()) -
        days * DAY,
    ),
  );
const HIDDEN = new Set(['id', 'tenant_id', 'computed_at', 'created_at', 'updated_at']);
async function stored(kit) {
  const rows = await kf.sql(
    `SELECT *, date::text AS date FROM kpi_daily_snapshots s WHERE tenant_id = $1
      ORDER BY s.branch_id, s.date`,
    [kit.id],
  );
  return rows.map((row) =>
    Object.fromEntries(Object.entries(row).filter(([name]) => !HIDDEN.has(name))),
  );
}
/** The figures that are not zero. */
const onDay = async (kit, days, branch = kit.branch) => {
  const row = (await stored(kit)).find((it) => it.date === ago(days) && it.branch_id === branch);
  if (!row) return null;
  return Object.fromEntries(
    Object.entries(row)
      .filter(([name]) => name !== 'branch_id' && name !== 'date')
      .map(([name, value]) => [name, Number(value)])
      .filter(([, value]) => value !== 0),
  );
};
/** As if the nursery had been there for longer. */
const older = async (kit, days) => {
  for (const table of ['branches', 'classrooms'])
    await kf.sql(
      `UPDATE ${table} SET created_at = created_at - make_interval(days => $2) WHERE tenant_id = $1`,
      [kit.id, days],
    );
  for (const table of ['classroom_places', 'child_placements'])
    await kf.sql(
      `UPDATE ${table} SET since = since - make_interval(days => $2) WHERE tenant_id = $1`,
      [kit.id, days],
    );
};
const enrolledSince = (child, days) =>
  kf.sql('UPDATE children SET enrolled_on = $2 WHERE id = $1', [child.id, ago(days)]);

test('children, places and who came, day by day', async () => {
  const kit = await family();
  await older(kit, 10);
  await enrolledSince(kit.child, 5);
  const second = await kit.admit();
  await enrolledSince(second, 3);
  ok(
    await kit.owner.post(
      `/children/${second.id}/withdraw`,
      { reason: 'moved', withdrawn_on: ago(1) },
      second.version,
    ),
  );
  const desk = await kit.as('RECEPTIONIST', { branchId: kit.branch });
  ok(await gate(desk, kit.child, 'CHECK_IN'), 201);
  await projector().project(kit.id);

  assert.equal(await onDay(kit, 11), null, 'the branch was not there yet');
  assert.deepEqual(await onDay(kit, 10), { capacity: 12 });
  assert.deepEqual(await onDay(kit, 5), { capacity: 12, enrolled: 1 });
  assert.deepEqual(await onDay(kit, 3), { capacity: 12, enrolled: 2 });
  assert.deepEqual(await onDay(kit, 1), { capacity: 12, enrolled: 2 }, 'the last day counts');
  assert.deepEqual(await onDay(kit, 0), { capacity: 12, enrolled: 1, present: 1 });
});

test('a classroom that changes and a child that moves do not change the days before', async () => {
  const kit = await family();
  await older(kit, 10);
  await enrolledSince(kit.child, 9);
  const other = await kf.branch(kit.id);
  const room = await kf.classroom(kit.id, other);
  await kf.sql('UPDATE classrooms SET capacity = 20 WHERE id = $1', [kit.room]);
  await kf.sql('UPDATE children SET branch_id = $2, classroom_id = $3 WHERE id = $1', [
    kit.child.id,
    other,
    room,
  ]);
  await projector().project(kit.id);
  assert.deepEqual(await onDay(kit, 1), { capacity: 12, enrolled: 1 });
  assert.deepEqual(await onDay(kit, 0), { capacity: 20 });
  assert.deepEqual(await onDay(kit, 0, other), { capacity: 12, enrolled: 1 });

  await kf.sql(`UPDATE classrooms SET status = 'ARCHIVED' WHERE id = $1`, [kit.room]);
  await projector().project(kit.id);
  assert.deepEqual(await onDay(kit, 0), {}, 'no places in a closed classroom');
  assert.equal((await onDay(kit, 1)).capacity, 12);
});

test('a row from before the histories counts as it is, until it changes', async () => {
  const kit = await family();
  await older(kit, 10);
  await enrolledSince(kit.child, 9);
  await kf.sql('DELETE FROM child_placements WHERE tenant_id = $1', [kit.id]);
  await kf.sql('DELETE FROM classroom_places WHERE tenant_id = $1', [kit.id]);
  await projector().project(kit.id);
  assert.deepEqual(await onDay(kit, 5), { capacity: 12, enrolled: 1 });
  await kf.sql('UPDATE classrooms SET capacity = 20 WHERE id = $1', [kit.room]);
  await projector().project(kit.id);
  assert.equal((await onDay(kit, 5)).capacity, 12);
  assert.equal((await onDay(kit, 0)).capacity, 20);
});

test('money: what moved, the cycle, and the open balances by age', async () => {
  const kit = await family();
  await older(kit, 40);
  const month = ago().slice(0, 7);
  const before = iso(new Date(Date.parse(`${month}-01`) - DAY)).slice(0, 7);
  // Issued 30 days ago, all of them.
  const late = await kit.invoice(10_000, { due: -10, cycle: before });
  const open = await kit.invoice(5_000, { due: 7, cycle: month });
  ok(await kit.pay(4_000, { allocations: [{ invoice_id: late, amount_minor: 4_000 }] }), 201);
  const note = ok(await kit.note(open, 1_000), 201);
  ok(await kit.owner.post(`/credit-notes/${note.id}/approve`));
  await projector().project(kit.id);

  const today = await onDay(kit, 0);
  delete today.capacity;
  delete today.enrolled;
  assert.deepEqual(today, {
    credited_minor: 1_000,
    collected_minor: 4_000,
    cycle_billed_minor: 4_000,
    previous_billed_minor: 10_000,
    previous_paid_minor: 4_000,
    not_due_minor: 4_000,
    not_due_count: 1,
    days_1_30_minor: 6_000,
    days_1_30_count: 1,
  });
  const issued = await onDay(kit, 30);
  assert.equal(issued.issued_minor, 15_000);
  assert.equal(issued.not_due_minor, 15_000, 'ten days before the first was due');
  assert.equal((await onDay(kit, 31)).not_due_minor, undefined);
  const yesterday = await onDay(kit, 1);
  assert.deepEqual(
    [yesterday.days_1_30_minor, yesterday.not_due_minor, yesterday.collected_minor],
    [10_000, 5_000, undefined],
  );

  // The same sums as billing's own.
  const aging = ok(await kit.owner.get('/invoice-aging'));
  assert.deepEqual([aging.total_minor, aging.overdue_minor], [10_000, 6_000]);

  // A payment that is taken back takes the collection back, on its own day.
  const [payment] = ok(await kit.accountant.get('/payments'));
  ok(await kit.reverse(payment), 201);
  await projector().project(kit.id);
  const after = await onDay(kit, 0);
  assert.deepEqual([after.collected_minor, after.days_1_30_minor], [undefined, 10_000]);
});

test('reports that a family opened on the day, once for each', async () => {
  const kit = await family();
  await older(kit, 3);
  const report = async (child, days) => {
    const [{ id }] = await kf.sql(
      `INSERT INTO daily_reports (tenant_id, child_id, branch_id, classroom_id, date, updated_at)
       VALUES ($1, $2, $3, $4, $5, now()) RETURNING id`,
      [kit.id, child.id, kit.branch, kit.room, ago(days)],
    );
    for (const set of [
      `status = 'DRAFTING'`,
      `status = 'PENDING_REVIEW', content_en = 'A day', content_source = 'TEMPLATE',
        opens = jsonb_build_object('${kit.owner.user.id}', now())`,
      `status = 'APPROVED', approved_by = '${kit.owner.user.id}', approved_at = now()`,
      `status = 'PUBLISHED', published_at = now()`,
    ])
      await kf.sql(`UPDATE daily_reports SET ${set} WHERE id = $1`, [id]);
  };
  const second = await kit.admit();
  await report(kit.child, 0);
  await report(second, 0);
  await report(kit.child, 1);
  const parent = await kit.parentOf(kit.child.id);
  for (const days of [0, 0, 1])
    ok(await parent.get(`/children/${kit.child.id}/daily-reports/${ago(days)}`));
  ok(await parent.get(`/children/${kit.child.id}/daily-reports`));
  // Who works there and looks does not count.
  ok(await kit.owner.get(`/children/${second.id}/daily-reports/${ago()}`));
  await projector().project(kit.id);
  const opened = async (days) => {
    const { reports_published: published, reports_opened: same } = await onDay(kit, days);
    return [published, same];
  };
  assert.deepEqual(await opened(0), [2, 1]);
  assert.deepEqual(await opened(1), [1, undefined], 'read a day late');
});

test('AC1, AC2 — a wrong row is corrected and logged, and a rebuild gives the same rows', async () => {
  const kit = await family();
  await older(kit, 40);
  await enrolledSince(kit.child, 20);
  await kit.invoice(10_000, { due: -10 });
  ok(await kit.pay(2_500), 201);
  assert.equal(await projector().project(kit.id), 0, 'nothing to correct at first');
  const right = await stored(kit);
  assert.equal(right.length, 41);
  assert.equal(await projector().project(kit.id, { settled: true }), 0);

  await kf.sql(
    'UPDATE kpi_daily_snapshots SET enrolled = 99, days_1_30_minor = 1 WHERE tenant_id = $1 AND date = $2',
    [kit.id, ago(3)],
  );
  await kf.sql('DELETE FROM kpi_daily_snapshots WHERE tenant_id = $1 AND date = $2', [
    kit.id,
    ago(4),
  ]);
  assert.equal(await projector().project(kit.id, { since: ago(35), settled: true }), 1);
  assert.deepEqual(await stored(kit), right);
  const line = kf.logs.lines.find(({ msg }) => msg === 'a daily figure was wrong and is corrected');
  assert.deepEqual(
    [line.tenantId, line.branchId, line.date, line.fields.sort()],
    [kit.id, kit.branch, ago(3), ['days1To30Minor', 'enrolled']],
  );

  await kf.sql('DELETE FROM kpi_daily_snapshots WHERE tenant_id = $1', [kit.id]);
  const command = join(import.meta.dirname, '../dist/rebuild-figures.js');
  const run = (...args) =>
    execFileSync(process.execPath, [command, ...args], {
      env: { ...process.env, ...kf.env },
      encoding: 'utf8',
      stdio: 'pipe',
    });
  assert.equal(run(kit.id).trim(), kit.id);
  assert.deepEqual(await stored(kit), right);
  assert.throws(() => run('all'), /usage/);
});

test('two at the same time leave one row a day', async () => {
  const kit = await family();
  await older(kit, 5);
  await Promise.all([1, 2, 3, 4].map(() => projector().project(kit.id)));
  assert.equal((await stored(kit)).length, 6);
});

test('an event brings the day up to date, and the night checks each nursery once', async () => {
  const kit = await family();
  const desk = await kit.as('RECEPTIONIST', { branchId: kit.branch });
  ok(await gate(desk, kit.child, 'CHECK_IN'), 201);
  for (let tries = 0; (await onDay(kit, 0))?.present !== 1; tries += 1) {
    assert.ok(tries < 100, 'the figure came');
    await delay(150);
  }

  const queue = kf.app.get(QueueRegistry).queue('projections');
  await queue.pause();
  const night = new Date(`${ago(-1)}T02:30:00Z`);
  await kf.app.get(ProjectionWorker).look(night);
  await kf.app.get(ProjectionWorker).look(night);
  const jobs = await queue.getJobs(['paused', 'waiting', 'completed']);
  const checks = jobs.filter(({ name, data }) => name === 'check' && data.tenantId === kit.id);
  assert.equal(new Set(checks.map(({ id }) => id)).size, checks.length);
  assert.ok(checks.some(({ id }) => id.endsWith(ago(-1))));
  await queue.resume();
});

test('ANLY-001 — next month has its partition of the audit log long before it comes', async () => {
  const partitions = kf.app.get(AuditPartitions);
  const has = async (month) =>
    (await kf.sql('SELECT to_regclass($1) AS it', [`audit_log_${month.replace('-', '_')}`]))[0]
      .it !== null;
  const ahead = new Date();
  ahead.setUTCDate(1);
  ahead.setUTCMonth(ahead.getUTCMonth() + 14);
  const month = iso(ahead).slice(0, 7);
  assert.equal(await has(month), false);
  assert.equal(await partitions.prepare(), 0, 'the deploy made a year');
  // Two months go by without a deploy.
  const later = new Date(Date.now() + 62 * DAY);
  assert.ok((await partitions.prepare(later)) >= 2);
  assert.equal(await has(month), true);
  assert.equal(await partitions.prepare(later), 0);
  const [{ locked }] = await kf.sql(
    `SELECT NOT has_table_privilege('kf_api', $1, 'INSERT, UPDATE, DELETE') AS locked`,
    [`audit_log_${month.replace('-', '_')}`],
  );
  assert.equal(locked, true);
});
