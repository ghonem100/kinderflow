/** KF-S6-BILL-004 — the discount engine (BR-07). Pure, so the cases are many. */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { Money } from '@kf/shared';
import * as fc from 'fast-check';

import { discountsFor, inOrder, tierOf } from '../dist/modules/billing/domain/discounts.js';
import { checkTerms } from '../dist/modules/billing/domain/terms.js';

const egp = (minor) => Money.of(minor, 'EGP');
const PLAN = 'plan';
const WHOLE = { days: 30, ofDays: 30 };
const TIERS = [
  { from_child: 2, rate_bp: 1000 },
  { from_child: 3, rate_bp: 2500 },
];
const rule = (id, position, terms, feePlanId = null) => ({ id, position, feePlanId, ...terms });
const percent = (rateBp) => ({ type: 'PERCENTAGE', rateBp });
const fixed = (minor) => ({ type: 'FIXED', amount: egp(minor) });
const siblings = { type: 'SIBLING', tiers: TIERS };
const apply = (rules, { fees = 100_000, rank = 1, part = WHOLE } = {}) =>
  discountsFor({ feePlanId: PLAN, discountable: egp(fees), rules, siblingRank: rank, part });
const amounts = (...args) => apply(...args).map(({ amount }) => amount.minor);
const totalOf = (discounts) =>
  Money.sum(
    discounts.map(({ amount }) => amount),
    'EGP',
  );

test('AC1 — a sibling gets the last tier that they reach', () => {
  assert.deepEqual(
    [1, 2, 3, 4, 9].map((rank) => tierOf(TIERS, rank)?.rate_bp ?? null),
    [null, 1000, 2500, 2500, 2500],
  );
  const rules = [rule('a', 1, siblings)];
  assert.deepEqual(
    [1, 2, 3].map((rank) => amounts(rules, { rank })),
    [[], [10_000], [25_000]],
  );
  const [discount] = apply(rules, { rank: 3 });
  assert.deepEqual(
    [discount.ruleId, discount.base.minor, discount.rateBp, discount.siblingRank],
    ['a', 100_000, 2500, 3],
  );
  // The order in which the tiers are written does not matter.
  assert.equal(tierOf([...TIERS].reverse(), 3).rate_bp, 2500);
  // Only a sibling rule speaks of siblings, and only a percentage of a rate.
  const others = apply([rule('a', 1, percent(1000)), rule('b', 2, fixed(100))], { rank: 3 });
  assert.deepEqual(
    others.map(({ rateBp, siblingRank }) => [rateBp, siblingRank]),
    [
      [1000, null],
      [null, null],
    ],
  );
});

test('the position decides what is taken from what', () => {
  const [tenth, hundred] = [percent(1000), fixed(10_000)];
  assert.deepEqual(amounts([rule('a', 1, tenth), rule('b', 2, hundred)]), [10_000, 10_000]);
  assert.deepEqual(amounts([rule('a', 2, tenth), rule('b', 1, hundred)]), [10_000, 9_000]);
  // The same position: the older rule first, wherever it stands in the list.
  const same = [rule('b', 1, hundred), rule('a', 1, tenth)];
  assert.deepEqual(
    inOrder(same).map(({ id }) => id),
    ['a', 'b'],
  );
});

test('a rule for another plan does not count, and a fixed amount follows the days', () => {
  assert.deepEqual(
    amounts([rule('a', 1, fixed(500), 'other'), rule('b', 2, fixed(700), PLAN)]),
    [700],
  );
  assert.deepEqual(
    amounts([rule('a', 1, fixed(3000))], { part: { days: 10, ofDays: 30 } }),
    [1000],
  );
  assert.deepEqual(amounts([rule('a', 1, fixed(200_000)), rule('b', 2, percent(5000))]), [100_000]);
});

const anyRule = fc.record({
  id: fc.uuid(),
  position: fc.integer({ min: 1, max: 5 }),
  feePlanId: fc.constantFrom(null, PLAN, 'other'),
  terms: fc.oneof(
    fc.integer({ min: 1, max: 10_000 }).map(percent),
    fc.integer({ min: 1, max: 1_000_000 }).map(fixed),
    fc.constant(siblings),
  ),
});
const anyRules = fc
  .array(anyRule, { maxLength: 8 })
  .map((all) => all.map(({ terms, ...it }) => ({ ...it, ...terms })));
const anyCase = fc.record({
  fees: fc.integer({ min: 0, max: 10_000_000 }),
  rank: fc.integer({ min: 1, max: 6 }),
  part: fc.integer({ min: 1, max: 31 }).map((days) => ({ days, ofDays: 31 })),
});
const runs = { numRuns: 2000 };

test('the discounts never take more than the fees, and each starts where the last one ended', () => {
  fc.assert(
    fc.property(anyRules, anyCase, (rules, given) => {
      let left = egp(given.fees);
      for (const { amount, base } of apply(rules, given)) {
        assert.ok(amount.isPositive);
        assert.ok(base.equals(left));
        left = left.minus(amount);
      }
      assert.ok(!left.isNegative);
    }),
    runs,
  );
});

test('the order of the list never matters', () => {
  const shuffled = anyRules.chain((rules) =>
    fc.tuple(
      fc.constant(rules),
      fc.shuffledSubarray(rules, { minLength: rules.length, maxLength: rules.length }),
    ),
  );
  fc.assert(
    fc.property(shuffled, anyCase, ([rules, other], given) => {
      fc.pre(new Set(rules.map(({ id }) => id)).size === rules.length);
      assert.deepEqual(apply(other, given), apply(rules, given));
    }),
    runs,
  );
});

test('fixed amounts alone may change places', () => {
  const amount = fc.integer({ min: 1, max: 100_000 });
  fc.assert(
    fc.property(amount, amount, anyCase, (a, b, given) => {
      const both = (x, y) =>
        totalOf(apply([rule('a', x, fixed(a)), rule('b', y, fixed(b))], given));
      assert.ok(both(1, 2).equals(both(2, 1)));
    }),
    runs,
  );
});

test('a rule has the terms of its type, and no others', () => {
  const codes = (type, terms, complete = true) => {
    const problem = checkTerms(type, terms, { complete });
    return problem && [problem.pointer, problem.code];
  };
  assert.equal(codes('FIXED', { amount_minor: 1 }), null);
  assert.equal(codes('SIBLING', { tiers: TIERS }), null);
  assert.equal(codes('PERCENTAGE', {}, false), null);
  assert.deepEqual(codes('PERCENTAGE', {}), ['/rate_bp', 'required']);
  assert.deepEqual(codes('FIXED', { amount_minor: 1, rate_bp: 1 }), [
    '/rate_bp',
    'not_of_this_type',
  ]);
  assert.deepEqual(codes('SIBLING', { amount_minor: 1 }, false), [
    '/amount_minor',
    'not_of_this_type',
  ]);
});
