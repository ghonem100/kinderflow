/** The codes of an authenticator app, against the test vectors of RFC 6238 and RFC 4648. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';

import {
  base32,
  codeAt,
  newRecoveryCodes,
  newSecret,
  otpauthUrl,
  recoveryHash,
  stepOf,
} from '../dist/modules/iam/domain/totp.js';

const SECRET = base32(Buffer.from('12345678901234567890'));

test('RFC 6238 appendix B, the last six digits', () => {
  for (const [seconds, code] of [
    [59, '287082'],
    [1111111109, '081804'],
    [1111111111, '050471'],
    [1234567890, '005924'],
    [2000000000, '279037'],
    [20000000000, '353130'],
  ])
    assert.equal(codeAt(SECRET, Math.floor(seconds / 30)), code);
});

test('RFC 4648 base32, without padding', () => {
  for (const [text, encoded] of [
    ['', ''],
    ['f', 'MY'],
    ['fo', 'MZXQ'],
    ['foo', 'MZXW6'],
    ['foob', 'MZXW6YQ'],
    ['fooba', 'MZXW6YTB'],
    ['foobar', 'MZXW6YTBOI'],
  ])
    assert.equal(base32(Buffer.from(text)), encoded);
});

test('a code counts one step early or late, and never twice', () => {
  const step = 40_000_000;
  const now = new Date(step * 30_000 + 10_000);
  const of = (offset, lastUsed = null) =>
    stepOf(SECRET, codeAt(SECRET, step + offset), { now, lastUsed });
  assert.deepEqual(
    [-2, -1, 0, 1, 2].map((offset) => of(offset)),
    [null, step - 1, step, step + 1, null],
  );
  assert.equal(of(0, BigInt(step)), null);
  assert.equal(of(-1, BigInt(step)), null, 'nor one from before it');
  assert.equal(of(1, BigInt(step)), step + 1);
  for (const code of ['', '12345', '1234567', 'ABCDEF'])
    assert.equal(stepOf(SECRET, code, { now, lastUsed: null }), null);
});

test('secrets and recovery codes are long, and a code is known however it is typed', () => {
  assert.match(newSecret(), /^[A-Z2-7]{32}$/);
  const codes = newRecoveryCodes();
  assert.equal(new Set(codes).size, 10);
  for (const code of codes) assert.match(code, /^([A-Z2-7]{4}-){3}[A-Z2-7]{4}$/);
  assert.equal(
    recoveryHash(` ${codes[0].toLowerCase().replaceAll('-', ' ')}`),
    recoveryHash(codes[0]),
  );
});

test('the address in the QR code cannot add a parameter', () => {
  const url = new globalThis.URL(otpauthUrl(SECRET, 'a&secret=x?@example.test'));
  assert.deepEqual(
    [...url.searchParams],
    [
      ['secret', SECRET],
      ['issuer', 'KinderFlow'],
    ],
  );
});
