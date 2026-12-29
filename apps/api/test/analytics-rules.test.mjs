/** KF-S7-ANLY-003 and -006 — the rules of the dashboard that need no database. */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  collectionAlert,
  incidentAlerts,
  occupancyAlerts,
  overdueAlerts,
} from '../dist/modules/analytics/domain/alerts.js';
import { kpiOf, newestOf, shareOf } from '../dist/modules/analytics/domain/kpis.js';
import { checkRange, periodBefore, rangeOf } from '../dist/modules/analytics/domain/range.js';

const nothing = { balance: 0, invoices: 0 };
const day = (more = {}) => ({
  branchId: 'a',
  date: '2026-06-10',
  computedAt: new Date(),
  enrolled: 0,
  capacity: 0,
  present: 0,
  reportsPublished: 0,
  reportsOpened: 0,
  incidents: 0,
  issued: 0,
  credited: 0,
  collected: 0,
  cycle: { billed: 0, paid: 0 },
  previousCycle: { billed: 0, paid: 0 },
  ...more,
  open: {
    not_due: nothing,
    days_1_30: nothing,
    days_31_60: nothing,
    days_61_90: nothing,
    days_over_90: nothing,
    ...more.open,
  },
});

test('a share is in basis points, half up, and null without a whole', () => {
  assert.deepEqual(
    [shareOf(1, 3), shareOf(2, 3), shareOf(13, 12), shareOf(0, 5), shareOf(0, 0)],
    [3333, 6667, 10833, 0, null],
  );
});

test('what is counted as a day ends comes from the newest row of each branch', () => {
  const days = [
    day({ date: '2026-06-09', enrolled: 5, capacity: 10 }),
    day({ date: '2026-06-10', enrolled: 9, capacity: 10 }),
    // Its new day has no row yet.
    day({ branchId: 'b', date: '2026-06-09', enrolled: 1, capacity: 10 }),
  ];
  assert.equal(newestOf(days).length, 2);
  assert.equal(kpiOf('occupancy', days), 5000);
});

test('a day on which nobody came does not lower the attendance', () => {
  const days = [
    day({ enrolled: 10, present: 8 }),
    day({ date: '2026-06-11', enrolled: 10 }),
    day({ date: '2026-06-12', enrolled: 10, present: 10 }),
  ];
  assert.equal(kpiOf('attendance', days), 9000);
  assert.equal(kpiOf('attendance', [days[1]]), null);
});

test('no rows give no answer, and not zero', () => {
  for (const code of [
    'occupancy',
    'attendance',
    'revenue',
    'collection',
    'outstanding',
    'engagement',
  ])
    assert.equal(kpiOf(code, []), null, code);
});

test('the range: the month so far, and what it is compared with', () => {
  const none = { from: undefined, to: undefined };
  assert.deepEqual(rangeOf(none, '2026-06-10'), { from: '2026-06-01', to: '2026-06-10' });
  const before = (from, to) => Object.values(periodBefore({ from, to })).join(' ');
  assert.equal(before('2026-06-01', '2026-06-10'), '2026-05-01 2026-05-10');
  assert.equal(before('2026-03-01', '2026-03-30'), '2026-02-01 2026-02-28', 'a shorter month');
  assert.equal(before('2026-02-01', '2026-02-28'), '2026-01-01 2026-01-31', 'whole with whole');
  assert.equal(before('2026-01-01', '2026-01-01'), '2025-12-01 2025-12-01');
  assert.equal(before('2026-06-05', '2026-06-11'), '2026-05-29 2026-06-04');
  assert.equal(before('2026-05-01', '2026-06-30'), '2026-03-01 2026-04-30');

  const wrong = (from, to) => checkRange({ from, to }, '2026-06-10')?.pointer ?? null;
  assert.equal(wrong('2026-03-11', '2026-06-10'), null, '92 days');
  assert.equal(wrong('2026-03-10', '2026-06-10'), '/filter[from]');
  assert.equal(wrong('2026-06-11', '2026-06-10'), '/filter[from]');
  assert.equal(wrong('2026-06-01', '2026-06-11'), '/filter[to]');
});

test('ANLY-006 — each rule warns from its threshold on, with a link', () => {
  const terms = {
    collectionTargetBp: 9500,
    occupancyDropBp: 500,
    overdueDays: 60,
    overdueCount: 2,
    incidentHours: 24,
  };
  const about = { branchId: null, previousCycle: '2026-05' };
  const collected = (paid) =>
    collectionAlert([day({ previousCycle: { billed: 100, paid } })], terms, about);
  assert.deepEqual(collected(95), []);
  assert.deepEqual(collectionAlert([day()], terms, about), [], 'nothing was billed');
  assert.deepEqual(
    collected(94).map(({ value, threshold, link }) => [value, threshold, link]),
    [[9400, 9500, { section: 'invoices', filter: { cycle: '2026-05', open: 'true' } }]],
  );

  const filled = (enrolled) => [day({ enrolled, capacity: 100 })];
  assert.deepEqual(occupancyAlerts(filled(86), filled(90), terms), []);
  assert.deepEqual(occupancyAlerts(filled(95), filled(90), terms), []);
  assert.deepEqual(occupancyAlerts(filled(50), [], terms), [], 'a new branch');
  assert.deepEqual(
    occupancyAlerts(filled(85), filled(90), terms).map(({ value, link }) => [value, link]),
    [[500, { section: 'classrooms', filter: { branch_id: 'a' } }]],
  );

  const late = (invoices) =>
    overdueAlerts(
      [
        day({
          open: {
            days_31_60: { balance: 5, invoices: 5 },
            days_61_90: { balance: 100, invoices },
            days_over_90: { balance: 10, invoices: 1 },
          },
        }),
      ],
      terms,
    );
  assert.deepEqual(late(0), []);
  assert.deepEqual(
    late(1).map(({ value, count, threshold, link }) => [value, count, threshold, link.section]),
    [[110, 2, 60, 'aging']],
  );

  const since = new Date();
  const [incident] = incidentAlerts([{ branchId: 'a', count: 3, since }], terms);
  assert.deepEqual(
    [incident.severity, incident.count, incident.since, incident.link.section],
    ['critical', 3, since, 'incidents'],
  );
});
