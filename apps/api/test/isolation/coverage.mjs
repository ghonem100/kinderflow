/**
 * KF-S0-RLS-003 — isolation coverage registry.
 *
 * THIS IS THE FILE YOU EDIT WHEN YOU ADD A TENANT TABLE OR AN ENDPOINT.
 * The harness fails the job for anything tenant-scoped that is not listed here,
 * so "forgot to add coverage" is a red build, not a silent gap.
 *
 * ---------------------------------------------------------------------------
 * TABLE_FIXTURES — one entry per table in TENANT_SCOPED_TABLES.
 *
 * Ordered: parents before children. `row(tenantId, refs)` returns the columns
 * of ONE valid row for that tenant; `refs[table]` is the row already seeded for
 * the same tenant in an earlier entry, so a foreign key can point at it.
 * Rows are written as kf_migrator with `app.tenant_id` set (ADR-010 §7 path i),
 * never as a superuser. `row` is called more than once per tenant, so any
 * column under a UNIQUE constraint must vary between calls — use `uniq()`.
 *
 *   { table: 'children', row: (tenantId, refs) => ({
 *       tenant_id: tenantId, branch_id: refs.branches.id, full_name: uniq('child') }) },
 *
 * `platformRow: true` — the table also holds NULL-tenant rows; `row(null, {})`
 * must return a valid one. `appendOnly: (row) => ({ text, values })` — the runtime
 * roles hold SELECT only; the function returns the call that inserts `row`
 * through the table's insert function.
 *
 * ---------------------------------------------------------------------------
 * ENDPOINT_PROBES / ENDPOINT_EXEMPTIONS — keyed by OpenAPI operationId.
 *
 * Every operation whose `x-permission-code` is a real permission (not the
 * `public` / `authenticated` sentinels) can reach tenant data and must appear
 * in exactly one of the two maps. A probe is
 *   async ({ caller, victim, role }) => ({ status, tripwire })
 * and must attempt to reach a `victim`-tenant resource with `caller`-tenant
 * credentials; the harness expects status 404 (API Contract §4) and tripwire
 * 'SEC-PERM-003' (RBAC §7), once per tenant role. No probe exists yet because
 * no endpoint serves a request until KF-S0-API-001 / Sprint 1.
 * ---------------------------------------------------------------------------
 */
import crypto from 'node:crypto';

/** A value that is unique per call, for UNIQUE columns in fixtures. */
export const uniq = (prefix) => `${prefix}-${crypto.randomBytes(5).toString('hex')}`;

/** @type {ReadonlyArray<{ table: string, row: (tenantId: string, refs: Record<string, Record<string, unknown>>) => Record<string, unknown> }>} */
export const TABLE_FIXTURES = Object.freeze([
  {
    table: 'audit_log',
    platformRow: true,
    row: (tenantId) => ({
      id: crypto.randomUUID(),
      tenant_id: tenantId,
      chain_seq: 1,
      branch_id: null,
      actor_id: null,
      action: 'SEC-AUTH-002',
      entity_type: null,
      entity_id: null,
      diff: '{}',
      trace_id: 'isolation',
      ip: null,
      occurred_at: new Date(),
      prev_hash: '0'.repeat(64),
      row_hash: '0'.repeat(64),
    }),
    appendOnly: (row) => ({
      text: `SELECT audit_log_append(${Object.keys(row)
        .map((_, i) => `$${i + 1}`)
        .join(', ')})`,
      values: Object.values(row),
    }),
  },
]);

/**
 * TWO_TIER_FIXTURES — GLOBAL tables that still carry a nullable `tenant_id`
 * (Domain Part 6.2 "two-tier resolution": NULL = platform default, non-NULL =
 * one tenant's override). They are global in the manifest, but a tenant's
 * override is that tenant's data, so the harness probes them too: no other
 * tenant's override may be visible, and kf_api may not write one for another
 * tenant. Every global table with a `tenant_id` column needs an entry here.
 */
export const TWO_TIER_FIXTURES = Object.freeze([
  {
    table: 'feature_flags',
    row: (tenantId) => ({
      key: uniq('kf-isolation-flag'),
      tenant_id: tenantId,
      is_enabled: true,
      updated_at: new Date(),
    }),
  },
]);

/** @type {Readonly<Record<string, (ctx: { caller: object, victim: object, role: string }) => Promise<{ status: number, tripwire?: string }>>>} */
export const ENDPOINT_PROBES = Object.freeze({});

/** Operations with a permission code that cannot name another tenant's resource. */
export const ENDPOINT_EXEMPTIONS = Object.freeze({
  authMfaEnroll:
    'acts on the session user only; the request carries no resource identifier, so there is no cross-tenant target to name',
  authMfaVerify:
    'acts on the session user only; the request carries no resource identifier, so there is no cross-tenant target to name',
});
