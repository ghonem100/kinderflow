/**
 * KF-S1-AUTH-001 — M-003 against a real database. NEEDS POSTGRESQL.
 *
 * Row isolation is probed per table by the isolation harness. This suite covers
 * the identity rules the database holds and the one lookup that crosses tenants
 * on purpose (ADR-012).
 *
 * Run: pnpm --filter @kf/api test:schema
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { scratchDatabase, withClient } from './isolation/db.mjs';

const db = scratchDatabase('kf_identity');
const A = randomUUID();
const B = randomUUID();
const EMAIL = 'mona@example.test';
const users = {};
const roles = {};

/** One statement as kf_api. `tenantId` null means a platform context. */
const sql = (tenantId, text, values) =>
  withClient(db.urls.api, async (c) => {
    if (tenantId) await c.query(`SELECT set_config('app.tenant_id', $1, false)`, [tenantId]);
    else await c.query(`SELECT set_config('app.platform', 'on', false)`);
    return (await c.query(text, values)).rows;
  });
const one = async (...args) => (await sql(...args))[0];
const violates = (constraint) => ({ constraint });

const addUser = (tenantId, email, status = 'ACTIVE') =>
  one(
    tenantId,
    `INSERT INTO users (tenant_id, email, full_name, status, password_hash)
     VALUES ($1, $2, 'Mona', $3, 'hash') RETURNING id`,
    [tenantId, email, status],
  );
const grant = (tenantId, userId, role, scope = {}) =>
  sql(
    tenantId,
    `INSERT INTO user_roles (tenant_id, user_id, role_id, branch_id, classroom_id)
     VALUES ($1, $2, $3, $4, $5)`,
    [tenantId, userId, roles[role], scope.branch ?? null, scope.classroom ?? null],
  );
const candidates = (email, slug = null) =>
  sql(randomUUID(), 'SELECT * FROM auth_login_candidates($1, $2)', [email, slug]);

before(async () => {
  await db.create();
  db.migrateAndSeed();
  for (const row of await sql(A, 'SELECT id, code FROM roles')) roles[row.code] = row.id;
  for (const [id, slug] of [
    [A, 'tenant-a'],
    [B, 'tenant-b'],
  ])
    await sql(
      id,
      `INSERT INTO organizations (id, slug, name_ar, name_en) VALUES ($1, $2, 'ح', 'N')`,
      [id, slug],
    );
  users.a = (await addUser(A, EMAIL)).id;
  users.b = (await addUser(B, EMAIL)).id;
  users.platform = (await addUser(null, 'staff@example.test')).id;
});

after(() => db.drop());

test('AC1 — two tenants hold the same address; one tenant or the platform cannot twice', async () => {
  assert.notEqual(users.a, users.b);
  await assert.rejects(addUser(A, EMAIL), violates('users_tenant_id_email_key'));
  await assert.rejects(addUser(null, 'staff@example.test'), violates('users_platform_email_key'));
  await assert.rejects(addUser(A, 'Mona@Example.test'), violates('users_email_check'));
});

test('AC2 — a cross-tenant probe on users returns zero rows', async () => {
  assert.deepEqual(await sql(A, 'SELECT 1 FROM users WHERE id = $1', [users.b]), []);
  assert.deepEqual(await sql(A, 'SELECT 1 FROM users WHERE tenant_id IS NULL'), []);
  assert.deepEqual(await sql(null, 'SELECT id FROM users'), [{ id: users.platform }]);
});

test('an account cannot be active without a password', async () => {
  await assert.rejects(
    sql(A, 'UPDATE users SET password_hash = NULL'),
    violates('users_password_check'),
  );
});

test("a session cannot belong to another tenant's user", async () => {
  await assert.rejects(
    sql(
      A,
      `INSERT INTO refresh_token_families (tenant_id, user_id, current_token_hash, expires_at)
       VALUES ($1, $2, repeat('0', 64), now())`,
      [A, users.b],
    ),
    violates('refresh_token_families_tenant_user_fkey'),
  );
});

test('platform roles stay on the platform and tenant roles in a tenant', async () => {
  for (const role of ['SUPER_ADMIN', 'SYSTEM'])
    await assert.rejects(grant(A, users.a, role), violates('user_roles_plane_check'), role);
  await assert.rejects(grant(null, users.platform, 'OWNER'), violates('user_roles_plane_check'));
  await grant(null, users.platform, 'SUPER_ADMIN');
  await grant(A, users.a, 'OWNER');
  await assert.rejects(grant(A, users.a, 'OWNER'), violates('user_roles_grant_key'));
});

test("a grant names one scope, and not another tenant's", async () => {
  const branch = await one(
    B,
    `INSERT INTO branches (tenant_id, name_ar, name_en, timezone, closing_time)
     VALUES ($1, 'ف', 'Branch', 'Africa/Cairo', '16:00') RETURNING id`,
    [B],
  );
  await assert.rejects(
    grant(A, users.a, 'BRANCH_MANAGER', { branch: branch.id }),
    violates('user_roles_tenant_id_branch_id_fkey'),
  );
  await assert.rejects(
    grant(B, users.b, 'TEACHER', { branch: branch.id, classroom: randomUUID() }),
    violates('user_roles_scope_check'),
  );
});

test('login lookup finds the account in every tenant, and one with a slug', async () => {
  const both = await candidates('MONA@example.test');
  assert.deepEqual(
    new Set(both.map((r) => `${r.tenant_id}/${r.user_id}`)),
    new Set([`${A}/${users.a}`, `${B}/${users.b}`]),
  );
  assert.deepEqual(await candidates(EMAIL, 'Tenant-B'), [{ user_id: users.b, tenant_id: B }]);
  assert.deepEqual(await candidates('staff@example.test'), [
    { user_id: users.platform, tenant_id: null },
  ]);
  assert.deepEqual(await candidates('staff@example.test', 'tenant-a'), []);
  assert.deepEqual(await candidates('nobody@example.test'), []);
});

test('login lookup skips accounts that can never sign in', async () => {
  for (const status of ['INVITED', 'DEACTIVATED']) {
    const email = `${status.toLowerCase()}@example.test`;
    await addUser(A, email, status);
    assert.deepEqual(await candidates(email), [], status);
  }
});

test('kf_resolver reads the named columns and nothing else, and nobody can become it', async () => {
  const { rows } = await withClient(db.urls.super(), (c) =>
    c.query(
      `SELECT table_name || '.' || column_name || ':' || privilege_type AS p
         FROM information_schema.column_privileges
        WHERE grantee = 'kf_resolver' ORDER BY 1`,
    ),
  );
  assert.deepEqual(
    rows.map((r) => r.p),
    [
      'activity_entries.id:SELECT',
      'activity_entries.tenant_id:SELECT',
      'ai_usage_daily.cost_usd_micros:SELECT',
      'ai_usage_daily.date:SELECT',
      'ai_usage_daily.draft_count:SELECT',
      'ai_usage_daily.input_tokens:SELECT',
      'ai_usage_daily.output_tokens:SELECT',
      'ai_usage_daily.tenant_id:SELECT',
      'announcements.id:SELECT',
      'announcements.tenant_id:SELECT',
      'attendance_amendments.id:SELECT',
      'attendance_amendments.tenant_id:SELECT',
      'attendance_days.id:SELECT',
      'attendance_days.status:SELECT',
      'attendance_days.tenant_id:SELECT',
      'attendance_events.id:SELECT',
      'attendance_events.tenant_id:SELECT',
      'authorized_pickups.id:SELECT',
      'authorized_pickups.tenant_id:SELECT',
      'branches.id:SELECT',
      'branches.tenant_id:SELECT',
      'child_documents.id:SELECT',
      'child_documents.tenant_id:SELECT',
      'children.id:SELECT',
      'children.tenant_id:SELECT',
      'classrooms.id:SELECT',
      'classrooms.tenant_id:SELECT',
      'conversations.id:SELECT',
      'conversations.tenant_id:SELECT',
      'credit_notes.id:SELECT',
      'credit_notes.tenant_id:SELECT',
      'daily_reports.date:SELECT',
      'daily_reports.id:SELECT',
      'daily_reports.status:SELECT',
      'daily_reports.tenant_id:SELECT',
      'discount_rules.id:SELECT',
      'discount_rules.tenant_id:SELECT',
      'fee_plans.id:SELECT',
      'fee_plans.tenant_id:SELECT',
      'guardians.id:SELECT',
      'guardians.tenant_id:SELECT',
      'incidents.id:SELECT',
      'incidents.tenant_id:SELECT',
      'invoice_runs.id:SELECT',
      'invoice_runs.status:SELECT',
      'invoice_runs.tenant_id:SELECT',
      'invoice_runs.updated_at:SELECT',
      'invoices.balance_minor:SELECT',
      'invoices.due_date:SELECT',
      'invoices.id:SELECT',
      'invoices.status:SELECT',
      'invoices.tenant_id:SELECT',
      'media_assets.attached_at:SELECT',
      'media_assets.deleted_at:SELECT',
      'media_assets.id:SELECT',
      'media_assets.status:SELECT',
      'media_assets.tenant_id:SELECT',
      'medical_records.id:SELECT',
      'medical_records.tenant_id:SELECT',
      'medication_authorizations.id:SELECT',
      'medication_authorizations.tenant_id:SELECT',
      'messages.announced_at:SELECT',
      'messages.deliver_at:SELECT',
      'messages.id:SELECT',
      'messages.recalled_at:SELECT',
      'messages.tenant_id:SELECT',
      'notifications.acknowledged_at:SELECT',
      'notifications.category:SELECT',
      'notifications.channel:SELECT',
      'notifications.created_at:SELECT',
      'notifications.id:SELECT',
      'notifications.send_at:SELECT',
      'notifications.status:SELECT',
      'notifications.tenant_id:SELECT',
      'organizations.deleted_at:SELECT',
      'organizations.id:SELECT',
      'organizations.slug:SELECT',
      'organizations.status:SELECT',
      'outbox_events.processed_at:SELECT',
      'outbox_events.tenant_id:SELECT',
      'payments.id:SELECT',
      'payments.tenant_id:SELECT',
      'push_subscriptions.id:SELECT',
      'push_subscriptions.tenant_id:SELECT',
      'refresh_token_families.id:SELECT',
      'refresh_token_families.tenant_id:SELECT',
      'user_roles.id:SELECT',
      'user_roles.tenant_id:SELECT',
      'users.deleted_at:SELECT',
      'users.email:SELECT',
      'users.id:SELECT',
      'users.status:SELECT',
      'users.tenant_id:SELECT',
    ],
  );
  await assert.rejects(sql(A, 'SET ROLE kf_resolver'), { code: '42501' });
  const [can] = await withClient(db.urls.super(), (c) =>
    c.query(
      `SELECT has_function_privilege('kf_worker', 'auth_login_candidates(text, text)', 'EXECUTE') AS worker,
              rolcanlogin AS login, rolbypassrls AS bypass
         FROM pg_roles WHERE rolname = 'kf_resolver'`,
    ),
  ).then((r) => r.rows);
  assert.deepEqual(can, { worker: false, login: false, bypass: false });
});
