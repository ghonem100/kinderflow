/** KF-S1-AUTH-002 — password policy, hashing and the no-account path. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';

import {
  ARGON2_PARAMS,
  PasswordService,
} from '../dist/modules/iam/application/password.service.js';

const passwords = new PasswordService();

const refusal = (password) => {
  try {
    passwords.assertAcceptable(password);
    return null;
  } catch (error) {
    assert.equal(error.code, 'VALIDATION_FAILED');
    assert.equal(error.errors[0].pointer, '/password');
    return error.errors[0].code;
  }
};

test('AC1 — leaked passwords are refused with their own code', () => {
  for (const password of [
    'password123',
    'PASSWORD123',
    '1234567890',
    'qwertyuiop',
    'sunshine2026!',
  ])
    assert.equal(refusal(password), 'PASSWORD_BREACHED', password);
});

test('length is counted in characters, 10 to 256', () => {
  assert.equal(refusal('kd8Rmq2vT'), 'PASSWORD_TOO_SHORT');
  assert.equal(refusal('😀'.repeat(9)), 'PASSWORD_TOO_SHORT');
  assert.equal(refusal('kd8Rmq2vTz'), null);
  assert.equal(refusal('حضانة الشمس المشرقة'), null);
  assert.equal(refusal('x1'.repeat(128)), null);
  assert.equal(refusal('x1'.repeat(129)), 'PASSWORD_TOO_LONG');
});

test('Argon2id with the documented parameters, and a new salt each time', async () => {
  const [a, b] = await Promise.all([passwords.hash('kd8Rmq2vTz'), passwords.hash('kd8Rmq2vTz')]);
  assert.match(a, /^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
  assert.notEqual(a, b);
  assert.equal(await passwords.verify(a, 'kd8Rmq2vTz'), true);
  assert.equal(await passwords.verify(a, 'kd8Rmq2vTZ'), false);
  assert.equal(passwords.needsRehash(a), false);
  assert.equal(passwords.needsRehash(a.replace('t=2', 't=1')), true);
  assert.equal(ARGON2_PARAMS.memoryCost, 19_456);
});

test('AC2 — an unknown account costs what a wrong password costs', async () => {
  const stored = await passwords.hash('kd8Rmq2vTz');
  await passwords.verify(null, 'warm-up');
  // Interleaved, and the fastest run of each: other tests share the machine, and
  // load only ever adds time.
  const fastest = { wrong: Infinity, unknown: Infinity };
  for (let i = 0; i < 15; i += 1)
    for (const [name, hash] of [
      ['wrong', stored],
      ['unknown', null],
    ]) {
      const start = performance.now();
      assert.equal(await passwords.verify(hash, 'wrong password'), false);
      fastest[name] = Math.min(fastest[name], performance.now() - start);
    }
  const { wrong, unknown } = fastest;
  // Skipping the hash would be hundreds of times faster; noise is not.
  assert.ok(unknown > wrong / 2 && unknown < wrong * 2, `${unknown} ms against ${wrong} ms`);
});
