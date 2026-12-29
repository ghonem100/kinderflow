/**
 * KF-S7-ANLY-003, -004 and -006 — the dashboard over HTTP: each KPI against its own count of
 * the source, who sees what, and the alerts. NEEDS POSTGRESQL AND REDIS.
 *
 * Run: pnpm --filter @kf/api test:auth
 */
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';

import { ProjectionModule, Projector } from '../dist/modules/analytics/index.js';
import { authHarness } from './support/auth-harness.mjs';
import { billingKit } from './support/billing.mjs';
import { iso, ok, refused } from './support/nursery.mjs';

const kf = authHarness();
const { family } = billingKit(kf);
before(() => kf.start([ProjectionModule]));
after(() => kf.stop());
beforeEach(() => kf.clearRateLimits());

const DAY = 86_400_000;
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format();
const ago = (days) => iso(new Date(Date.parse(today()) - days * DAY));
const forget = async () => {
  const keys = await kf.redis.keys('kf:t:*:cache:analytics:*');
  if (keys.length) await kf.redis.del(keys);
};
const project = async (kit) => {
  await kf.app.get(Projector, { strict: false }).project(kit.id);
  await forget();
};
const RANGE = `filter[from]=${ago(20)}&filter[to]=${ago(0)}`;
const overview = async (person, query = RANGE) =>
  ok(await person.get(`/analytics/overview?${query}`));
const kpis = ({ kpis: list }) => Object.fromEntries(list.map((kpi) => [kpi.code, kpi]));

/** A branch, its children, who came, their reports and their invoices, for some days. */
async function filled(kit, { branch, children, present, opened, paid }) {
  await kf.sql(
    `INSERT INTO kpi_daily_snapshots (tenant_id, branch_id, date, enrolled, capacity, present,
       reports_published, reports_opened, incidents, issued_minor, credited_minor,
       collected_minor, cycle_billed_minor, cycle_paid_minor, previous_billed_minor,
       previous_paid_minor, not_due_minor, days_1_30_minor, days_31_60_minor, days_61_90_minor,
       days_over_90_minor, not_due_count, days_1_30_count, days_31_60_count, days_61_90_count,
       days_over_90_count, computed_at, updated_at)
     SELECT $1, $2, d::date, $3, 10, $4, $4, $5, 1, 1000, 100, $6, 10000, $6, 10000, $6,
            100, 200, 300, 0, 0, 1, 2, 3, 0, 0, now(), now()
       FROM generate_series($7::date, $8::date, '1 day') d
     ON CONFLICT DO NOTHING`,
    [kit.id, branch, children, present, opened, paid, ago(60), ago(0)],
  );
  await forget();
}

test('AC1 — each KPI is what a count of the source gives', async () => {
  const kit = await family();
  for (const table of ['branches', 'classrooms'])
    await kf.sql(
      `UPDATE ${table} SET created_at = now() - interval '50 days' WHERE tenant_id = $1`,
      [kit.id],
    );
  await kf.sql('DELETE FROM classroom_places WHERE tenant_id = $1', [kit.id]);
  const second = await kit.admit();
  for (const [child, days] of [
    [kit.child, 40],
    [second, 5],
  ])
    await kf.sql('UPDATE children SET enrolled_on = $2 WHERE id = $1', [child.id, ago(days)]);
  // Came on four days: one of them alone, before the other was there.
  for (const [child, days] of [
    [kit.child, 10],
    [kit.child, 3],
    [second, 3],
    [kit.child, 2],
  ]) {
    const [{ id }] = await kf.sql(
      `INSERT INTO attendance_days (tenant_id, child_id, branch_id, date, updated_at)
       VALUES ($1, $2, $3, $4, now()) RETURNING id`,
      [kit.id, child.id, kit.branch, ago(days)],
    );
    await kf.sql(
      `INSERT INTO attendance_events (tenant_id, attendance_day_id, child_id, branch_id, direction,
         occurred_at, device_recorded_at, client_event_id, sync_status, recorded_by, updated_at)
       VALUES ($1, $2, $3, $4, 'CHECK_IN', $5::date + interval '9 hours', now(), gen_random_uuid(),
               'APPLIED', $6, now())`,
      [kit.id, id, child.id, kit.branch, ago(days), kit.owner.user.id],
    );
  }
  const month = today().slice(0, 7);
  const [first] = [await kit.invoice(30_000, { due: -5, cycle: month }), await kit.invoice(10_000)];
  ok(await kit.pay(12_000, { allocations: [{ invoice_id: first, amount_minor: 12_000 }] }), 201);
  await project(kit);

  const answer = await overview(kit.owner, `filter[from]=${ago(35)}&filter[to]=${ago(0)}`);
  const seen = kpis(answer);
  // The clause of each KPI in BRD §8.1, asked of the domain tables.
  const [source] = await kf.sql(
    `SELECT
       (SELECT round(10000.0 * count(*) / (SELECT sum(capacity) FROM classrooms WHERE tenant_id = $1))
          FROM children WHERE tenant_id = $1 AND status = 'ENROLLED')::int AS occupancy,
       (SELECT sum(total_minor) FROM invoices WHERE tenant_id = $1
          AND issued_at >= $2::date)::int AS revenue,
       (SELECT round(10000.0 * sum(paid_minor) / sum(total_minor)) FROM invoices
         WHERE tenant_id = $1 AND cycle = $3)::int AS collection,
       (SELECT sum(balance_minor) FROM invoices WHERE tenant_id = $1
           AND due_date < $4::date)::int AS outstanding`,
    [kit.id, ago(35), month, ago(0)],
  );
  assert.equal(seen.occupancy.value, source.occupancy);
  assert.equal(seen.revenue.value, source.revenue);
  assert.equal(seen.outstanding.value, source.outstanding);
  // The nursery bills from the first of the month, so the cycle is the month.
  assert.equal(seen.collection.value, source.collection);
  // Four who came, of one, two and two that were there on the three open days.
  assert.equal(seen.attendance.value, 8000);
  assert.equal(seen.engagement.value, null, 'no report was published');
  assert.deepEqual(
    seen.attendance.series.filter(({ value }) => value !== null).map(({ value }) => value),
    [10_000, 10_000, 5000],
  );
  assert.equal(seen.revenue.series.length, 36);

  // AC3
  assert.ok(Date.now() - Date.parse(answer.projected_at) < 60_000);
  assert.deepEqual([seen.occupancy.target, seen.revenue.target], [8500, null]);
});

test('the default is the month so far, and wrong ranges are refused', async () => {
  const { owner } = await family();
  const answer = await overview(owner, '');
  assert.deepEqual([answer.from, answer.to], [`${today().slice(0, 7)}-01`, today()]);
  assert.equal(answer.projected_at, null, 'nothing was worked out yet');
  assert.equal(kpis(answer).revenue.value, null);
  const get = (query) => owner.get(`/analytics/overview?${query}`);
  refused(await get(`filter[to]=${ago(-2)}`), 422, 'VALIDATION_FAILED', '/filter[to]');
  refused(await get(`filter[from]=${ago(92)}`), 422, 'VALIDATION_FAILED', '/filter[from]');
  refused(await get('filter[from]=2026-02-30'), 422, 'VALIDATION_FAILED');
});

test('AC2 — a manager gets their branch without money, an accountant money without children', async () => {
  const kit = await family();
  const other = await kf.branch(kit.id);
  await filled(kit, { branch: kit.branch, children: 8, present: 4, opened: 3, paid: 6000 });
  await filled(kit, { branch: other, children: 2, present: 2, opened: 0, paid: 0 });

  const all = await overview(kit.owner);
  assert.deepEqual(
    all.kpis.map(({ code, value }) => [code, value]),
    [
      ['occupancy', 5000],
      ['attendance', 6000],
      ['revenue', 2 * 21 * 900],
      ['collection', 3000],
      ['outstanding', 1000],
      ['engagement', 5000],
    ],
  );
  assert.equal(all.branches.length, 2);

  const own = await overview(kit.manager);
  assert.deepEqual(
    own.kpis.map(({ code, value }) => [code, value]),
    [
      ['occupancy', 8000],
      ['attendance', 5000],
      ['engagement', 7500],
    ],
  );
  assert.deepEqual(
    own.branches.map((it) => [it.branch_id, it.children, it.revenue_minor, it.overdue_minor]),
    [[kit.branch, 8, null, null]],
  );
  assert.ok(own.alerts.every(({ rule }) => !/collection|overdue/.test(rule)));

  const books = await overview(kit.accountant);
  assert.deepEqual(
    books.kpis.map(({ code }) => code),
    ['revenue', 'collection', 'outstanding'],
  );
  assert.ok(books.branches.every((it) => it.children === null && it.incidents === null));
  assert.equal(books.branches.length, 2);

  // One branch of the owner's, and one that is not the manager's.
  const one = await overview(kit.owner, `${RANGE}&filter[branch_id]=${other}`);
  assert.deepEqual([one.branch_id, kpis(one).occupancy.value], [other, 2000]);
  refused(
    await kit.manager.get(`/analytics/overview?filter[branch_id]=${other}`),
    404,
    'RESOURCE_NOT_FOUND',
  );
});

test('ANLY-004 — the series behind it, and who may ask', async () => {
  const kit = await family();
  await filled(kit, { branch: kit.branch, children: 8, present: 4, opened: 3, paid: 6000 });
  const query = `filter[from]=${ago(3)}&filter[to]=${ago(1)}`;
  const attendance = ok(await kit.manager.get(`/analytics/attendance-trends?${query}`));
  assert.deepEqual(attendance.days[0], { date: ago(3), present: 4, expected: 8, rate_bp: 5000 });
  assert.equal(attendance.days.length, 3);
  const engagement = ok(await kit.owner.get(`/analytics/engagement?${query}`));
  assert.deepEqual(engagement.days.at(-1), {
    date: ago(1),
    published: 4,
    opened_same_day: 3,
    rate_bp: 7500,
  });
  for (const path of ['attendance-trends', 'engagement'])
    refused(await kit.accountant.get(`/analytics/${path}`), 403, 'SCOPE_DENIED');
  for (const path of ['revenue-trends', 'aging'])
    refused(await kit.manager.get(`/analytics/${path}`), 403, 'SCOPE_DENIED');

  const { months } = ok(await kit.accountant.get('/analytics/revenue-trends?filter[months]=2'));
  const daysOfMonth = Number(today().slice(8));
  assert.equal(months.length, 2);
  assert.deepEqual(months[1], {
    month: today().slice(0, 7),
    revenue_minor: daysOfMonth * 900,
    collected_minor: daysOfMonth * 6000,
  });
  assert.equal(ok(await kit.owner.get('/analytics/revenue-trends')).months.length, 12);
  refused(await kit.owner.get('/analytics/revenue-trends?filter[months]=25'), 422);
});

test('ANLY-004 — the ages of the balances are those of billing', async () => {
  const kit = await family();
  for (const [amount, due] of [
    [1_000, 3],
    [2_000, 0],
    [3_000, -1],
    [4_000, -30],
    [5_000, -31],
    [6_000, -61],
    [7_000, -91],
  ])
    await kit.invoice(amount, { due });
  ok(await kit.pay(8_500), 201);
  await project(kit);
  for (const query of ['', `?filter[branch_id]=${kit.branch}`]) {
    const ours = ok(await kit.accountant.get(`/analytics/aging${query}`));
    const theirs = ok(await kit.accountant.get(`/invoice-aging${query}`));
    assert.deepEqual(ours.buckets, theirs.buckets);
    assert.deepEqual(
      [ours.as_of, ours.total_minor, ours.overdue_minor],
      [theirs.as_of, theirs.total_minor, theirs.overdue_minor],
    );
    assert.deepEqual(ours.branches[0].buckets, theirs.buckets);
  }
});

test('ANLY-006 — the alerts follow the settings of the nursery', async () => {
  const kit = await family();
  await filled(kit, { branch: kit.branch, children: 8, present: 4, opened: 3, paid: 6000 });
  await kf.sql('UPDATE kpi_daily_snapshots SET enrolled = 7 WHERE tenant_id = $1 AND date = $2', [
    kit.id,
    ago(0),
  ]);
  for (const [severity, hours] of [
    ['SERIOUS', 30],
    ['SERIOUS', 5],
    ['MINOR', 30],
  ]) {
    const [{ id }] = await kf.sql(
      `INSERT INTO incidents (tenant_id, child_id, branch_id, filing_id, type, severity,
         occurred_at, description, filed_by, updated_at)
       VALUES ($1, $2, $3, gen_random_uuid(), 'FALL', $4, now() - interval '4 days', 'x', $5, now())
       RETURNING id`,
      [kit.id, kit.child.id, kit.branch, severity, kit.owner.user.id],
    );
    await kf.sql(
      `UPDATE incidents SET status = 'APPROVED', approved_by = $2, approved_at = now() - interval '3 days'
        WHERE id = $1`,
      [id, kit.owner.user.id],
    );
    await kf.sql(
      `UPDATE incidents SET status = 'NOTIFIED', notified_at = now() - $2 * interval '1 hour'
        WHERE id = $1`,
      [id, hours],
    );
  }
  const alerts = async (person = kit.owner) =>
    (await overview(person)).alerts.map((it) => [it.rule, it.value, it.count, it.threshold]);
  assert.deepEqual(await alerts(), [
    ['incident_unacknowledged', null, 1, 24],
    ['collection_below_target', 6000, null, 9500],
    ['overdue_beyond_threshold', 300, 3, 30],
    ['occupancy_drop', 1000, null, 500],
  ]);
  assert.deepEqual(
    (await alerts(kit.manager)).map(([rule]) => rule),
    ['incident_unacknowledged', 'occupancy_drop'],
  );

  // Not from the cache: the settings are part of what it is kept under.
  const { analytics, version } = ok(await kit.owner.get('/settings'));
  assert.deepEqual(analytics, {
    occupancy_target_bp: 8500,
    collection_target_bp: 9500,
    engagement_target_bp: 7000,
    occupancy_drop_bp: 500,
    overdue_days: 30,
    overdue_count: 1,
    incident_hours: 24,
    alerts_off: [],
  });
  const changes = {
    collection_target_bp: 6000,
    overdue_count: 4,
    incident_hours: 2,
    alerts_off: ['occupancy_drop'],
  };
  ok(await kit.owner.patch('/settings', { analytics: changes }, version));
  assert.deepEqual(await alerts(), [['incident_unacknowledged', null, 2, 2]]);
  const [entry] = await kf.auditRows(kit.id, 'SETTINGS-UPDATED');
  assert.ok(JSON.stringify(entry).includes('alert_overdue_count'));
});

test('a minute from the cache, and never what somebody else may see', async () => {
  const kit = await family();
  await filled(kit, { branch: kit.branch, children: 8, present: 4, opened: 3, paid: 6000 });
  assert.equal(kpis(await overview(kit.owner)).occupancy.value, 8000);
  await kf.sql('UPDATE kpi_daily_snapshots SET enrolled = 5 WHERE tenant_id = $1', [kit.id]);
  assert.equal(kpis(await overview(kit.owner)).occupancy.value, 8000);
  assert.equal(kpis(await overview(kit.manager)).revenue, undefined);
  const [key] = await kf.redis.keys(`kf:t:${kit.id}:cache:analytics:*`);
  assert.ok((await kf.redis.ttl(key)) <= 60);
  await forget();
  assert.equal(kpis(await overview(kit.owner)).occupancy.value, 5000);
});
