/** The command that encrypts stored values again with a new key. */
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { execFile } from 'node:child_process';
import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';
import { promisify } from 'node:util';

import { loadConfig } from '../dist/shared-kernel/config/config.schema.js';
import { FieldCipher } from '../dist/shared-kernel/crypto/field-cipher.js';
import { runWithTenantStore } from '../dist/shared-kernel/tenancy/tenant-context.js';
import { OFFLINE_ENV } from './support/app-harness.mjs';
import { authHarness } from './support/auth-harness.mjs';
import { nurseryKit, ok } from './support/nursery.mjs';

const key = (fill) => Buffer.alloc(32, fill).toString('base64');
const [K1, K2, K3] = [1, 2, 3].map((n) => `k${n}:${key(n)}`);
const sealed = (keys, tenantId, field, value) =>
  runWithTenantStore({ tenantId, tx: {}, origin: 'system' }, async () =>
    new FieldCipher(loadConfig({ ...OFFLINE_ENV, KF_FIELD_KEYS: keys })).encrypt(field, value),
  );
const opened = (keys, tenantId, field, value) =>
  runWithTenantStore({ tenantId, tx: {}, origin: 'system' }, async () =>
    new FieldCipher(loadConfig({ ...OFFLINE_ENV, KF_FIELD_KEYS: keys })).decrypt(field, value),
  );

const kf = authHarness();
const { nursery } = nurseryKit(kf);
before(() => kf.start([], { KF_FIELD_KEYS: `${K2},${K1}` }));
after(() => kf.stop());
beforeEach(() => kf.clearRateLimits());

const command = fileURLToPath(new URL('../dist/rewrite-field-keys.js', import.meta.url));
const run = (...args) =>
  promisify(execFile)(process.execPath, [command, ...args], { env: kf.env }).then(
    ({ stdout }) => ({ code: 0, stdout, stderr: '' }),
    ({ code, stdout, stderr }) => ({ code, stdout, stderr }),
  );
const one = async (text, values) => (await kf.sql(text, values))[0];

test('every old value is under the new key afterwards, in each nursery and for the platform', async () => {
  const NOTE = 'medical_records.notes';
  const ID = 'guardians.national_id';
  const nurseries = [await nursery(), await nursery()];
  for (const place of nurseries) {
    const child = await place.admit();
    place.child = child.id;
    const record = ok(
      await place.manager.post(`/children/${child.id}/medical-records`, {
        category: 'ALLERGY',
        summary: 'Peanuts',
        notes: 'new',
      }),
      201,
    );
    place.record = record.id;
    await kf.sql('UPDATE medical_records SET notes_ciphertext = $2 WHERE id = $1', [
      record.id,
      await sealed(K1, place.id, NOTE, `ملاحظة ${place.id}`),
    ]);
    const [{ guardian }] = await place.guardiansOf(child.id);
    place.guardian = guardian.id;
    // A deleted record is rewritten too: what is under the old key has to end.
    await kf.sql(
      `UPDATE guardians SET national_id_ciphertext = $2, national_id_last4 = '4567', deleted_at = now() WHERE id = $1`,
      [guardian.id, await sealed(K1, place.id, ID, '29001011234567')],
    );
  }
  const admin = await kf.user({ tenantId: null, role: 'SUPER_ADMIN' });
  await kf.sql(
    `INSERT INTO mfa_enrollments (user_id, type, secret_ciphertext) VALUES ($1, 'TOTP', $2)`,
    [admin.id, await sealed(K1, null, 'mfa_enrollments.secret', 'JBSWY3DP')],
  );

  const counted = await run('--check');
  assert.equal(counted.code, 1, counted.stderr);
  assert.match(counted.stdout, /medical_records\.notes\t2 under an older key\t0 written/);
  assert.match(counted.stdout, /5 are not under the first key/);

  const done = await run();
  assert.equal(done.code, 0, done.stdout + done.stderr);
  for (const place of nurseries) {
    const note = await one('SELECT * FROM medical_records WHERE id = $1', [place.record]);
    assert.equal(await opened(K2, place.id, NOTE, note.notes_ciphertext), `ملاحظة ${place.id}`);
    assert.equal(note.version, 1);
    const { national_id_ciphertext: id } = await one('SELECT * FROM guardians WHERE id = $1', [
      place.guardian,
    ]);
    assert.equal(await opened(K2, place.id, ID, id), '29001011234567');
    const [entry] = (await kf.auditRows(place.id, 'FIELD-KEYS-REWRITTEN')).filter(
      ({ diff }) => diff.field.after === NOTE,
    );
    assert.equal(entry.diff.count.after, 1);
    const records = ok(await place.manager.get(`/children/${place.child}/medical-records`));
    assert.equal(records[0].notes, `ملاحظة ${place.id}`);
  }
  assert.equal((await kf.auditRows(null, 'FIELD-KEYS-REWRITTEN')).length, 1);

  const again = await run();
  assert.equal(again.code, 0);
  assert.match(again.stdout, /Everything is under the first key/);
});

test('a value that cannot be read is named and left alone, and the rest goes on', async () => {
  const place = await nursery();
  const child = await place.admit();
  const [{ guardian }] = await place.guardiansOf(child.id);
  const lost = await sealed(K3, place.id, 'guardians.national_id', '1');
  await kf.sql(
    `UPDATE guardians SET national_id_ciphertext = $2, national_id_last4 = '1' WHERE id = $1`,
    [guardian.id, lost],
  );
  const result = await run();
  assert.equal(result.code, 1);
  assert.match(result.stderr, new RegExp(`guardians ${guardian.id}: cannot be read`));
  assert.match(result.stdout, /1 unreadable/);
  const row = await one('SELECT * FROM guardians WHERE id = $1', [guardian.id]);
  assert.equal(row.national_id_ciphertext, lost);
});
