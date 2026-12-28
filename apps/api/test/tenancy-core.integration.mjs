/**
 * KF-S1-TENANT-001 — M-002 against a real database. NEEDS POSTGRESQL.
 *
 * Row isolation itself is probed per table by the isolation harness. This suite
 * covers what the harness cannot: the invariants the database holds, and the
 * tenant root read through the real Prisma client.
 *
 * Run: pnpm --filter @kf/api test:schema
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { PrismaPg } from '@prisma/adapter-pg';

import { PrismaClient } from '../dist/generated/prisma/client.js';
import {
  withPlatform,
  withTenancy,
  withTenant,
} from '../dist/shared-kernel/tenancy/prisma-tenancy.js';
import { scratchDatabase, withClient } from './isolation/db.mjs';

const db = scratchDatabase('kf_tenancy');
const A = randomUUID();
const B = randomUUID();
let base;
let prisma;
let planId;
const branch = {};

const time = (hhmm) => new Date(`1970-01-01T${hhmm}:00Z`);
const inTenant = (tenantId, fn) => withTenant(base, tenantId, fn);

/** One statement as kf_api, under one tenant. */
const sql = (tenantId, text, values) =>
  withClient(db.urls.api, async (c) => {
    await c.query(`SELECT set_config('app.tenant_id', $1, false)`, [tenantId]);
    return c.query(text, values);
  });

const violates = (constraint) => ({ constraint });

before(async () => {
  await db.create();
  db.migrateAndSeed();
  base = new PrismaClient({ adapter: new PrismaPg({ connectionString: db.urls.api, max: 5 }) });
  prisma = withTenancy(base);
  planId = (await prisma.subscriptionPlan.findFirstOrThrow({ where: { code: 'SMALL' } })).id;

  for (const [id, slug] of [
    [A, 'tenant-a'],
    [B, 'tenant-b'],
  ]) {
    await inTenant(id, async () => {
      await prisma.organization.create({ data: { id, slug, nameAr: 'حضانة', nameEn: slug } });
      branch[id] = await prisma.branch.create({
        data: {
          nameAr: 'فرع',
          nameEn: `${slug} branch`,
          timezone: 'Africa/Cairo',
          closingTime: time('16:00'),
        },
      });
      await prisma.subscription.create({ data: { planId } });
    });
  }
});

after(async () => {
  await base?.$disconnect();
  await db.drop();
});

test('AC1 — under tenant A, branches returns only the rows of A', async () => {
  const { rows } = await sql(A, 'SELECT tenant_id FROM branches');
  assert.deepEqual(rows, [{ tenant_id: A }]);
});

const classroom = (tenantId, branchId, over = {}) => {
  const row = { capacity: 10, age_min_months: 24, age_max_months: 36, ...over };
  return sql(
    tenantId,
    `INSERT INTO classrooms
       (tenant_id, branch_id, name_ar, name_en, capacity, age_min_months, age_max_months)
     VALUES ($1, $2, 'فصل', 'Room', $3, $4, $5)`,
    [tenantId, branchId, row.capacity, row.age_min_months, row.age_max_months],
  );
};

test('AC2 — a classroom needs age_min < age_max and a positive capacity', async () => {
  await classroom(A, branch[A].id);
  for (const age_max_months of [24, 23])
    await assert.rejects(
      classroom(A, branch[A].id, { age_max_months }),
      violates('classrooms_age_range_check'),
    );
  await assert.rejects(
    classroom(A, branch[A].id, { capacity: 0 }),
    violates('classrooms_capacity_check'),
  );
});

test("a classroom cannot point at another tenant's branch, even with its id", async () => {
  await assert.rejects(classroom(A, branch[B].id), violates('classrooms_tenant_id_branch_id_fkey'));
});

test('AC3 — one ACTIVE subscription per organization; ended ones do not count', async () => {
  const add = () =>
    sql(A, 'INSERT INTO subscriptions (tenant_id, plan_id) VALUES ($1, $2)', [A, planId]);
  await assert.rejects(add(), violates('subscriptions_one_active_per_tenant'));
  await assert.rejects(
    sql(A, `UPDATE subscriptions SET status = 'ENDED'`),
    violates('subscriptions_ended_check'),
  );
  await sql(A, `UPDATE subscriptions SET status = 'ENDED', ends_at = now() + interval '1 second'`);
  await add();
});

test('a branch with classrooms and an organization with branches cannot be deleted', async () => {
  await assert.rejects(sql(A, 'DELETE FROM branches'), { code: '23503' });
  await assert.rejects(sql(A, 'DELETE FROM organizations'), { code: '23503' });
});

test('slugs are lower case and unique across tenants', async () => {
  const id = randomUUID();
  const add = (slug) =>
    sql(id, `INSERT INTO organizations (id, slug, name_ar, name_en) VALUES ($1, $2, 'ح', 'N')`, [
      id,
      slug,
    ]);
  for (const slug of ['Tenant-C', 'tenant_c', '-c', 'c-', ''])
    await assert.rejects(add(slug), violates('organizations_slug_check'), slug);
  await assert.rejects(add('tenant-a'), violates('organizations_slug_key'));
});

test('updated_at moves on every update', async () => {
  const { rows } = await sql(
    A,
    `UPDATE organizations SET contact_phone = '+20' RETURNING updated_at > created_at AS moved`,
  );
  assert.deepEqual(rows, [{ moved: true }]);
});

test('the tenant root is read on the unit of work, and only its own row', async () => {
  const slugs = () =>
    prisma.organization.findMany({ select: { slug: true }, orderBy: { slug: 'asc' } });
  assert.deepEqual(await inTenant(A, slugs), [{ slug: 'tenant-a' }]);
  assert.deepEqual(await slugs(), [], 'no context, no rows');
  assert.equal(await inTenant(A, () => prisma.organization.findUnique({ where: { id: B } })), null);
});

test('a platform context lists organizations and nothing inside them', async () => {
  await withPlatform(base, async () => {
    assert.equal(await prisma.organization.count(), 2);
    // `tenantId` is not nullable here, so the client refuses the platform filter.
    await assert.rejects(() => prisma.branch.count(), /Invalid `prisma.branch.count/);
    const { rows } = await withClient(db.urls.api, async (c) => {
      await c.query(`SELECT set_config('app.platform', 'on', false)`);
      return c.query('SELECT 1 FROM branches UNION ALL SELECT 1 FROM subscriptions');
    });
    assert.deepEqual(rows, []);
    const changed = await prisma.organization.updateMany({ data: { nameEn: 'x' } });
    assert.equal(changed.count, 0);
  });
});
