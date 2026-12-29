/**
 * KF-S6-QA-001 — ten thousand random histories of a family, on the calculations alone:
 * invoices from random plans and discounts, changes by hand, payments, credit, credit notes
 * and reversals. After every step every sum still holds. The same walk over HTTP and the
 * database is in payments.integration.mjs, with fewer steps.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { Money } from '@kf/shared';
import * as fc from 'fast-check';

import { cycleOf, cycleBefore } from '../dist/modules/billing/domain/cycle.js';
import { linesOf, NO_SNAPSHOT, totalsOf } from '../dist/modules/billing/domain/invoice.js';
import { drawFrom, inTurn, release } from '../dist/modules/billing/domain/settle.js';

const egp = (minor) => Money.of(minor, 'EGP');
const sum = (amounts) => Money.sum(amounts, 'EGP');
const name = { ar: 'أ', en: 'a' };

/** Every number that is kept is an integer of minor units, wherever it stands. */
function assertNoFloat(value) {
  if (value instanceof Money) assert.ok(Number.isSafeInteger(value.minor));
  else if (typeof value === 'number') assert.ok(Number.isSafeInteger(value), `${value}`);
  else if (value !== null && typeof value === 'object' && !(value instanceof Date))
    Object.values(value).forEach(assertNoFloat);
}

class Family {
  invoices = [];
  payments = [];
  /** Never changed and never removed. What is taken back is an entry below zero. */
  allocations = [];

  net = (by) => sum(this.allocations.filter(by).map(({ amount }) => amount));
  balance = (it) => it.total.minus(it.credited).minus(this.net((a) => a.invoiceId === it.id));
  left = (it) => (it.reversed ? egp(0) : it.amount.minus(this.net((a) => a.paymentId === it.id)));
  debts = () =>
    this.invoices
      .map((it) => ({ invoiceId: it.id, balance: this.balance(it) }))
      .filter(({ balance }) => balance.isPositive);
  sources = () =>
    this.payments
      .map((it) => ({ paymentId: it.id, left: this.left(it) }))
      .filter(({ left }) => left.isPositive);
  covering = (invoiceId) =>
    this.payments
      .map(({ id }) => ({
        paymentId: id,
        left: this.net((a) => a.paymentId === id && a.invoiceId === invoiceId),
      }))
      .filter(({ left }) => left.isPositive);

  issue({ fees, rules, siblingRank, fromDay, byHand }) {
    const number = this.invoices.length;
    const period = cycleOf(cycleBefore('2026-06', -number), 1);
    const from = new Date(period.from.getTime() + (fromDay - 1) * 86_400_000);
    const lines = linesOf({
      period,
      currency: 'EGP',
      care: { from, to: null },
      assigned: [
        {
          feePlanId: 'plan',
          from: period.from,
          to: null,
          components: fees.map((fee, i) => ({
            ...{ id: `c${i}`, name, type: 'TUITION', period: 'MONTHLY' },
            ...fee,
            amount: egp(fee.amount),
          })),
        },
      ],
      rules: rules.map((rule, i) => ({
        ...{ id: `r${i}`, name, position: i, feePlanId: null },
        ...rule,
        ...(rule.type === 'FIXED' && { amount: egp(rule.amount) }),
      })),
      siblingRank,
      billedBefore: new Set(),
    });
    const calculated = totalsOf(lines, 'EGP').total;
    // A change by hand may not take the total below zero.
    const amount = egp(byHand).atLeast(calculated.negated());
    if (!amount.isZero)
      lines.push({
        ...{ type: 'ADJUSTMENT', description: name, amount, reason: 'x', componentId: null },
        snapshot: NO_SNAPSHOT,
      });
    const { total } = totalsOf(lines, 'EGP');
    this.invoices.push({ id: `i${number}`, lines, total, credited: egp(0) });
  }

  pay({ amount }) {
    const id = `p${this.payments.length}`;
    const parts = inTurn(egp(amount), this.debts());
    this.payments.push({ id, amount: egp(amount), reversed: false });
    this.allocations.push(...parts.map((part) => ({ ...part, paymentId: id })));
  }

  useCredit() {
    const sources = this.sources();
    const parts = inTurn(sum(sources.map(({ left }) => left)), this.debts());
    this.allocations.push(...drawFrom(sources, parts));
  }

  credit({ which, share }) {
    const it = this.invoices[which % (this.invoices.length || 1)];
    if (!it) return;
    it.credited = it.credited.plus(it.total.minus(it.credited).share(share, 100));
    const freed = release(this.covering(it.id), it.total.minus(it.credited));
    this.allocations.push(
      ...freed.map(({ paymentId, left }) => ({
        ...{ paymentId, invoiceId: it.id },
        amount: left.negated(),
      })),
    );
  }

  reverse({ which }) {
    const it = this.payments[which % (this.payments.length || 1)];
    if (!it || it.reversed) return;
    for (const { id: invoiceId } of this.invoices) {
      const held = this.net((a) => a.paymentId === it.id && a.invoiceId === invoiceId);
      if (held.isPositive)
        this.allocations.push({ paymentId: it.id, invoiceId, amount: held.negated() });
    }
    it.reversed = true;
  }

  check() {
    for (const it of this.invoices) {
      assert.ok(sum(it.lines.map(({ amount }) => amount)).equals(it.total), 'lines = total');
      assert.ok(!it.total.isNegative && !it.total.minus(it.credited).isNegative);
      assert.ok(!this.balance(it).isNegative, 'no invoice is paid too much');
      assert.ok(!this.net((a) => a.invoiceId === it.id).isNegative);
    }
    for (const it of this.payments) {
      const used = this.net((a) => a.paymentId === it.id);
      assert.ok(!used.isNegative && used.compare(it.amount) <= 0, 'no payment is used twice');
      if (it.reversed) assert.ok(used.isZero, 'nothing stays paid by what was taken back');
    }
    // What the family owes less its credit is what was billed less what was given.
    const owed = sum(this.invoices.map(this.balance));
    const credit = sum(this.payments.map(this.left));
    const billed = sum(this.invoices.map(({ total, credited }) => total.minus(credited)));
    const paid = sum(this.payments.filter((it) => !it.reversed).map(({ amount }) => amount));
    assert.ok(owed.minus(credit).equals(billed.minus(paid)));
    assertNoFloat([this.invoices, this.payments, this.allocations]);
  }
}

const rate = fc.integer({ min: 1, max: 10_000 });
const rule = fc.oneof(
  fc.record({ type: fc.constant('PERCENTAGE'), rateBp: rate }),
  fc.record({ type: fc.constant('FIXED'), amount: fc.integer({ min: 1, max: 300_000 }) }),
  fc.record({
    type: fc.constant('SIBLING'),
    tiers: fc.array(fc.record({ from_child: fc.integer({ min: 2, max: 5 }), rate_bp: rate }), {
      maxLength: 3,
    }),
  }),
);
const issue = fc.record({
  op: fc.constant('issue'),
  fees: fc.array(
    fc.record({
      amount: fc.nat(1_000_000),
      discountable: fc.boolean(),
      period: fc.constantFrom('MONTHLY', 'MONTHLY', 'YEARLY', 'ONCE'),
    }),
    { minLength: 1, maxLength: 4 },
  ),
  rules: fc.array(rule, { maxLength: 4 }),
  siblingRank: fc.integer({ min: 1, max: 5 }),
  fromDay: fc.integer({ min: 1, max: 28 }),
  byHand: fc.oneof(fc.constant(0), fc.integer({ min: -500_000, max: 500_000 })),
});
const which = fc.nat(20);
const step = fc.oneof(
  { weight: 3, arbitrary: issue },
  {
    weight: 4,
    arbitrary: fc.record({
      op: fc.constant('pay'),
      amount: fc.integer({ min: 1, max: 2_000_000 }),
    }),
  },
  { weight: 2, arbitrary: fc.record({ op: fc.constant('useCredit') }) },
  { weight: 2, arbitrary: fc.record({ op: fc.constant('credit'), which, share: fc.nat(100) }) },
  { weight: 2, arbitrary: fc.record({ op: fc.constant('reverse'), which }) },
);

test('AC1 — 10,000 random histories keep every sum after every step', () => {
  const done = {};
  fc.assert(
    fc.property(fc.array(step, { minLength: 4, maxLength: 14 }), (steps) => {
      const family = new Family();
      for (const { op, ...given } of steps) {
        family[op](given);
        family.check();
        done[op] = (done[op] ?? 0) + 1;
      }
    }),
    { numRuns: 10_000 },
  );
  assert.equal(Object.keys(done).length, 5, 'every kind of step was taken');
});
