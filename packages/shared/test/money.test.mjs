/** KF-S6-BILL-001. The properties run over random amounts; the examples say what they mean. */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import * as fc from 'fast-check';

import {
  CURRENCY_DIGITS,
  isCurrency,
  Money,
  MoneyError,
  parseMoney,
  settleInOrder,
  WHOLE_BP,
} from '../dist/index.js';

const egp = (minor) => Money.of(minor, 'EGP');
const minors = (parts) => parts.map(({ minor }) => minor);
const sum = (parts) => Money.sum(parts, 'EGP');

const RUNS = { numRuns: 2_000 };
const BIG = 1_000_000_000_000;
const amount = fc.integer({ min: -BIG, max: BIG }).map(egp);
const positive = fc.integer({ min: 0, max: BIG }).map(egp);
const weights = fc
  .array(fc.integer({ min: 0, max: 1_000_000 }), { minLength: 1, maxLength: 20 })
  .filter((all) => all.some((weight) => weight > 0));
const property = (...args) => fc.assert(fc.property(...args), RUNS);

// --- construction ---------------------------------------------------------

test('AC2 — nothing but a safe integer becomes an amount', () => {
  for (const wrong of [0.5, 100.01, NaN, Infinity, 2 ** 53, '100', 5n, null, undefined])
    assert.throws(() => egp(wrong), MoneyError, String(wrong));
  assert.throws(() => Money.of(100, 'XXX'), MoneyError);
  assert.throws(() => Money.of(100, 'toString'), MoneyError, 'not a name of the prototype');
  property(
    fc.double({ noInteger: true }),
    (fraction) => void assert.throws(() => egp(fraction), MoneyError),
  );
});

test('an amount never changes, and minus zero is zero', () => {
  const ten = egp(10);
  assert.throws(() => {
    ten.minor = 11;
  }, TypeError);
  assert.ok(Object.is(egp(-0).minor, 0));
  assert.ok(Object.is(egp(0).negated().minor, 0));
  assert.ok(Object.is(egp(-5).allocate([0, 1])[0].minor, 0));
});

test('it goes to the API as minor units and a currency, and is no number', () => {
  assert.equal(JSON.stringify(egp(150_000)), '{"amount_minor":150000,"currency":"EGP"}');
  assert.throws(() => egp(1) + egp(2), MoneyError);
  assert.throws(() => `${egp(1)}`, MoneyError);
});

test('what is refused is said', () => {
  assert.throws(() => egp(1.5), /integer of minor units, got 1.5/);
  assert.throws(() => Money.of(1, 'EUR'), /unknown currency EUR/);
  assert.throws(() => egp(10).share(5, 4), /5 is more than 4/);
  assert.throws(() => egp(10).allocate([0, 0]), /weights are all zero/);
  assert.throws(() => egp(10).times(-1), /a multiplier is an integer from zero, got -1/);
});

test('two currencies never meet', () => {
  const riyal = Money.of(5, 'SAR');
  for (const mix of ['plus', 'minus', 'compare', 'atMost', 'atLeast'])
    assert.throws(() => egp(5)[mix](riyal), /EGP and SAR/, mix);
  assert.throws(() => Money.sum([egp(5), riyal], 'EGP'), MoneyError);
  assert.throws(() => settleInOrder(egp(5), [riyal]), MoneyError);
  assert.equal(egp(5).equals(riyal), false);
  assert.equal(egp(5).equals(egp(6)), false);
  assert.ok(egp(5).equals(egp(5)));
});

test('a sum that leaves the safe integers throws instead of drifting', () => {
  const most = egp(Number.MAX_SAFE_INTEGER);
  assert.throws(() => most.plus(egp(1)), MoneyError);
  assert.throws(() => most.times(2), MoneyError);
  assert.equal(sum(most.allocate([1, 1, 1])).minor, most.minor);
});

// --- adding ---------------------------------------------------------------

test('adding is commutative and associative, and subtracting undoes it', () => {
  property(amount, amount, amount, (a, b, c) => {
    assert.ok(a.plus(b).equals(b.plus(a)));
    assert.ok(
      a
        .plus(b)
        .plus(c)
        .equals(a.plus(b.plus(c))),
    );
    assert.ok(a.plus(b).minus(b).equals(a));
    assert.ok(a.minus(b).equals(a.plus(b.negated())));
  });
  assert.equal(sum([]).minor, 0);
});

test('comparing is an order, with a sign for each side of zero', () => {
  property(amount, amount, (a, b) => {
    assert.equal(Math.sign(a.compare(b)), Math.sign(a.minor - b.minor));
    assert.ok(a.atMost(b).compare(b) <= 0 && a.atLeast(b).compare(b) >= 0);
    assert.ok(a.atMost(b).plus(a.atLeast(b)).equals(a.plus(b)));
    assert.equal([a.isNegative, a.isZero, a.isPositive].filter(Boolean).length, 1);
    assert.equal(a.isNegative, a.minor < 0);
    assert.equal(a.isPositive, a.minor > 0);
  });
});

test('times counts, and takes only counts', () => {
  assert.equal(egp(250).times(3).minor, 750);
  assert.equal(egp(250).times(0).minor, 0);
  for (const wrong of [-1, 1.5, NaN]) assert.throws(() => egp(250).times(wrong), MoneyError);
});

// --- splitting ------------------------------------------------------------

test('AC1 — 100.00 in three is 33.34, 33.33 and 33.33', () => {
  assert.deepEqual(minors(egp(100_00).allocate([1, 1, 1])), [33_34, 33_33, 33_33]);
});

test('what is left goes to the parts that lost the most, then to the first', () => {
  assert.deepEqual(minors(egp(100).allocate([1, 2, 3])), [17, 33, 50]);
  assert.deepEqual(minors(egp(5).allocate([3, 7])), [2, 3], 'a tie goes to the first');
  assert.deepEqual(minors(egp(1).allocate([1, 1, 98])), [0, 0, 1]);
  assert.deepEqual(minors(egp(2).allocate([1, 1, 1])), [1, 1, 0]);
  assert.deepEqual(minors(egp(-5).allocate([3, 7])), [-2, -3], 'a mirror image');
  assert.deepEqual(minors(egp(7).allocate([0, 1])), [0, 7]);
});

test('a split never loses or makes a unit, and no part is off by a whole one', () => {
  property(amount, weights, (whole, by) => {
    const parts = whole.allocate(by);
    assert.equal(parts.length, by.length);
    assert.ok(sum(parts).equals(whole));
    const total = by.reduce((all, weight) => all + BigInt(weight), 0n);
    parts.forEach((part, i) => {
      assert.ok(Number.isSafeInteger(part.minor));
      // |part * total - whole * weight| < total, in exact integers.
      const off = BigInt(part.minor) * total - BigInt(whole.minor) * BigInt(by[i]);
      assert.ok((off < 0n ? -off : off) < total);
      if (by[i] === 0) assert.ok(part.isZero);
    });
  });
});

test('equal weights differ by one unit at most, the larger parts first', () => {
  property(positive, fc.integer({ min: 1, max: 50 }), (whole, count) => {
    const parts = minors(whole.allocate(Array(count).fill(1)));
    assert.ok(parts[0] - parts.at(-1) <= 1);
    assert.deepEqual(
      parts,
      [...parts].sort((a, b) => b - a),
    );
  });
});

test('weights are integers from zero, and not all zero', () => {
  for (const wrong of [[], [0], [0, 0], [-1, 2], [0.5], [NaN]])
    assert.throws(() => egp(100).allocate(wrong), MoneyError, JSON.stringify(wrong));
});

// --- shares ---------------------------------------------------------------

test('a share rounds half up, away from zero', () => {
  assert.equal(egp(1500_00).share(21, 30).minor, 1050_00);
  assert.equal(egp(1000).share(1, 3).minor, 333);
  assert.equal(egp(1000).share(2, 3).minor, 667);
  assert.equal(egp(5).share(1, 2).minor, 3);
  assert.equal(egp(-5).share(1, 2).minor, -3);
  assert.equal(egp(333_33).share(1500, WHOLE_BP).minor, 50_00);
});

test('a share is between nothing and all, grows with its part, and has a rest', () => {
  const parts = fc
    .tuple(fc.nat(WHOLE_BP), fc.nat(WHOLE_BP), fc.integer({ min: 1, max: WHOLE_BP }))
    .map(([a, b, whole]) => [...[a % (whole + 1), b % (whole + 1)].sort((x, y) => x - y), whole]);
  property(positive, parts, (all, [less, more, whole]) => {
    const [small, large] = [all.share(less, whole), all.share(more, whole)];
    assert.ok(!small.isNegative && small.compare(large) <= 0 && large.compare(all) <= 0);
    assert.ok(all.share(0, whole).isZero && all.share(whole, whole).equals(all));
    // To the nearest unit: 2 * |share * whole - all * part| <= whole.
    const off = BigInt(large.minor) * BigInt(whole) - BigInt(all.minor) * BigInt(more);
    assert.ok(2n * (off < 0n ? -off : off) <= BigInt(whole));
  });
  for (const [part, whole] of [
    [2, 1],
    [-1, 5],
    [0, 0],
    [0.5, 1],
    [1, 1.5],
  ])
    assert.throws(() => egp(100).share(part, whole), MoneyError, `${part} of ${whole}`);
});

// --- settling -------------------------------------------------------------

test('BR-09 — a payment settles balances first to last, and the rest is credit', () => {
  const { parts, left } = settleInOrder(egp(1500), [egp(1000), egp(0), egp(300), egp(400)]);
  assert.deepEqual(minors(parts), [1000, 0, 300, 200]);
  assert.equal(left.minor, 0);
  assert.equal(settleInOrder(egp(1500), [egp(1000)]).left.minor, 500);
  assert.equal(settleInOrder(egp(1500), []).left.minor, 1500);
  assert.throws(() => settleInOrder(egp(-1), [egp(5)]), MoneyError);
  assert.throws(() => settleInOrder(egp(1), [egp(-5)]), MoneyError);
});

test('settling pays no balance too much, and skips none that is open', () => {
  property(positive, fc.array(positive, { maxLength: 12 }), (paid, balances) => {
    const { parts, left } = settleInOrder(paid, balances);
    assert.ok(sum(parts).plus(left).equals(paid));
    let isOpen = false;
    parts.forEach((part, i) => {
      assert.ok(!part.isNegative && part.compare(balances[i]) <= 0);
      if (isOpen) assert.ok(part.isZero, 'an earlier one is still open');
      isOpen ||= part.compare(balances[i]) < 0;
    });
    if (isOpen) assert.ok(left.isZero, 'no credit beside an open balance');
  });
});

// --- typing ---------------------------------------------------------------

test('an amount is read as people type it, in both kinds of digits', () => {
  const typed = {
    1500: 1500_00,
    '1,500': 1500_00,
    '1,234,567.89': 1234567_89,
    1500.5: 1500_50,
    ' 0.05 ': 5,
    '٥': 5_00,
    '١٥٠٠٫٥': 1500_50,
    '١٬٥٠٠٫٢٥': 1500_25,
    '١٢٬٥٠٠': 12_500_00,
    '123,500': 123_500_00,
    '۱۲۳': 123_00,
    '007': 7_00,
  };
  for (const [text, minor] of Object.entries(typed))
    assert.equal(parseMoney(text, 'EGP')?.minor, minor, text);
  assert.equal(parseMoney('1.234', 'KWD').minor, 1234, 'three decimals in Kuwait');
});

test('what is not clearly an amount is refused, and never rounded', () => {
  const wrong = [
    '',
    '١٬٥',
    ' ',
    '.',
    '5.',
    '.5',
    '1.234',
    '1,50',
    '15,00',
    '1,5000',
    '-5',
    '+5',
    '1e3',
  ];
  for (const text of [...wrong, '1 500', '5 EGP', '1.2.3', '9'.repeat(20)])
    assert.equal(parseMoney(text, 'EGP'), null, JSON.stringify(text));
});

test('every amount is read back from its own decimals', () => {
  property(positive, fc.constantFrom(...Object.keys(CURRENCY_DIGITS)), ({ minor }, currency) => {
    const digits = CURRENCY_DIGITS[currency];
    const text = String(minor).padStart(digits + 1, '0');
    const typed = `${text.slice(0, -digits)}.${text.slice(-digits)}`;
    assert.equal(parseMoney(typed, currency).minor, minor);
  });
  assert.ok(isCurrency('EGP') && !isCurrency('egp') && !isCurrency('constructor'));
});
