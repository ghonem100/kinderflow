/**
 * KF-S0-API-004 — the audit writer against a real database. NEEDS POSTGRESQL.
 *
 * Runs the compiled writer through `withTenant` as `kf_api`, on a scratch
 * database with the development `audit_log` (`prisma/dev/audit_log.sql`).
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
import fs from 'node:fs';
import path from 'node:path';

import { PrismaPg } from '@prisma/adapter-pg';

import { PrismaClient } from '../dist/generated/prisma/client.js';
import { runWithAuditContext } from '../dist/shared-kernel/audit/audit-context.js';
import { PrismaAuditWriter } from '../dist/shared-kernel/audit/prisma-audit-writer.js';
import { withTenant } from '../dist/shared-kernel/tenancy/prisma-tenancy.js';
import { getTenantStore } from '../dist/shared-kernel/tenancy/tenant-context.js';
import { apiRoot, scratchDatabase, withClient } from './isolation/db.mjs';

const db = scratchDatabase('kf_audit');
const audit = new PrismaAuditWriter();
const ACTOR = randomUUID();
const DENIED = { code: '42501', message: /permission denied/ };
let prisma;

before(async () => {
  await db.create();
  db.migrateAndSeed();
  const sql = fs.readFileSync(path.join(apiRoot, 'prisma', 'dev', 'audit_log.sql'), 'utf8');
  await withClient(db.urls.migrator, (c) => c.query(sql));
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
    for (const table of ['audit_log', 'audit_log_default']) {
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
          `SELECT audit_log_append(uuid_generate_v7(), $1, 9, NULL, 'SEC-X', NULL, NULL,
                                   '{}', 't', NULL, now(), repeat('0', 64), repeat('0', 64))`,
          [b],
        );
      }),
    /row-level security/,
  );
});
