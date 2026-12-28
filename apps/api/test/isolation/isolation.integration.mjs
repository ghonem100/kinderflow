/**
 * KF-S0-RLS-003 — the PR-blocking tenant isolation run. NEEDS POSTGRESQL AND REDIS.
 *
 * Builds a scratch database exactly as production is built (bootstrap.sql,
 * `prisma migrate deploy`, seed), then runs the harness over the REAL schema
 * with the REAL manifest and the REAL OpenAPI operation list. Any uncovered
 * tenant table or operation fails the run, as does any cross-tenant read or
 * write that succeeds.
 *
 * Like the API-003 suite, it fails rather than skips when PostgreSQL is not
 * or Redis is not
 * reachable: a gate that goes green by not running is no gate.
 *
 * The report is printed, and also written to $KF_ISOLATION_REPORT when set (CI
 * points it at $GITHUB_STEP_SUMMARY).
 *
 * DELIBERATE LEAK (requirement 4). The last test is skipped unless
 * KF_ISOLATION_VERIFY_LEAK=1. Un-skipped, it adds a tenant table with no policy
 * to the scratch database and runs the same assertion — and must go RED,
 * naming that table. CI's `isolation-leak-verification` job runs it and
 * requires the failure.
 *
 * Run: pnpm --filter @kf/api test:isolation
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import process from 'node:process';

import { ALL_PERMISSIONS, OPERATIONS } from '@kf/contracts';

import {
  GLOBAL_TABLES,
  TENANT_SCOPED_TABLES,
} from '../../src/shared-kernel/tenancy/model-manifest.generated.ts';
import {
  ENDPOINT_EXEMPTIONS,
  ENDPOINT_PROBES,
  TABLE_FIXTURES,
  TWO_TIER_FIXTURES,
} from './coverage.mjs';
import { scratchDatabase, withClient } from './db.mjs';
import { derivePairs } from '../../prisma/seed-data/role-permission-matrix.mjs';
import { authHarness } from '../support/auth-harness.mjs';
import { endpointProbe, PLATFORM_ROLES } from './endpoint-probe.mjs';
import { formatReport, runHarness } from './harness.mjs';
import { TENANT_A, TENANT_B } from './tenants.mjs';

const db = scratchDatabase('kf_iso');

const api = authHarness({ database: db });
const PROBES = Object.fromEntries(
  Object.entries(ENDPOINT_PROBES).map(([id, request]) => [id, endpointProbe(api, request)]),
);
const GRANTED = new Set(
  derivePairs(ALL_PERMISSIONS).pairs.map(({ role, code }) => `${role} ${code}`),
);

const expected = (role, permission) => {
  const everyone = permission === 'authenticated';
  // The platform plane has no tenant to raise the alarm in.
  if (PLATFORM_ROLES.has(role)) return [everyone ? 404 : 401, undefined];
  return everyone || GRANTED.has(`${role} ${permission}`)
    ? [404, 'SEC-PERM-003']
    : [403, undefined];
};

let globalRefs = {};

const harness = (overrides = {}) =>
  runHarness({
    urls: db.urls,
    tenantTables: TENANT_SCOPED_TABLES,
    globalTables: GLOBAL_TABLES,
    fixtures: TABLE_FIXTURES,
    operations: OPERATIONS,
    endpointProbes: PROBES,
    expected,
    endpointExemptions: ENDPOINT_EXEMPTIONS,
    twoTierFixtures: TWO_TIER_FIXTURES,
    globalRefs,
    tenants: [TENANT_A, TENANT_B],
    ...overrides,
  });

function publish(report) {
  const text = formatReport(report);
  process.stdout.write(`\n${text}\n`);
  if (process.env.KF_ISOLATION_REPORT) fs.appendFileSync(process.env.KF_ISOLATION_REPORT, text);
  return text;
}

before(async () => {
  await db.create();
  db.migrateAndSeed();
  await withClient(db.urls.migrator, async (c) => {
    const plan = await c.query(`SELECT * FROM subscription_plans WHERE code = 'SMALL'`);
    const role = await c.query(`SELECT * FROM roles WHERE code = 'BRANCH_MANAGER'`);
    globalRefs = { subscription_plans: plan.rows[0], roles: role.rows[0] };
  });
  await api.start();
});

after(async () => {
  await api.stop();
  await db.drop();
});

test('AC1 — the clean schema passes with every tenant table and operation covered', async () => {
  const report = await harness();
  const text = publish(report);
  assert.ok(report.ok, `isolation harness failed:\n${text}`);
  assert.ok(
    report.tables.every((t) => t.covered),
    'a table is uncovered',
  );
  assert.ok(
    report.endpoints.every((e) => e.covered),
    'an operation is uncovered',
  );
  assert.equal(
    report.endpoints.length,
    OPERATIONS.length,
    'every OpenAPI operation is accounted for',
  );
});

test(
  'DELIBERATE LEAK — a tenant table without a policy turns the harness red',
  { skip: process.env.KF_ISOLATION_VERIFY_LEAK !== '1' && 'set KF_ISOLATION_VERIFY_LEAK=1 to run' },
  async () => {
    // Registered as tenant-scoped and given a fixture, so the failure is the
    // missing policy itself, not a coverage gap.
    await withClient(db.urls.migrator, (c) =>
      c.query(`CREATE TABLE public.kf_isolation_deliberate_leak (
                 id uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
                 tenant_id uuid NOT NULL,
                 label text NOT NULL)`),
    );
    const report = await harness({
      tenantTables: new Set([...TENANT_SCOPED_TABLES, 'kf_isolation_deliberate_leak']),
      fixtures: [
        ...TABLE_FIXTURES,
        {
          table: 'kf_isolation_deliberate_leak',
          row: (tenantId) => ({ tenant_id: tenantId, label: 'leak' }),
        },
      ],
    });
    const text = publish(report);
    assert.ok(report.ok, `isolation harness failed:\n${text}`);
  },
);
