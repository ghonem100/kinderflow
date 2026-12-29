/** KF-S6-PAY-001, -003 — how money is spread over invoices (BR-09). Pure. */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { Money } from '@kf/shared';
import * as fc from 'fast-check';

import { drawFrom, inTurn, release } from '../dist/modules/billing/domain/settle.js';

const egp = (minor) => Money.of(minor, 'EGP');
const debts = (...minors) =>
  minors.map((minor, i) => ({ invoiceId: `i${i + 1}`, balance: egp(minor) }));
const sources = (...minors) =>
  minors.map((minor, i) => ({ paymentId: `p${i + 1}`, left: egp(minor) }));
const plain = (items) =>
  items.map(({ paymentId, invoiceId, amount, left }) =>
    [paymentId, invoiceId, (amount ?? left).minor].filter((it) => it !== undefined),
  );
const total = (items) =>
  Money.sum(
    items.map(({ amount, left }) => amount ?? left),
    'EGP',
  ).minor;

test('the oldest debt is paid first, and one that gets nothing is left out', () => {
  assert.deepEqual(plain(inTurn(egp(150), debts(100, 100, 100))), [
    ['i1', 100],
    ['i2', 50],
  ]);
  assert.deepEqual(plain(inTurn(egp(500), debts(100))), [['i1', 100]]);
  assert.deepEqual(inTurn(egp(0), debts(100)), []);
});

test('credit is drawn from the oldest payment first', () => {
  const parts = inTurn(egp(120), debts(50, 100));
  assert.deepEqual(plain(drawFrom(sources(70, 80), parts)), [
    ['p1', 'i1', 50],
    ['p1', 'i2', 20],
    ['p2', 'i2', 50],
  ]);
  assert.throws(() => drawFrom(sources(10), parts), RangeError);
});

test('what a credit note frees is taken from the last payment first', () => {
  assert.deepEqual(plain(release(sources(60, 30, 10), egp(50))), [
    ['p3', 10],
    ['p2', 30],
    ['p1', 10],
  ]);
  assert.deepEqual(release(sources(60, 30), egp(90)), []);
  assert.deepEqual(release([], egp(0)), []);
  // A payment that has nothing left on the invoice is not named.
  assert.deepEqual(plain(release(sources(60, 0), egp(50))), [['p1', 10]]);
});

test('whatever the numbers, nothing is lost and nothing is made', () => {
  const minors = fc.array(fc.integer({ min: 1, max: 100_000_000 }), { maxLength: 8 });
  fc.assert(
    fc.property(minors, minors, fc.nat(100_000_000), (paid, owed, allowed) => {
      const [have, owes] = [sources(...paid), debts(...owed)];
      const parts = inTurn(egp(total(have)), owes);
      const drawn = drawFrom(have, parts);
      assert.equal(
        total(parts),
        Math.min(
          total(have),
          owed.reduce((a, b) => a + b, 0),
        ),
      );
      assert.equal(total(drawn), total(parts));
      for (const { paymentId, left } of have)
        assert.ok(total(drawn.filter((it) => it.paymentId === paymentId)) <= left.minor);
      assert.equal(total(release(have, egp(allowed))), Math.max(0, total(have) - allowed));
    }),
    { numRuns: 1000 },
  );
});
