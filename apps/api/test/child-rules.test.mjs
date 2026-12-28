/** KF-S2-CHILD-002 to 009 — the rules about children that need no database. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';

import { pageOf, ranked } from '../dist/modules/children/application/name-search.js';
import {
  ageInMonths,
  checkBirth,
  checkConsents,
  checkGuardians,
  checkWithdrawal,
  dayOf,
  isoDay,
  todayIn,
  yearsAfter,
} from '../dist/modules/children/domain/rules.js';
import { refusalOf } from '../dist/modules/children/domain/pickups.js';
import {
  childViewFor,
  guardianViewFor,
  mayReadNationalId,
  medicalViewFor,
} from '../dist/modules/children/domain/views.js';
import { ConfigError, loadConfig } from '../dist/shared-kernel/config/config.schema.js';
import { FieldCipher } from '../dist/shared-kernel/crypto/field-cipher.js';
import { runWithTenantStore } from '../dist/shared-kernel/tenancy/tenant-context.js';
import { OFFLINE_ENV } from './support/app-harness.mjs';

test('age is counted in completed months', () => {
  const age = (born, on) => ageInMonths(dayOf(born), dayOf(on));
  assert.equal(age('2024-01-15', '2024-01-15'), 0);
  assert.equal(age('2024-01-15', '2026-01-14'), 23);
  assert.equal(age('2024-01-15', '2026-01-15'), 24);
  assert.equal(age('2024-01-31', '2024-02-29'), 0);
});

test('retention counts calendar years, and 29 February ends on the 28th', () => {
  assert.equal(isoDay(yearsAfter(dayOf('2026-03-10'), 5)), '2031-03-10');
  assert.equal(isoDay(yearsAfter(dayOf('2028-02-29'), 5)), '2033-02-28');
});

test('today is the nursery’s day, not the server’s', () => {
  const lateEvening = new Date('2026-12-28T22:30:00Z');
  assert.equal(isoDay(todayIn('Africa/Cairo', lateEvening)), '2026-12-29');
  assert.equal(isoDay(todayIn('UTC', lateEvening)), '2026-12-28');
});

test('a birthday is in the past, and a last day is between the first day and today', () => {
  const today = dayOf('2026-12-28');
  assert.equal(checkBirth('2026-12-28', today), null);
  assert.equal(checkBirth('2026-12-29', today).pointer, '/date_of_birth');
  assert.equal(checkBirth('1999-12-31', today).pointer, '/date_of_birth');
  const enrolledOn = dayOf('2026-09-01');
  assert.equal(checkWithdrawal(today, { today, enrolledOn }), null);
  assert.ok(checkWithdrawal(dayOf('2026-12-29'), { today, enrolledOn }));
  assert.ok(checkWithdrawal(dayOf('2026-08-31'), { today, enrolledOn }));
});

test('BR-04 — the form names a primary guardian, each guardian once', () => {
  const pointers = (...links) => checkGuardians(links).map(({ pointer }) => pointer);
  assert.deepEqual(pointers(), ['/guardians']);
  assert.deepEqual(pointers({ guardian_id: 'a', is_primary: false }), ['/guardians']);
  assert.deepEqual(pointers({ guardian_id: 'a', is_primary: true }), []);
  assert.deepEqual(
    pointers(
      { guardian_id: 'a', is_primary: true },
      { guardian_id: 'a', is_primary: false },
      { is_primary: false },
      { guardian_id: 'b', profile: {}, is_primary: false },
    ),
    ['/guardians/1/guardian_id', '/guardians/2/guardian_id', '/guardians/3/guardian_id'],
  );
  assert.deepEqual(
    checkConsents([{ type: 'A' }, { type: 'B' }, { type: 'A' }]).map(({ pointer }) => pointer),
    ['/consents/2/type'],
  );
});

test('RBAC §4 — which form each role gets', () => {
  const views = (role, own = false) => {
    const roles = new Set(role ? [role] : []);
    return [
      childViewFor(roles, own),
      guardianViewFor(roles, own),
      medicalViewFor(roles, own),
      mayReadNationalId(roles),
    ];
  };
  assert.deepEqual(views('OWNER'), ['full', 'full', 'full', true]);
  assert.deepEqual(views('BRANCH_MANAGER'), ['full', 'full', 'full', true]);
  assert.deepEqual(views('RECEPTIONIST'), ['full', 'full', 'alert', false]);
  assert.deepEqual(views('TEACHER'), ['classroom', 'contact', 'alert', false]);
  assert.deepEqual(views('ACCOUNTANT'), ['billing', 'contact', 'alert', false]);
  assert.deepEqual(views(null, true), ['family', 'full', 'full', false]);
  assert.deepEqual(views('TEACHER', true), ['family', 'full', 'full', false]);
});

test('search puts names that begin with the text first, then words that do', () => {
  const ids = ranked('sa', [
    { id: 'inside', names: ['mousa'] },
    { id: 'second-word', names: ['omar samir'] },
    { id: 'z', names: ['sara z'] },
    { id: 'a', names: ['sara a'] },
    { id: 'english', names: ['x', 'salma'] },
  ]);
  assert.deepEqual(ids, ['a', 'z', 'english', 'second-word', 'inside']);
  assert.deepEqual(pageOf(ids, { after: null, take: 2 }), ['a', 'z']);
  assert.deepEqual(pageOf(ids, { after: 'z', take: 2 }), ['english', 'second-word']);
  assert.deepEqual(pageOf(ids, { after: 'gone', take: 2 }), []);
});

const key = (fill) => Buffer.alloc(32, fill).toString('base64');
const cipherWith = (keys) =>
  new FieldCipher(loadConfig({ ...OFFLINE_ENV, ...(keys && { KF_FIELD_KEYS: keys }) }));
const inTenant = (tenantId, fn) =>
  runWithTenantStore({ tenantId, tx: {}, origin: 'system' }, async () => fn());

test('an encrypted field opens only in its own tenant and column', async () => {
  const cipher = cipherWith();
  const FIELD = 'medical_records.notes';
  const [one, two] = await inTenant('a', () => [
    cipher.encrypt(FIELD, 'ربو خفيف'),
    cipher.encrypt(FIELD, 'ربو خفيف'),
  ]);
  assert.notEqual(one, two, 'the same text never looks the same');
  await inTenant('a', () => {
    assert.equal(cipher.decrypt(FIELD, one), 'ربو خفيف');
    assert.throws(() => cipher.decrypt('guardians.national_id', one));
    const [version, id, iv, sealed] = one.split('.');
    const forged = Buffer.from(sealed, 'base64url');
    forged[0] ^= 1;
    assert.throws(() =>
      cipher.decrypt(FIELD, [version, id, iv, forged.toString('base64url')].join('.')),
    );
  });
  await inTenant('b', () => assert.throws(() => cipher.decrypt(FIELD, one)));
});

test('a new key encrypts, and the old one still opens what it closed', async () => {
  await inTenant('a', () => {
    const FIELD = 'guardians.national_id';
    const old = cipherWith(`k1:${key(1)}`).encrypt(FIELD, '29001011234567');
    const rotated = cipherWith(`k2:${key(2)}, k1:${key(1)}`);
    assert.equal(rotated.decrypt(FIELD, old), '29001011234567');
    assert.match(rotated.encrypt(FIELD, 'x'), /^v1\.k2\./);
    assert.throws(() => cipherWith(`k2:${key(2)}`).decrypt(FIELD, old), /does not have/);
  });
});

test('bad field keys are refused without being printed', () => {
  for (const bad of [key(1), 'k1:c2hvcnQ=', `k1:${key(1)},k1:${key(2)}`, `K 1:${key(1)}`])
    assert.throws(
      () => cipherWith(bad),
      (error) =>
        error instanceof ConfigError &&
        error.message.includes('KF_FIELD_KEYS') &&
        !error.message.includes(bad),
    );
});

test('BR-01 — every way in which a person may not collect a child', () => {
  const today = dayOf('2026-09-01');
  const good = {
    childId: 'c',
    isActive: true,
    approvedAt: today,
    deletedAt: null,
    validUntil: null,
  };
  const ask = (entry, inCare = true) => refusalOf({ child: { id: 'c', inCare }, entry, today });
  const cases = [
    [good, null],
    [{ ...good, validUntil: today }, null],
    [undefined, 'NO_PERSON'],
    [null, 'NOT_ON_LIST'],
    [{ ...good, childId: 'd' }, 'OTHER_CHILD'],
    [{ ...good, deletedAt: today }, 'REMOVED'],
    [{ ...good, approvedAt: null }, 'PENDING_APPROVAL'],
    [{ ...good, isActive: false }, 'SWITCHED_OFF'],
    [{ ...good, validUntil: dayOf('2026-08-31') }, 'EXPIRED'],
  ];
  for (const [entry, refusal] of cases) assert.equal(ask(entry), refusal, String(refusal));
  assert.equal(ask(good, false), 'CHILD_NOT_IN_CARE');

  // Of all combinations, exactly the good ones pass.
  const flags = [true, false];
  for (const inCare of flags)
    for (const own of flags)
      for (const isActive of flags)
        for (const approved of flags)
          for (const removed of flags)
            for (const validUntil of [null, today, dayOf('2026-08-31')]) {
              const entry = {
                childId: own ? 'c' : 'd',
                isActive,
                approvedAt: approved ? today : null,
                deletedAt: removed ? today : null,
                validUntil,
              };
              const fine = inCare && own && isActive && approved && !removed;
              const inTime = validUntil === null || validUntil >= today;
              assert.equal(ask(entry, inCare) === null, fine && inTime);
            }
});
