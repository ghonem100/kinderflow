/**
 * KF-S0-API-004 — the audit writer against a real database. NEEDS POSTGRESQL.
 *
 * Runs the compiled writer through `withTenant` as `kf_api`, on a scratch
 * database built by the real migration chain.
 * Fails, not skips, when PostgreSQL is unreachable.
 *
 * Tampering is done as the superuser: no runtime role is able to, which is
 * itself one of the things proved here.
 *
 * Run: pnpm --filter @kf/api test:audit
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { PrismaPg } from '@prisma/adapter-pg';

import { PrismaClient } from '../dist/generated/prisma/client.js';
import { runWithAuditContext } from '../dist/shared-kernel/audit/audit-context.js';
import { PrismaAuditWriter } from '../dist/shared-kernel/audit/prisma-audit-writer.js';
import { withPlatform, withTenant } from '../dist/shared-kernel/tenancy/prisma-tenancy.js';
import { getTenantStore } from '../dist/shared-kernel/tenancy/tenant-context.js';
import { scratchDatabase, withClient } from './isolation/db.mjs';

const db = scratchDatabase('kf_audit');
const audit = new PrismaAuditWriter();
const ACTOR = randomUUID();
/** This month's partition; rows written by these tests land in it. */
const PARTITION = `audit_log_${new Date().toISOString().slice(0, 7).replace('-', '_')}`;
const DENIED = { code: '42501', message: /permission denied/ };
let prisma;

before(async () => {
  await db.create();
  db.migrateAndSeed();
  prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: db.urls.api, max: 10 }) });
});

after(async () => {
  await prisma?.$disconnect();
  await db.drop();
});

const inTenant = (tenantId, fn) =>
  withTenant(prisma, tenantId, () =>
    runWithAuditContext({ actorId: ACTOR, traceId: 'trace-0001', ip: '10.0.0.1' }, fn),
  );
const entry = (n) => ({
  action: 'SEC-DATA-003',
  entityType: 'children',
  entityId: randomUUID().toUpperCase(),
  before: { status: 'ADMITTED', version: n, allergies: 'none' },
  after: { status: 'ENROLLED', version: n + 1, allergies: 'peanuts' },
  recordValues: ['version', 'status', 'allergies'],
});
const verify = (tenantId) => inTenant(tenantId, () => audit.verifyChain());
const superuser = (text, values) =>
  withClient(db.urls.super(), async (c) => (await c.query(text, values)).rows);

async function seedChain(n = 3) {
  const tenantId = randomUUID();
  for (let i = 1; i <= n; i += 1) await inTenant(tenantId, () => audit.write(entry(i)));
  return tenantId;
}

test('AC1 — three entries verify after a round trip; altering entry 2 names entry 2', async () => {
  const tenantId = await seedChain();
  const good = await verify(tenantId);
  assert.equal(good.ok, true, JSON.stringify(good));
  assert.equal(good.checked, 3);

  const [row] = await superuser(
    `UPDATE audit_log SET diff = jsonb_set(diff, '{status,after}', '"PAUSED"')
      WHERE tenant_id = $1 AND chain_seq = 2 RETURNING id`,
    [tenantId],
  );
  assert.deepEqual((await verify(tenantId)).brokenAt, {
    chainSeq: 2,
    id: row.id,
    reason: 'ROW_HASH_MISMATCH',
  });
});

test('deleting entry 2 is detected', async () => {
  const tenantId = await seedChain();
  await superuser('DELETE FROM audit_log WHERE tenant_id = $1 AND chain_seq = 2', [tenantId]);
  assert.deepEqual((await verify(tenantId)).brokenAt, {
    chainSeq: 2,
    id: null,
    reason: 'SEQUENCE_MISMATCH',
  });
});

test('AC2 — kf_api cannot update, delete, truncate or insert directly, on table or partition', async () => {
  const tenantId = await seedChain(1);
  await withClient(db.urls.api, async (c) => {
    await c.query(`SELECT set_config('app.tenant_id', $1, false)`, [tenantId]);
    for (const table of ['audit_log', 'audit_log_default', PARTITION]) {
      for (const sql of [
        `UPDATE ${table} SET action = 'SEC-X'`,
        `DELETE FROM ${table}`,
        `TRUNCATE ${table}`,
        `INSERT INTO ${table} SELECT * FROM audit_log`,
      ]) {
        await assert.rejects(() => c.query(sql), DENIED, sql);
      }
    }
    await assert.rejects(() => c.query('SELECT * FROM audit_log_default'), DENIED);
    await assert.rejects(() => c.query(`SELECT * FROM ${PARTITION}`), DENIED);
    await assert.rejects(() => c.query('SET ROLE kf_audit_writer'), DENIED);
  });
  assert.equal((await verify(tenantId)).ok, true);
});

test('kf_audit_writer holds INSERT and nothing else, and cannot create objects', async () => {
  const [p] = await superuser(
    `SELECT has_table_privilege('kf_audit_writer', 'audit_log', 'INSERT') AS insert,
            has_table_privilege('kf_audit_writer', 'audit_log', 'SELECT') AS select,
            has_table_privilege('kf_audit_writer', 'audit_log', 'UPDATE') AS update,
            has_table_privilege('kf_audit_writer', 'audit_log', 'DELETE') AS delete,
            has_schema_privilege('kf_audit_writer', 'public', 'CREATE') AS create,
            (SELECT pg_get_userbyid(proowner) FROM pg_proc WHERE proname = 'audit_log_append') AS owner`,
  );
  assert.deepEqual(p, {
    insert: true,
    select: false,
    update: false,
    delete: false,
    create: false,
    owner: 'kf_audit_writer',
  });
  await withClient(db.urls.auditWriter, async (c) => {
    await assert.rejects(() => c.query(`UPDATE audit_log SET action = 'SEC-X'`), DENIED);
    await assert.rejects(() => c.query('DELETE FROM audit_log'), DENIED);
  });
});

test('AC3 — the stored row names the medical field and holds no value of it', async () => {
  const tenantId = await seedChain(1);
  const [row] = await superuser('SELECT * FROM audit_log WHERE tenant_id = $1', [tenantId]);
  assert.deepEqual(row.diff, {
    status: { before: 'ADMITTED', after: 'ENROLLED' },
    version: { before: 1, after: 2 },
    allergies: { changed: true },
  });
  assert.doesNotMatch(JSON.stringify(row), /peanuts|none/);
  assert.equal(row.actor_id, ACTOR);
  assert.equal(row.trace_id, 'trace-0001');
  assert.equal(row.ip, '10.0.0.1');
});

test('concurrent transactions and concurrent writes in one transaction keep one line', async () => {
  const tenantId = randomUUID();
  await Promise.all(
    Array.from({ length: 8 }, (_, i) =>
      inTenant(tenantId, () => Promise.all([audit.write(entry(i)), audit.write(entry(i))])),
    ),
  );
  const result = await verify(tenantId);
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(result.checked, 16);
});

test('the audit row rolls back with the change it describes', async () => {
  const tenantId = await seedChain(1);
  await assert.rejects(
    () =>
      inTenant(tenantId, async () => {
        await audit.write(entry(2));
        throw new Error('use case failed');
      }),
    /use case failed/,
  );
  await inTenant(tenantId, () => audit.write(entry(3)));
  const result = await verify(tenantId);
  assert.equal(result.ok, true);
  assert.equal(result.checked, 2);
});

test('tenants have separate chains and cannot read or write each other’s', async () => {
  const [a, b] = await Promise.all([seedChain(2), seedChain(1)]);
  assert.equal((await verify(a)).checked, 2);
  assert.equal((await verify(b)).checked, 1);
  await inTenant(a, async () => {
    const { tx } = getTenantStore();
    const rows = await tx.$queryRaw`SELECT DISTINCT tenant_id::text AS t FROM audit_log`;
    assert.deepEqual(rows, [{ t: a }]);
  });
  await assert.rejects(
    () =>
      withClient(db.urls.api, async (c) => {
        await c.query(`SELECT set_config('app.tenant_id', $1, false)`, [a]);
        await c.query(
          `SELECT audit_log_append(uuid_generate_v7(), $1, 9, NULL, NULL, 'SEC-X', NULL, NULL,
                                   '{}', 't', NULL, now(), repeat('0', 64), repeat('0', 64))`,
          [b],
        );
      }),
    /row-level security/,
  );
});

test('the branch is stored and covered by the hash', async () => {
  const tenantId = randomUUID();
  const branchId = randomUUID();
  await inTenant(tenantId, () => audit.write({ ...entry(1), branchId }));
  assert.equal((await verify(tenantId)).ok, true);
  const [row] = await superuser('SELECT branch_id FROM audit_log WHERE tenant_id = $1', [tenantId]);
  assert.equal(row.branch_id, branchId);
  await superuser('UPDATE audit_log SET branch_id = NULL WHERE tenant_id = $1', [tenantId]);
  assert.equal((await verify(tenantId)).brokenAt.reason, 'ROW_HASH_MISMATCH');
});

test('platform entries (no tenant) have their own chain, hidden from tenants', async () => {
  const context = { actorId: null, traceId: 'trace-0002', ip: '10.0.0.2' };
  const inPlatform = (fn) => withPlatform(prisma, () => runWithAuditContext(context, fn));
  await Promise.all(
    Array.from({ length: 4 }, () =>
      inPlatform(() => audit.write({ action: 'SEC-AUTH-002', after: { reason: 'UNKNOWN' } })),
    ),
  );
  const tenantId = await seedChain(1);

  const platform = await inPlatform(() => audit.verifyChain());
  assert.deepEqual([platform.ok, platform.checked], [true, 4]);
  await inPlatform(async () => {
    const rows = await getTenantStore().tx
      .$queryRaw`SELECT count(*)::int AS n FROM audit_log WHERE tenant_id IS NOT NULL`;
    assert.deepEqual(rows, [{ n: 0 }], 'a platform unit of work must not read tenant rows');
  });
  assert.equal((await verify(tenantId)).checked, 1);
  await inTenant(tenantId, async () => {
    const rows = await getTenantStore().tx
      .$queryRaw`SELECT count(*)::int AS n FROM audit_log WHERE tenant_id IS NULL`;
    assert.deepEqual(rows, [{ n: 0 }], 'a tenant must not read platform rows');
  });
});

test('rows land in their monthly partition, and a year of partitions exists', async () => {
  const tenantId = await seedChain(1);
  const [row] = await superuser(
    'SELECT tableoid::regclass::text AS part FROM audit_log WHERE tenant_id = $1',
    [tenantId],
  );
  assert.equal(row.part, PARTITION);
  const parts = await superuser(
    `SELECT inhrelid::regclass::text AS name FROM pg_inherits
      WHERE inhparent = 'audit_log'::regclass`,
  );
  assert.equal(parts.length, 14, '13 months and the default partition');
});

test('a month whose rows are already in the default partition does not fail the deploy', async () => {
  const at = new Date(Date.UTC(new Date().getUTCFullYear() + 5, 0, 15));
  await superuser(
    `INSERT INTO audit_log (tenant_id, chain_seq, action, diff, trace_id, occurred_at, prev_hash, row_hash)
     VALUES ($1, 1, 'SEC-X', '{}', 't', $2, repeat('0', 64), repeat('0', 64))`,
    [randomUUID(), at],
  );
  const { rows } = await withClient(db.urls.migrator, (c) =>
    c.query('SELECT audit_log_ensure_partitions($1::date, 2) AS created', [at]),
  );
  assert.equal(rows[0].created, 1, 'the clashing month is skipped, the next one is created');
});
