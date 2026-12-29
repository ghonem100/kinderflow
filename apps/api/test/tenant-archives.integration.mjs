/**
 * KF-S7-PLAT-005 — everything a nursery has, in one encrypted file. NEEDS POSTGRESQL, REDIS
 * AND THE S3 STORAGE of the dev stack.
 *
 * Run: pnpm --filter @kf/api test:auth
 */
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath, URL } from 'node:url';

import { openArchive } from '../../../tooling/archive/open.mjs';
import { ArchiveWorker } from '../dist/modules/platform/application/archive-worker.js';
import { LEFT_OUT } from '../dist/modules/platform/domain/archive.js';
import { PlatformWorkerModule } from '../dist/modules/platform/index.js';
import { TENANT_SCOPED_TABLES } from '../dist/shared-kernel/tenancy/model-manifest.generated.js';
import { authHarness } from './support/auth-harness.mjs';
import { billingKit } from './support/billing.mjs';
import { nurseryKit, ok, refused } from './support/nursery.mjs';

const TOOL = fileURLToPath(new URL('../../../tooling/archive/open.mjs', import.meta.url));
const REASON = 'The nursery leaves and asked for its data';
const S3 = Object.fromEntries(
  Object.entries({
    KF_S3_ENDPOINT: 'http://localhost:9000',
    KF_S3_ACCESS_KEY_ID: 'kf_dev_minio',
    KF_S3_SECRET_ACCESS_KEY: 'dev_only_minio_password',
    KF_S3_FORCE_PATH_STYLE: 'true',
  }).map(([name, value]) => [name, process.env[name] ?? value]),
);
const kf = authHarness();
const { eventsOf } = nurseryKit(kf);
const { family } = billingKit(kf);
before(() => kf.start([PlatformWorkerModule], S3));
after(() => kf.stop());
beforeEach(() => kf.clearRateLimits());

async function staffMember() {
  const user = await kf.user({ tenantId: null, role: 'SUPER_ADMIN' });
  const { access: token } = await kf.signIn(user);
  const post = (path, body, key = randomUUID()) =>
    kf.request('POST', path, { token, body, headers: { 'idempotency-key': key } });
  const list = async (tenantId) =>
    ok(await kf.get(`/platform/tenants/${tenantId}/exports`, { token }));
  return {
    user,
    post,
    list,
    ask: (tenantId, key) => post(`/platform/tenants/${tenantId}/exports`, { reason: REASON }, key),
    open: async (tenantId) =>
      ok(
        await post('/platform/break-glass', {
          tenant_id: tenantId,
          reason: REASON,
          duration_minutes: 15,
        }),
        201,
      ),
    download: (id) => post(`/platform/tenant-exports/${id}/download`),
    async made(tenantId, id) {
      for (let i = 0; i < 200; i++) {
        const row = (await list(tenantId)).find((it) => it.id === id);
        if (row.status !== 'pending') return row;
        await delay(100);
      }
      return assert.fail('the archive did not come');
    },
  };
}
/** A nursery with a family, money, a national id and a medical note. */
async function filled() {
  const place = await family();
  await place.invoice(150_000);
  ok(await place.pay(50_000), 201);
  await place.parentOf(place.child.id);
  return place;
}

test('AC1, AC2 — the archive is whole, and holds nothing of another nursery', async () => {
  const [place, other] = [await filled(), await filled()];
  const staff = await staffMember();
  const key = randomUUID();
  const asked = ok(await staff.ask(place.id, key), 202);
  assert.deepEqual([asked.status, asked.tenant_id, asked.reason], ['pending', place.id, REASON]);
  assert.equal(ok(await staff.ask(place.id, key), 202).id, asked.id, 'one request, one archive');
  const row = await staff.made(place.id, asked.id);
  assert.equal(row.status, 'ready');
  assert.deepEqual(await staff.list(other.id), []);

  // Not without a grant, and one for another nursery does not count.
  refused(await staff.download(asked.id), 404);
  await staff.open(other.id);
  refused(await staff.download(asked.id), 404);
  await staff.open(place.id);
  refused(await (await staffMember()).download(asked.id), 404);
  const link = ok(await staff.download(asked.id));

  const sealed = Buffer.from(await (await globalThis.fetch(link.url)).arrayBuffer());
  assert.equal(sealed.length, row.size_bytes);
  assert.equal(createHash('sha256').update(sealed).digest('hex'), row.checksum);
  assert.equal(sealed.includes('Mona Ali'), false);

  const { files, manifest } = openArchive(sealed, link.key);
  assert.equal(manifest.tenant.id, place.id);
  // Every table, or a reason why not.
  const tables = [...TENANT_SCOPED_TABLES].filter((table) => !(table in LEFT_OUT));
  assert.deepEqual(
    manifest.files.map(({ name }) => name).sort(),
    [...tables, 'organizations']
      .map((table) => `tables/${table}.jsonl`)
      .concat('media.jsonl')
      .sort(),
  );
  assert.deepEqual(manifest.left_out, LEFT_OUT);
  const rows = (table) =>
    files
      .get(`tables/${table}.jsonl`)
      .toString()
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line));
  for (const table of tables) {
    const [{ count }] = await kf.sql(
      `SELECT count(*)::int AS count FROM "${table}" WHERE tenant_id = $1`,
      [place.id],
    );
    // Reading and downloading were written down after it was made.
    if (table !== 'audit_log' && table !== 'break_glass_grants')
      assert.equal(rows(table).length, count, table);
    for (const it of rows(table)) assert.equal(it.tenant_id, place.id, table);
  }
  assert.equal(rows('guardians')[0].full_name, 'Mona Ali');
  assert.ok(rows('invoices').length === 1 && rows('payments').length === 1);

  // Nothing that identifies the other nursery, anywhere in the file.
  const everything = Buffer.concat([...files.values()]).toString();
  const foreign = await kf.sql(
    `SELECT id::text FROM users WHERE tenant_id = $1 UNION SELECT id::text FROM children
      WHERE tenant_id = $1 UNION SELECT id::text FROM invoices WHERE tenant_id = $1
     UNION SELECT id::text FROM guardians WHERE tenant_id = $1 UNION SELECT $1::text`,
    [other.id],
  );
  assert.ok(foreign.length > 6);
  for (const { id } of foreign) assert.equal(everything.includes(id), false, id);
  for (const it of rows('users')) {
    assert.equal('password_hash' in it, false);
    assert.equal('reset_token_hash' in it, false);
  }

  // Asked for, made and downloaded, each in the log of the nursery.
  const audits = await kf.auditRows(place.id, 'SEC-DATA-001');
  assert.deepEqual(
    audits.map(({ diff }) => diff.step.after),
    ['requested', 'completed', 'downloaded'],
  );
  assert.deepEqual(await eventsOf(place.id, 'TenantExportCompleted'), [{ export_id: asked.id }]);
});

test('AC1 — encrypted columns are readable, and the tool finds what was changed', async () => {
  const place = await family();
  const [{ guardian }] = await place.guardiansOf(place.child.id);
  ok(
    await place.owner.patch(
      `/guardians/${guardian.id}`,
      { national_id: '29001011234567' },
      guardian.version,
    ),
  );
  const staff = await staffMember();
  const { id } = ok(await staff.ask(place.id), 202);
  await staff.made(place.id, id);
  await staff.open(place.id);
  const link = ok(await staff.download(id));
  const sealed = Buffer.from(await (await globalThis.fetch(link.url)).arrayBuffer());
  const guardians = openArchive(sealed, link.key).files.get('tables/guardians.jsonl').toString();
  assert.match(guardians, /"national_id":"29001011234567"/);
  assert.doesNotMatch(guardians, /ciphertext/);

  const folder = mkdtempSync(join(tmpdir(), 'kf-archive-'));
  try {
    const file = join(folder, 'export.kfx');
    writeFileSync(file, sealed);
    const run = (key, ...to) =>
      execFileSync(process.execPath, [TOOL, file, ...to], {
        env: { ...process.env, KF_ARCHIVE_KEY: key },
        stdio: 'pipe',
      }).toString();
    assert.match(run(link.key, join(folder, 'out')), /ok {2}tables\/children\.jsonl {2}1/);
    assert.equal(readFileSync(join(folder, 'out/tables/guardians.jsonl'), 'utf8'), guardians);
    assert.throws(() => run(Buffer.alloc(32).toString('base64url')));
    const changed = Buffer.from(sealed);
    changed[changed.length >> 1] ^= 1;
    writeFileSync(file, changed);
    assert.throws(() => run(link.key));
  } finally {
    rmSync(folder, { recursive: true });
  }
});

test('PLAT-005 — it does not stay, and a second run does no harm', async () => {
  const place = await family();
  const staff = await staffMember();
  const { id } = ok(await staff.ask(place.id), 202);
  await staff.made(place.id, id);
  await staff.open(place.id);
  const worker = kf.app.get(ArchiveWorker);
  await kf.sql(
    `UPDATE tenant_archives SET status = 'pending', finished_at = NULL, expires_at = NULL,
            size_bytes = NULL, checksum = NULL, sealed_key = NULL WHERE id = $1`,
    [id],
  );
  const job = { tenantId: place.id, archiveId: id };
  await Promise.all([worker.make(job), worker.make(job)]);
  const { url, key } = ok(await staff.download(id));
  const sealed = Buffer.from(await (await globalThis.fetch(url)).arrayBuffer());
  assert.equal(openArchive(sealed, key).manifest.tenant.id, place.id, 'the key is of this file');

  await worker.sweep(new Date(Date.now() + 8 * 86_400_000));
  const [row] = await staff.list(place.id);
  assert.equal(row.status, 'expired');
  refused(await staff.download(id), 409, 'STATE_TRANSITION_INVALID');
  assert.equal((await globalThis.fetch(url)).status, 404);
  const [{ sealed_key: left }] = await kf.sql(
    'SELECT sealed_key FROM tenant_archives WHERE id = $1',
    [id],
  );
  assert.equal(left, null);
});

test('PLAT-005 — nobody of a nursery asks for one, and a reason is needed', async () => {
  const place = await family();
  refused(
    await place.owner.post(`/platform/tenants/${place.id}/exports`, { reason: REASON }, undefined, {
      'idempotency-key': randomUUID(),
    }),
    403,
  );
  const staff = await staffMember();
  refused(await staff.ask(randomUUID()), 404);
  refused(await staff.post(`/platform/tenants/${place.id}/exports`, {}), 422);
  refused(await staff.download(randomUUID()), 404);
});
