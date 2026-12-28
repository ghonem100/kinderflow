/**
 * KF-S0-RLS-003 — meta-test: proof that the harness can fail. NEEDS POSTGRESQL.
 *
 * A harness that passes everything is indistinguishable from one that checks
 * nothing, and on today's schema (no tenant tables until M-002) the real run is
 * green by construction. So this suite points the same harness at fixtures
 * (fixtures/sensitivity.sql): one correct TENANT_STANDARD table that must pass,
 * and one table per way of getting it wrong that must fail with a message
 * naming that table and the check that caught it.
 *
 * Also covers the coverage rules: an unregistered tenant table, a registered
 * table with no fixture, and an OpenAPI operation with neither probe nor
 * exemption must each fail the run.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { scratchDatabase, withClient } from './db.mjs';
import { runHarness } from './harness.mjs';
import { TENANT_A, TENANT_B } from './tenants.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const db = scratchDatabase('kf_isosens');

const fixtureFor = (table) => ({
  table,
  row: (tenantId) => ({ tenant_id: tenantId, label: `${table}-row` }),
});

/** Harness over one fixture schema, with that schema's one table registered. */
const probe = (schema, table, overrides = {}) =>
  runHarness({
    urls: db.urls,
    schema,
    tenantTables: new Set([table]),
    globalTables: new Set(),
    fixtures: [fixtureFor(table)],
    operations: [],
    endpointProbes: {},
    endpointExemptions: {},
    tenants: [TENANT_A, TENANT_B],
    ...overrides,
  });

const checksFor = (report, subject) =>
  report.failures.filter((f) => f.subject === subject).map((f) => f.check);

before(async () => {
  await db.create();
  const sql = fs.readFileSync(path.join(here, 'fixtures', 'sensitivity.sql'), 'utf8');
  await withClient(db.urls.migrator, (c) => c.query(sql));
});

after(() => db.drop());

test('GREEN — a correct TENANT_STANDARD table passes every check', async () => {
  const report = await probe('iso_clean', 'clean_records');
  assert.deepEqual(report.failures, []);
  assert.equal(report.ok, true);
  assert.deepEqual(report.tables, [{ table: 'clean_records', covered: true, failed: [] }]);
});

for (const [schema, table, mustInclude, why] of [
  ['iso_no_rls', 'no_rls_records', ['S1', 'S3', 'P1', 'P3', 'P6'], 'no RLS at all (AC3)'],
  ['iso_not_forced', 'not_forced_records', ['S2'], 'RLS not FORCED'],
  ['iso_permissive', 'permissive_records', ['S3', 'P1', 'P3'], "a USING (true) policy OR'd in"],
  ['iso_open_write', 'open_write_records', ['S3', 'P6', 'P7'], 'WITH CHECK (true)'],
  ['iso_fail_open', 'fail_open_records', ['P1'], 'fails open with no context'],
]) {
  test(`RED — ${why}: the harness fails and names ${table}`, async () => {
    const report = await probe(schema, table);
    assert.equal(report.ok, false, `${table} slipped through`);
    const checks = checksFor(report, table);
    for (const check of mustInclude) {
      assert.ok(checks.includes(check), `${table}: expected ${check} to fire, got [${checks}]`);
    }
    assert.ok(report.failures.every((f) => f.subject === table || f.subject === '(harness)'));
  });
}

const appendOnly = (schema, table) =>
  probe(schema, table, {
    fixtures: [
      {
        table,
        platformRow: true,
        row: (tenantId) => ({ tenant_id: tenantId, label: 'append' }),
        appendOnly: (row) => ({
          text: `SELECT ${schema}.append($1, $2)`,
          values: Object.values(row),
        }),
      },
    ],
  });

test('GREEN — an append-only partitioned table with no write grants passes', async () => {
  const report = await appendOnly('iso_append_clean', 'append_clean_records');
  assert.deepEqual(report.failures, []);
});

test('RED — an append-only table that can be deleted from, with an open partition', async () => {
  const report = await appendOnly('iso_append_leak', 'append_leak_records');
  assert.deepEqual(new Set(checksFor(report, 'append_leak_records')), new Set(['A1', 'S4']));
});

test('RED — a table with tenant_id that the manifest does not register', async () => {
  const report = await probe('iso_clean', 'clean_records', {
    tenantTables: new Set(),
    fixtures: [],
  });
  assert.equal(report.ok, false);
  assert.match(
    report.failures.find((f) => f.subject === 'clean_records').message,
    /not mark it tenant-scoped/,
  );
});

test('RED — a registered tenant table with no isolation fixture', async () => {
  const report = await probe('iso_clean', 'clean_records', { fixtures: [] });
  assert.equal(report.ok, false);
  assert.match(
    report.failures.find((f) => f.subject === 'clean_records').message,
    /no isolation fixture/,
  );
});

test('RED — an operation with a real permission and no probe or exemption', async () => {
  const report = await probe('iso_clean', 'clean_records', {
    operations: [{ operationId: 'childrenGet', permissionCode: 'child:read' }],
  });
  assert.equal(report.ok, false);
  assert.match(
    report.failures.find((f) => f.subject === 'childrenGet').message,
    /no isolation probe or exemption/,
  );
});

test('RED — an endpoint probe that does not get 404 + SEC-PERM-003', async () => {
  const report = await probe('iso_clean', 'clean_records', {
    operations: [{ operationId: 'childrenGet', permissionCode: 'child:read' }],
    endpointProbes: { childrenGet: async () => ({ status: 200 }) },
  });
  assert.equal(report.ok, false);
  // Both directions, every role.
  assert.equal(
    report.failures.filter((f) => f.subject === 'childrenGet').length,
    TENANT_A.users.length + TENANT_B.users.length,
  );
});

test('GREEN — an endpoint probe that gets 404 + SEC-PERM-003 for every role', async () => {
  const seen = [];
  const report = await probe('iso_clean', 'clean_records', {
    operations: [{ operationId: 'childrenGet', permissionCode: 'child:read' }],
    endpointProbes: {
      childrenGet: async ({ caller, victim }) => {
        seen.push(`${caller.role}:${caller.tenantId}->${victim.id}`);
        return { status: 404, tripwire: 'SEC-PERM-003' };
      },
    },
  });
  assert.deepEqual(report.failures, []);
  assert.equal(new Set(seen).size, TENANT_A.users.length * 2);
});

test('RED — a stale exemption naming an operation that does not exist', async () => {
  const report = await probe('iso_clean', 'clean_records', {
    endpointExemptions: { ghostOperation: 'removed long ago' },
  });
  assert.equal(report.ok, false);
  assert.ok(report.failures.some((f) => f.subject === 'ghostOperation'));
});

// ---------------------------------------------------------------------------
// Two-tier GLOBAL tables (feature_flags shape)
// ---------------------------------------------------------------------------

const twoTier = (schema, table, overrides = {}) =>
  probe(schema, table, {
    tenantTables: new Set(),
    globalTables: new Set([table]),
    fixtures: [],
    twoTierFixtures: [
      {
        table,
        row: (tenantId) => ({ key: `flag-${tenantId}-${Math.random()}`, tenant_id: tenantId }),
      },
    ],
    ...overrides,
  });

test("GREEN — a two-tier global table that hides other tenants' overrides passes", async () => {
  const report = await twoTier('iso_two_tier_clean', 'two_tier_clean_flags');
  assert.deepEqual(report.failures, []);
  assert.deepEqual(report.tables, [
    { table: 'two_tier_clean_flags', covered: true, failed: [], kind: 'two-tier' },
  ]);
});

test('RED — a two-tier global table readable by everyone leaks overrides', async () => {
  const report = await twoTier('iso_two_tier_leak', 'two_tier_leak_flags');
  assert.equal(report.ok, false);
  const checks = checksFor(report, 'two_tier_leak_flags');
  assert.ok(checks.includes('T1') && checks.includes('T2'), `got [${checks}]`);
});

test('RED — a global table with tenant_id and no two-tier fixture', async () => {
  const report = await twoTier('iso_two_tier_clean', 'two_tier_clean_flags', {
    twoTierFixtures: [],
  });
  assert.equal(report.ok, false);
  assert.match(
    report.failures.find((f) => f.subject === 'two_tier_clean_flags').message,
    /no TWO_TIER_FIXTURES entry/,
  );
});

// ---------------------------------------------------------------------------
// The tenant root (organizations shape)
// ---------------------------------------------------------------------------

const root = (schema, overrides = {}) =>
  probe(schema, 'roots', {
    tenantTables: new Set(),
    globalTables: new Set(['roots']),
    fixtures: [
      {
        table: 'roots',
        tenantColumn: 'id',
        platformRegistry: true,
        row: (tenantId) => ({ id: tenantId, label: 'root' }),
      },
    ],
    ...overrides,
  });

test('GREEN — a tenant root that a platform context can list passes', async () => {
  const report = await root('iso_root_clean');
  assert.deepEqual(report.failures, []);
  assert.deepEqual(report.tables, [{ table: 'roots', covered: true, failed: [] }]);
});

test('RED — a tenant root that a platform context can also change', async () => {
  const report = await root('iso_root_leak');
  assert.deepEqual(new Set(checksFor(report, 'roots')), new Set(['S3', 'P8']));
});

test('RED — a global table with a tenant policy and no fixture', async () => {
  const report = await root('iso_root_clean', { fixtures: [] });
  assert.match(
    report.failures.find((f) => f.subject === 'roots').message,
    /its policy reads app.tenant_id/,
  );
});
