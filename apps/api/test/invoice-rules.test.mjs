/** KF-S6-BILL-006 — how an invoice is calculated (BR-06, BR-07). Pure, so the cases are many. */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { Money } from '@kf/shared';
import * as fc from 'fast-check';

import { bucketOf, dueIn } from '../dist/modules/billing/domain/aging.js';
import { cycleAt, cycleBefore, cycleOf, isTooEarly } from '../dist/modules/billing/domain/cycle.js';
import {
  flagsOf,
  hasManualDiscount,
  linesOf,
  totalsOf,
} from '../dist/modules/billing/domain/invoice.js';
import { siblingRanks } from '../dist/modules/billing/domain/siblings.js';

const egp = (minor) => Money.of(minor, 'EGP');
const day = (iso) => new Date(`${iso}T00:00:00.000Z`);
const iso = (date) => date.toISOString().slice(0, 10);
const name = (en) => ({ ar: en, en });
const JUNE = cycleOf('2026-06', 1);

const fee = (id, minor, more = {}) => ({
  id,
  name: name(id),
  type: 'TUITION',
  amount: egp(minor),
  period: 'MONTHLY',
  discountable: true,
  ...more,
});
const plan = (feePlanId, components, from = '2026-01-01', to = null) => ({
  feePlanId,
  components,
  from: day(from),
  to: to && day(to),
});
const input = (assigned, more = {}) => ({
  period: JUNE,
  currency: 'EGP',
  care: { from: day('2026-01-01'), to: null },
  assigned,
  rules: [],
  siblingRank: 1,
  billedBefore: new Set(),
  ...more,
});
const amounts = (lines) => lines.map(({ type, amount }) => [type, amount.minor]);

test('a cycle goes from the day of the nursery to the day before it', () => {
  const days = ({ month, from, to }) => [month, iso(from), iso(to)];
  assert.deepEqual(days(cycleOf('2026-06', 1)), ['2026-06', '2026-06-01', '2026-06-30']);
  assert.deepEqual(days(cycleOf('2026-12', 15)), ['2026-12', '2026-12-15', '2027-01-14']);
  assert.deepEqual(days(cycleOf('2028-02', 28)), ['2028-02', '2028-02-28', '2028-03-27']);
  assert.equal(cycleAt(day('2026-06-14'), 15).month, '2026-05');
  assert.equal(cycleAt(day('2026-06-15'), 15).month, '2026-06');
  assert.equal(cycleBefore('2026-01'), '2025-12');
  assert.ok(!isTooEarly(cycleOf('2026-09', 1), day('2026-06-30')));
  assert.ok(isTooEarly(cycleOf('2026-10', 1), day('2026-06-30')));
});

test('AC2 — a child from day 10 of a 30-day cycle pays 21 days, and the line says so', () => {
  const care = { from: day('2026-06-10'), to: null };
  const [line] = linesOf(input([plan('p', [fee('a', 250_000)])], { care }));
  assert.equal(line.amount.minor, 175_000);
  assert.deepEqual(line.snapshot, {
    fee_plan_id: 'p',
    component_id: 'a',
    discount_rule_id: null,
    full_amount_minor: 250_000,
    days: 21,
    of_days: 30,
    base_minor: null,
    rate_bp: null,
    sibling_rank: null,
  });
  // The last day in care is billed too, and a third of a piastre is rounded once.
  const gone = { from: day('2026-01-01'), to: day('2026-06-10') };
  const [part] = linesOf(input([plan('p', [fee('a', 100)])], { care: gone }));
  assert.deepEqual([part.amount.minor, part.snapshot.days], [33, 10]);
});

test('a whole cycle is not prorated, whatever the month', () => {
  const lines = linesOf(input([plan('p', [fee('a', 250_000)])]));
  assert.deepEqual(amounts(lines), [['TUITION', 250_000]]);
  assert.equal(lines[0].snapshot.days, null);
  assert.deepEqual(flagsOf(lines, egp(250_000), null), []);
});

test('a plan that changes in the cycle is two parts of it', () => {
  const lines = linesOf(
    input([
      plan('p', [fee('a', 300_000)], '2026-01-01', '2026-06-10'),
      plan('q', [fee('b', 600_000)], '2026-06-11'),
    ]),
  );
  assert.deepEqual(amounts(lines), [
    ['TUITION', 100_000],
    ['TUITION', 400_000],
  ]);
  // The same plan twice, with a gap between: once, for the days of both.
  const twice = linesOf(
    input([
      plan('p', [fee('a', 300_000)], '2026-01-01', '2026-06-10'),
      plan('p', [fee('a', 300_000)], '2026-06-21'),
    ]),
  );
  assert.deepEqual(
    twice.map(({ amount, snapshot }) => [amount.minor, snapshot.days]),
    [[200_000, 20]],
  );
});

test('AC3 — without a plan on a day in care there is nothing to calculate', () => {
  assert.equal(linesOf(input([])), null);
  assert.equal(linesOf(input([plan('p', [fee('a', 1)], '2026-07-01')])), null);
  const care = { from: day('2026-01-01'), to: day('2026-05-31') };
  assert.equal(linesOf(input([plan('p', [fee('a', 1)])], { care })), null);
});

test('what is billed once is whole, and not billed again', () => {
  const once = fee('r', 50_000, { type: 'REGISTRATION', period: 'ONCE', discountable: false });
  const yearly = fee('y', 12_000, { type: 'ACTIVITIES', period: 'YEARLY' });
  const care = { from: day('2026-06-16'), to: null };
  const assigned = [plan('p', [fee('a', 100_000), once, yearly])];
  assert.deepEqual(amounts(linesOf(input(assigned, { care }))), [
    ['TUITION', 50_000],
    ['REGISTRATION', 50_000],
    ['ACTIVITIES', 12_000],
  ]);
  const billedBefore = new Set(['r', 'y', 'a']);
  assert.deepEqual(amounts(linesOf(input(assigned, { billedBefore }))), [['TUITION', 100_000]]);
});

test('BR-07 — discounts are lines of their own, of what may be discounted', () => {
  const rules = [
    {
      id: 's',
      name: name('Siblings'),
      position: 1,
      feePlanId: null,
      type: 'SIBLING',
      tiers: [{ from_child: 2, rate_bp: 1000 }],
    },
    {
      id: 'f',
      name: name('Early'),
      position: 2,
      feePlanId: null,
      type: 'FIXED',
      amount: egp(3_000),
    },
  ];
  const components = [fee('a', 100_000), fee('m', 40_000, { discountable: false })];
  const care = { from: day('2026-06-16'), to: null };
  const lines = linesOf(input([plan('p', components)], { rules, siblingRank: 2, care }));
  assert.deepEqual(amounts(lines), [
    ['TUITION', 50_000],
    ['TUITION', 20_000],
    ['DISCOUNT', -5_000],
    ['DISCOUNT', -1_500],
  ]);
  const [, , sibling, fixed] = lines;
  assert.deepEqual(
    [sibling.description.en, sibling.snapshot.base_minor, sibling.snapshot.rate_bp],
    ['Siblings', 50_000, 1000],
  );
  assert.equal(sibling.snapshot.sibling_rank, 2);
  assert.deepEqual(
    [fixed.snapshot.full_amount_minor, fixed.snapshot.days, fixed.snapshot.of_days],
    [3_000, 15, 30],
  );
  const { subtotal, discount, total } = totalsOf(lines, 'EGP');
  assert.deepEqual([subtotal.minor, discount.minor, total.minor], [70_000, 6_500, 63_500]);
});

test('the flags say what to look at before it is issued', () => {
  const lines = linesOf(input([plan('p', [fee('a', 100)])]));
  const flags = (total, previous) => flagsOf(lines, egp(total), previous && egp(previous));
  assert.deepEqual(flags(150, 100), []);
  assert.deepEqual(flags(151, 100), ['unusual_amount']);
  assert.deepEqual(flags(50, 100), []);
  assert.deepEqual(flags(49, 100), ['unusual_amount']);
  assert.deepEqual(flags(0, null), ['zero_total']);
  const byHand = (minor) => [{ type: 'ADJUSTMENT', amount: egp(minor) }];
  assert.ok(hasManualDiscount(byHand(-1)));
  assert.ok(!hasManualDiscount(byHand(1)));
  // One is enough, and a rule of the nursery is not a change by hand.
  assert.ok(hasManualDiscount([...byHand(5), ...byHand(-1)]));
  assert.ok(!hasManualDiscount([{ type: 'DISCOUNT', amount: egp(-1) }]));

  // One part of a cycle among whole fees, or a line without a snapshot.
  const care = { from: day('2026-06-10'), to: null };
  const fees = [fee('a', 100), fee('b', 100, { period: 'ONCE' })];
  const part = linesOf(input([plan('p', fees)], { care }));
  assert.deepEqual(flagsOf(part, egp(170), null), ['prorated']);
  const adjusted = { ...part[1], type: 'ADJUSTMENT', snapshot: null };
  assert.deepEqual(flagsOf([adjusted], egp(100), null), []);
});

test('a change by hand is neither a fee nor a discount in the totals', () => {
  const line = (type, minor) => ({ type, amount: egp(minor) });
  const totals = totalsOf(
    [line('TUITION', 1000), line('MEALS', 200), line('DISCOUNT', -100), line('ADJUSTMENT', -30)],
    'EGP',
  );
  assert.deepEqual(
    [totals.subtotal, totals.discount, totals.adjustment, totals.total].map((it) => it.minor),
    [1200, 100, -30, 1070],
  );
});

test('siblings share a primary guardian, and count from the first who enrolled', () => {
  const child = (id, enrolled, guardians, born = '2023-01-01') => ({
    id,
    enrolledOn: day(enrolled),
    dateOfBirth: day(born),
    primaryGuardians: guardians,
  });
  const ranks = siblingRanks([
    child('c', '2026-03-01', ['mona']),
    child('a', '2026-01-01', ['mona', 'ali']),
    child('twin2', '2026-04-01', ['hana'], '2023-02-02'),
    child('twin1', '2026-04-01', ['hana'], '2023-02-01'),
    // Third child of Mona's, and second of Ali's.
    child('d', '2026-05-01', ['ali', 'mona']),
    child('alone', '2026-01-01', []),
  ]);
  assert.deepEqual(Object.fromEntries(ranks), {
    a: 1,
    alone: 1,
    c: 2,
    twin1: 1,
    twin2: 2,
    d: 3,
  });
});

test('twins of the same birthday have an order too, and it is always the same', () => {
  const twin = (id) => ({
    id,
    enrolledOn: day('2026-04-01'),
    dateOfBirth: day('2023-02-01'),
    primaryGuardians: ['hana'],
  });
  for (const ids of [
    ['a', 'b', 'c'],
    ['c', 'b', 'a'],
    ['b', 'c', 'a'],
  ]) {
    const ranks = siblingRanks(ids.map(twin));
    assert.deepEqual(
      ['a', 'b', 'c'].map((id) => ranks.get(id)),
      [1, 2, 3],
    );
  }
  // Who enrolled first counts, even when born later.
  const early = { ...twin('z'), enrolledOn: day('2026-03-01'), dateOfBirth: day('2024-01-01') };
  assert.equal(siblingRanks([twin('a'), early]).get('z'), 1);
});

test('the ages of a balance meet without a gap', () => {
  const today = day('2026-06-30');
  const due = (days) => new Date(today.getTime() - days * 86_400_000);
  assert.deepEqual(
    [-1, 0, 1, 30, 31, 60, 61, 90, 91, 4000].map((days) => bucketOf(due(days), today)),
    [
      'not_due',
      'not_due',
      'days_1_30',
      'days_1_30',
      'days_31_60',
      'days_31_60',
      'days_61_90',
      'days_61_90',
      'days_over_90',
      'days_over_90',
    ],
  );
  fc.assert(
    fc.property(fc.integer({ min: -400, max: 400 }), (days) => {
      const { after, until } = dueIn(bucketOf(due(days), today), today);
      assert.ok((after === null || due(days) > after) && (until === null || due(days) <= until));
    }),
  );
});

test('for any plan and any days, the lines sum to a total that is never negative', () => {
  const date = fc.integer({ min: -40, max: 40 }).map((n) => new Date(+JUNE.from + n * 86_400_000));
  const component = fc.record({
    id: fc.uuid(),
    name: fc.constant(name('x')),
    type: fc.constantFrom('TUITION', 'MEALS'),
    amount: fc.integer({ min: 1, max: 100_000_000 }).map(egp),
    period: fc.constantFrom('MONTHLY', 'YEARLY', 'ONCE'),
    discountable: fc.boolean(),
  });
  const rule = fc.record({
    id: fc.uuid(),
    name: fc.constant(name('x')),
    position: fc.integer({ min: 1, max: 9 }),
    feePlanId: fc.constant(null),
    type: fc.constant('PERCENTAGE'),
    rateBp: fc.integer({ min: 1, max: 10_000 }),
  });
  fc.assert(
    fc.property(
      fc.array(component, { minLength: 1, maxLength: 4 }),
      fc.uniqueArray(rule, { maxLength: 4, selector: ({ id }) => id }),
      date,
      date,
      (components, rules, from, change) => {
        const before = { ...plan('p', components), to: new Date(+change - 86_400_000) };
        const lines = linesOf(
          input([before, { ...plan('q', components), from: change }], {
            rules,
            care: { from, to: null },
          }),
        );
        if (lines === null) return;
        const { subtotal, discount, total } = totalsOf(lines, 'EGP');
        assert.ok(!total.isNegative && !discount.isNegative);
        assert.equal(subtotal.minus(discount).minor, total.minor);
        for (const { amount, snapshot } of lines) {
          assert.ok(Number.isSafeInteger(amount.minor));
          if (snapshot.days !== null) assert.ok(snapshot.days >= 1 && snapshot.days < 30);
        }
      },
    ),
    { numRuns: 500 },
  );
});
