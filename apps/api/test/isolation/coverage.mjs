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
 * `refs.subscription_plans` and `refs.roles` are seeded reference rows.
 * Rows are written as kf_migrator with `app.tenant_id` set (ADR-010 §7 path i),
 * never as a superuser. `row` is called more than once per tenant, so any
 * column under a UNIQUE constraint must vary between calls — use `uniq()`.
 *
 * `andThen(row, refs)` — a statement that runs after the row was seeded, for a later entry
 * that needs it in another state.
 *
 *   { table: 'children', row: (tenantId, refs) => ({
 *       tenant_id: tenantId, branch_id: refs.branches.id, full_name: uniq('child') }) },
 *
 * `platformRow: true` — the table also holds NULL-tenant rows; `row(null, {})`
 * must return a valid one. `appendOnly: (row) => ({ text, values })` — the runtime
 * roles hold SELECT only; the function returns the call that inserts `row`
 * through the table's insert function.
 *
 * `tenantColumn: 'id'` — only `organizations`, whose row IS the tenant.
 * `platformRegistry: true` — a platform context may list it, SELECT only.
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

/** Noon in Cairo on some day of its own: an authorization takes one dose a day. */
const dayAndTime = () => {
  const day = new Date(Date.UTC(2027, 0, 1 + crypto.randomInt(3000))).toISOString().slice(0, 10);
  // 13:00 or, in summer, 14:00 at the branch.
  return { given_on: day, given_at: `${day}T11:00:00Z` };
};
const aDay = () => dayAndTime().given_on;
const aMoment = () => new Date(Date.UTC(2020, 0, 1) + crypto.randomInt(10 ** 11)).toISOString();
const FIGURES = [
  ...['enrolled', 'capacity', 'present', 'reports_published', 'reports_opened', 'incidents'],
  ...['issued', 'credited', 'collected', 'cycle_billed', 'cycle_paid'].map((it) => `${it}_minor`),
  ...['previous_billed_minor', 'previous_paid_minor'],
  ...['not_due', 'days_1_30', 'days_31_60', 'days_61_90', 'days_over_90'].flatMap((it) => [
    `${it}_minor`,
    `${it}_count`,
  ]),
];

/** @type {ReadonlyArray<{ table: string, row: (tenantId: string, refs: Record<string, Record<string, unknown>>) => Record<string, unknown> }>} */
export const TABLE_FIXTURES = Object.freeze([
  {
    table: 'organizations',
    tenantColumn: 'id',
    platformRegistry: true,
    row: (tenantId) => ({
      id: tenantId,
      slug: uniq('org'),
      name_ar: 'حضانة',
      name_en: 'Nursery',
    }),
  },
  {
    table: 'branches',
    row: (tenantId) => ({
      tenant_id: tenantId,
      name_ar: 'فرع',
      name_en: 'Branch',
      timezone: 'Africa/Cairo',
      closing_time: '16:00',
    }),
  },
  {
    table: 'classrooms',
    row: (tenantId, refs) => ({
      tenant_id: tenantId,
      branch_id: refs.branches.id,
      name_ar: 'فصل',
      name_en: 'Classroom',
      capacity: 12,
      age_min_months: 24,
      age_max_months: 36,
    }),
  },
  {
    table: 'subscriptions',
    row: (tenantId, refs) => ({
      tenant_id: tenantId,
      plan_id: refs.subscription_plans.id,
      status: 'ENDED',
      starts_at: '2026-01-01T00:00:00Z',
      ends_at: '2026-02-01T00:00:00Z',
    }),
  },
  {
    table: 'tenant_settings',
    row: (tenantId) => ({
      tenant_id: tenantId,
      locale: 'ar-EG',
      timezone: 'Africa/Cairo',
      quiet_hours_start: '20:00',
      quiet_hours_end: '08:00',
      billing_cycle_day: 1,
      retention_years: 5,
    }),
  },
  {
    table: 'users',
    platformRow: true,
    row: (tenantId) => ({
      tenant_id: tenantId,
      email: `${uniq('user')}@example.test`,
      full_name: 'Mona',
    }),
  },
  {
    table: 'refresh_token_families',
    row: (tenantId, refs) => ({
      tenant_id: tenantId,
      user_id: refs.users.id,
      current_token_hash: '0'.repeat(64),
      expires_at: new Date(Date.now() + 86_400_000),
    }),
  },
  {
    table: 'break_glass_grants',
    platformRegistry: true,
    row: (tenantId, refs) => ({
      tenant_id: tenantId,
      requested_by: refs.users.id,
      reason: 'an invoice is wrong',
      expires_at: new Date(Date.now() + 3_600_000),
    }),
  },
  {
    table: 'tenant_archives',
    platformRegistry: true,
    row: (tenantId, refs) => ({
      tenant_id: tenantId,
      requested_by: refs.users.id,
      reason: 'the nursery asks for its data',
      request_key: uniq('archive').padEnd(64, '0').slice(0, 64),
    }),
  },
  {
    table: 'mfa_enrollments',
    row: (tenantId, refs) => ({
      tenant_id: tenantId,
      user_id: refs.users.id,
      type: 'TOTP',
      secret_ciphertext: 'ciphertext',
    }),
  },
  {
    table: 'user_roles',
    row: (tenantId, refs) => ({
      tenant_id: tenantId,
      user_id: refs.users.id,
      role_id: refs.roles.id,
      branch_id: refs.branches.id,
    }),
  },
  {
    table: 'children',
    row: (tenantId, refs) => ({
      tenant_id: tenantId,
      branch_id: refs.branches.id,
      name_ar: 'ليلى',
      name_en: 'Laila',
      date_of_birth: '2024-03-01',
    }),
  },
  {
    table: 'guardians',
    row: (tenantId) => ({
      tenant_id: tenantId,
      full_name: uniq('guardian'),
      phone: '+201000000001',
    }),
  },
  {
    table: 'child_guardians',
    row: (tenantId, refs) => ({
      tenant_id: tenantId,
      child_id: refs.children.id,
      guardian_id: refs.guardians.id,
      relationship: 'MOTHER',
    }),
  },
  {
    table: 'authorized_pickups',
    row: (tenantId, refs) => ({
      tenant_id: tenantId,
      child_id: refs.children.id,
      full_name: 'Omar',
      relationship: 'Uncle',
      phone: '+201000000002',
    }),
  },
  {
    table: 'medical_records',
    row: (tenantId, refs) => ({
      tenant_id: tenantId,
      child_id: refs.children.id,
      category: 'ALLERGY',
      summary: 'Peanuts',
      is_alert: true,
    }),
  },
  {
    table: 'medication_authorizations',
    row: (tenantId, refs) => ({
      tenant_id: tenantId,
      child_id: refs.children.id,
      medication_name: 'Paracetamol',
      dosage: '5 ml',
      route: 'oral',
      status: 'APPROVED',
      approved_at: '2026-01-01T00:00:00Z',
      starts_at: '2026-01-01T00:00:00Z',
      ends_at: '2036-01-01T00:00:00Z',
      signed_by: refs.guardians.id,
      signature_ref: 'paper',
      signed_name: 'Mona',
      window_start: '12:00',
      window_end: '14:00',
    }),
  },
  {
    table: 'medication_administrations',
    row: (tenantId, refs) => ({
      tenant_id: tenantId,
      authorization_id: refs.medication_authorizations.id,
      ...dayAndTime(),
      dose: '5 ml',
      given_by: refs.users.id,
      client_event_id: crypto.randomUUID(),
    }),
  },
  {
    table: 'consents',
    row: (tenantId, refs) => ({
      tenant_id: tenantId,
      child_id: refs.children.id,
      consent_type: 'PHOTO_GROUP',
      granted: true,
      granted_by: refs.guardians.id,
      notice_version: 'test',
    }),
  },
  {
    table: 'media_assets',
    row: (tenantId, refs) => {
      const id = crypto.randomUUID();
      return {
        id,
        tenant_id: tenantId,
        owner_type: 'child_document',
        owner_id: refs.children.id,
        storage_key: `tenants/${tenantId}/media/${id}`,
        filename: 'file.pdf',
        mime: 'application/pdf',
        size_bytes: 1,
        request_key: id,
      };
    },
  },
  {
    table: 'media_asset_children',
    row: (tenantId, refs) => ({
      tenant_id: tenantId,
      media_asset_id: refs.media_assets.id,
      child_id: refs.children.id,
    }),
  },
  {
    table: 'child_documents',
    row: (tenantId, refs) => ({
      tenant_id: tenantId,
      child_id: refs.children.id,
      doc_type: 'OTHER',
      title: 'Document',
      media_asset_id: refs.media_assets.id,
    }),
  },
  {
    table: 'attendance_days',
    row: (tenantId, refs) => ({
      tenant_id: tenantId,
      child_id: refs.children.id,
      branch_id: refs.branches.id,
      date: '2026-09-01',
    }),
  },
  {
    table: 'attendance_events',
    row: (tenantId, refs) => ({
      tenant_id: tenantId,
      attendance_day_id: refs.attendance_days.id,
      child_id: refs.children.id,
      branch_id: refs.branches.id,
      direction: 'CHECK_IN',
      occurred_at: '2026-09-01T06:00:00Z',
      device_recorded_at: '2026-09-01T06:00:00Z',
      client_event_id: crypto.randomUUID(),
      sync_status: 'PENDING_REVIEW',
      review_code: 'SYNC_CLOCK_SKEW',
      recorded_by: refs.users.id,
    }),
  },
  {
    table: 'attendance_amendments',
    row: (tenantId, refs) => ({
      tenant_id: tenantId,
      attendance_day_id: refs.attendance_days.id,
      kind: 'ADD',
      direction: 'CHECK_IN',
      occurred_at: '2026-09-01T06:00:00Z',
      reason: 'Forgotten',
      requested_by: refs.users.id,
    }),
  },
  {
    table: 'notifications',
    row: (tenantId, refs) => ({
      tenant_id: tenantId,
      user_id: refs.users.id,
      event_id: crypto.randomUUID(),
      type: 'ChildCheckedIn',
      category: 'ATTENDANCE',
      channel: 'IN_APP',
      data: '{}',
    }),
  },
  {
    table: 'notification_preferences',
    row: (tenantId, refs) => ({
      tenant_id: tenantId,
      user_id: refs.users.id,
      category: 'ATTENDANCE',
      channel: 'EMAIL',
      enabled: false,
    }),
  },
  {
    table: 'push_subscriptions',
    row: (tenantId, refs) => ({
      tenant_id: tenantId,
      user_id: refs.users.id,
      endpoint: `https://fcm.googleapis.com/fcm/send/${crypto.randomUUID()}`,
      p256dh: 'x'.repeat(87),
      auth: 'x'.repeat(22),
    }),
  },
  {
    table: 'activity_entries',
    row: (tenantId, refs) => ({
      tenant_id: tenantId,
      child_id: refs.children.id,
      branch_id: refs.branches.id,
      classroom_id: refs.classrooms.id,
      date: '2026-09-01',
      type: 'MOOD',
      payload: '{"mood":"HAPPY"}',
      payload_version: 1,
      occurred_at: '2026-09-01T09:00:00Z',
      device_recorded_at: '2026-09-01T09:00:00Z',
      client_event_id: crypto.randomUUID(),
      recorded_by: refs.users.id,
    }),
  },
  {
    table: 'daily_reports',
    row: (tenantId, refs) => ({
      tenant_id: tenantId,
      child_id: refs.children.id,
      branch_id: refs.branches.id,
      classroom_id: refs.classrooms.id,
      date: aDay(),
    }),
  },
  {
    table: 'report_drafts',
    row: (tenantId, refs) => ({
      tenant_id: tenantId,
      daily_report_id: refs.daily_reports.id,
      source: 'TEMPLATE',
      content_en: 'A good day.',
      input_hash: '0'.repeat(64),
    }),
  },
  {
    table: 'report_opens',
    row: (tenantId, refs) => ({
      tenant_id: tenantId,
      report_id: refs.daily_reports.id,
      branch_id: refs.branches.id,
      date: aDay(),
      same_day: true,
      opened_at: aMoment(),
    }),
  },
  {
    table: 'child_placements',
    row: (tenantId, refs) => ({
      tenant_id: tenantId,
      child_id: refs.children.id,
      branch_id: refs.branches.id,
      since: aMoment(),
    }),
  },
  {
    table: 'classroom_places',
    row: (tenantId, refs) => ({
      tenant_id: tenantId,
      classroom_id: refs.classrooms.id,
      branch_id: refs.branches.id,
      places: 12,
      since: aMoment(),
    }),
  },
  {
    table: 'kpi_daily_snapshots',
    row: (tenantId, refs) => ({
      tenant_id: tenantId,
      branch_id: refs.branches.id,
      date: aDay(),
      computed_at: aMoment(),
      ...Object.fromEntries(FIGURES.map((figure) => [figure, 0])),
    }),
  },
  {
    table: 'incidents',
    row: (tenantId, refs) => ({
      tenant_id: tenantId,
      child_id: refs.children.id,
      branch_id: refs.branches.id,
      filing_id: crypto.randomUUID(),
      type: 'FALL',
      severity: 'MINOR',
      occurred_at: new Date(),
      description: 'x',
      filed_by: refs.users.id,
    }),
  },
  {
    table: 'incident_contacts',
    row: (tenantId, refs) => ({
      tenant_id: tenantId,
      incident_id: refs.incidents.id,
      guardian_id: refs.guardians.id,
      outcome: 'REACHED',
      contacted_at: new Date(),
      recorded_by: refs.users.id,
    }),
  },
  {
    table: 'incident_acknowledgments',
    row: (tenantId, refs) => ({
      tenant_id: tenantId,
      incident_id: refs.incidents.id,
      guardian_id: refs.guardians.id,
    }),
  },
  {
    table: 'conversations',
    row: (tenantId, refs) => ({
      tenant_id: tenantId,
      kind: 'OFFICE',
      child_id: refs.children.id,
      branch_id: refs.branches.id,
      parent_user_id: refs.users.id,
    }),
  },
  {
    table: 'messages',
    row: (tenantId, refs) => ({
      tenant_id: tenantId,
      conversation_id: refs.conversations.id,
      sender_id: refs.users.id,
      from_parent: true,
      client_message_id: crypto.randomUUID(),
      body: 'x',
      deliver_at: new Date(),
    }),
  },
  {
    table: 'conversation_escalations',
    row: (tenantId, refs) => ({
      tenant_id: tenantId,
      conversation_id: refs.conversations.id,
      incident_id: refs.incidents.id,
      user_id: refs.users.id,
      reason: 'x',
      expires_at: new Date(),
    }),
  },
  {
    table: 'announcements',
    row: (tenantId, refs) => ({
      tenant_id: tenantId,
      title_en: 'x',
      body_en: 'x',
      author_id: refs.users.id,
    }),
  },
  {
    table: 'fee_plans',
    row: (tenantId) => ({ tenant_id: tenantId, name_ar: 'خطة', name_en: 'Plan', currency: 'EGP' }),
  },
  {
    table: 'fee_components',
    row: (tenantId, refs) => ({
      tenant_id: tenantId,
      fee_plan_id: refs.fee_plans.id,
      position: 1,
      name_ar: 'رسوم',
      name_en: 'Tuition',
      type: 'TUITION',
      amount_minor: 100,
      period: 'MONTHLY',
    }),
  },
  {
    table: 'discount_rules',
    row: (tenantId) => ({
      tenant_id: tenantId,
      name_ar: 'خصم',
      name_en: 'Discount',
      type: 'FIXED',
      position: 1,
      amount_minor: 100,
    }),
  },
  {
    table: 'fee_assignments',
    row: (tenantId, refs) => {
      const day = aDay();
      return {
        tenant_id: tenantId,
        child_id: refs.children.id,
        fee_plan_id: refs.fee_plans.id,
        starts_on: day,
        ends_on: day,
      };
    },
  },
  {
    table: 'invoice_runs',
    row: (tenantId, refs) => ({
      tenant_id: tenantId,
      cycle: '2026-07',
      request_key: crypto.randomUUID(),
      requested_by: refs.users.id,
    }),
  },
  {
    table: 'invoices',
    row: (tenantId, refs) => ({
      tenant_id: tenantId,
      child_id: refs.children.id,
      branch_id: refs.branches.id,
      cycle: `20${crypto.randomInt(10, 100)}-07`,
      period_from: '2026-07-01',
      period_to: '2026-07-31',
      currency: 'EGP',
      subtotal_minor: 100,
      total_minor: 100,
    }),
  },
  {
    table: 'invoice_lines',
    row: (tenantId, refs) => ({
      tenant_id: tenantId,
      invoice_id: refs.invoices.id,
      position: 1,
      type: 'TUITION',
      description_ar: 'رسوم',
      description_en: 'Tuition',
      amount_minor: 100,
      snapshot: '{}',
    }),
    // What follows needs an issued invoice, and an issued one takes no lines.
    andThen: (_row, refs) => ({
      text: `UPDATE invoices SET status = 'ISSUED', number = 'INV-1', sequence = 1,
               issued_at = now(), issued_by = $2, due_date = current_date + 7 WHERE id = $1`,
      values: [refs.invoices.id, refs.users.id],
    }),
  },
  {
    table: 'payments',
    row: (tenantId, refs) => ({
      tenant_id: tenantId,
      number: uniq('REC'),
      // Receipts have no gaps.
      sequence: (refs.payments?.sequence ?? 0) + 1,
      guardian_id: refs.guardians.id,
      currency: 'EGP',
      amount_minor: 100,
      method: 'CASH',
      received_at: new Date(),
      recorded_by: refs.users.id,
      request_key: crypto.randomUUID(),
    }),
  },
  {
    table: 'payment_allocations',
    row: (tenantId, refs) => ({
      tenant_id: tenantId,
      payment_id: refs.payments.id,
      invoice_id: refs.invoices.id,
      amount_minor: 40,
      initial: true,
    }),
  },
  {
    table: 'credit_notes',
    row: (tenantId, refs) => ({
      tenant_id: tenantId,
      invoice_id: refs.invoices.id,
      currency: 'EGP',
      amount_minor: 10,
      reason: 'x',
      created_by: refs.users.id,
      request_key: crypto.randomUUID(),
    }),
  },
  {
    table: 'ai_usage_daily',
    row: (tenantId) => ({ tenant_id: tenantId, date: aDay(), input_tokens: 1 }),
  },
  {
    table: 'outbox_events',
    row: (tenantId) => ({
      tenant_id: tenantId,
      type: 'TenantProvisioned',
      version: 1,
      data: '{}',
    }),
  },
  {
    table: 'data_exports',
    row: (tenantId, refs) => ({
      tenant_id: tenantId,
      kind: 'attendance',
      format: 'csv',
      from_day: '2026-09-01',
      to_day: '2026-09-30',
      with_money: false,
      requested_by: refs.users.id,
      media_id: crypto.randomUUID(),
    }),
  },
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

const SOME_ID = '01890a5d-ac96-774b-bcce-b302099a8057';
/** A body that names the record itself. */
export const named = (body, id) => body && JSON.parse(JSON.stringify(body).replace('{id}', id));
const byId = (table, method, path, body) => ({ table, method, path, body });

/**
 * Operations that name one record: the request, with the victim's id from `table` put
 * in place of `{id}`, in the path or the body. `endpoint-probe.mjs` sends it as every role.
 */
export const ENDPOINT_PROBES = Object.freeze({
  branchGet: byId('branches', 'GET', '/branches/{id}'),
  branchUpdate: byId('branches', 'PATCH', '/branches/{id}', { address: 'x' }),
  branchArchive: byId('branches', 'POST', '/branches/{id}/archive'),
  classroomGet: byId('classrooms', 'GET', '/classrooms/{id}'),
  classroomUpdate: byId('classrooms', 'PATCH', '/classrooms/{id}', { capacity: 1 }),
  classroomArchive: byId('classrooms', 'POST', '/classrooms/{id}/archive'),
  classroomRosterGet: byId('classrooms', 'GET', '/classrooms/{id}/roster'),
  userGet: byId('users', 'GET', '/users/{id}'),
  userUpdate: byId('users', 'PATCH', '/users/{id}', { display_name: 'x' }),
  userDeactivate: byId('users', 'POST', '/users/{id}/deactivate'),
  userReactivate: byId('users', 'POST', '/users/{id}/reactivate'),
  userSessionList: byId('users', 'GET', '/users/{id}/sessions'),
  userSessionRevoke: byId('users', 'DELETE', `/users/{id}/sessions/${SOME_ID}`),
  userRoleGrant: byId('users', 'POST', '/users/{id}/roles', { role: 'OWNER' }),
  userRoleRevoke: byId('users', 'DELETE', `/users/{id}/roles/${SOME_ID}`),
  childGet: byId('children', 'GET', '/children/{id}'),
  childUpdate: byId('children', 'PATCH', '/children/{id}', { name: { ar: 'س', en: 'x' } }),
  childWithdraw: byId('children', 'POST', '/children/{id}/withdraw', { reason: 'x' }),
  childGuardianList: byId('children', 'GET', '/children/{id}/guardians'),
  childGuardianAdd: byId('children', 'POST', '/children/{id}/guardians', {
    guardian_id: SOME_ID,
    relationship: 'MOTHER',
    is_primary: true,
  }),
  childGuardianUpdate: byId('children', 'PATCH', `/children/{id}/guardians/${SOME_ID}`, {
    is_primary: true,
  }),
  childGuardianRemove: byId('children', 'DELETE', `/children/{id}/guardians/${SOME_ID}`),
  guardianGet: byId('guardians', 'GET', '/guardians/{id}'),
  guardianUpdate: byId('guardians', 'PATCH', '/guardians/{id}', { full_name: 'x' }),
  guardianInvite: byId('guardians', 'POST', '/guardians/{id}/invite'),
  childPickupList: byId('children', 'GET', '/children/{id}/authorized-pickups'),
  childPickupCreate: byId('children', 'POST', '/children/{id}/authorized-pickups', {
    full_name: 'x',
    relationship: 'x',
    phone: '+201001234567',
  }),
  childPickupUpdate: byId('children', 'PATCH', `/children/{id}/authorized-pickups/${SOME_ID}`, {
    full_name: 'x',
  }),
  childPickupRemove: byId('children', 'DELETE', `/children/{id}/authorized-pickups/${SOME_ID}`),
  childPickupApprove: byId(
    'children',
    'POST',
    `/children/{id}/authorized-pickups/${SOME_ID}/approve`,
  ),
  attendanceEventCreate: byId('children', 'POST', '/attendance-events', {
    child_id: '{id}',
    client_event_id: SOME_ID,
    direction: 'CHECK_IN',
    device_recorded_at: '2026-09-01T06:00:00Z',
  }),
  attendanceDayGet: byId('attendance_days', 'GET', '/attendance-days/{id}'),
  childAttendanceDayList: byId('children', 'GET', '/children/{id}/attendance-days'),
  attendanceAmendmentCreate: byId('attendance_days', 'POST', '/attendance-days/{id}/amendments', {
    kind: 'ADD',
    direction: 'CHECK_IN',
    occurred_at: '2026-09-01T06:00:00Z',
    reason: 'x',
  }),
  attendanceAmendmentApprove: byId(
    'attendance_amendments',
    'POST',
    '/attendance-amendments/{id}/approve',
  ),
  attendanceAmendmentReject: byId(
    'attendance_amendments',
    'POST',
    '/attendance-amendments/{id}/reject',
    { reason: 'x' },
  ),
  branchPresenceGet: byId('branches', 'GET', '/branches/{id}/presence'),
  attendanceEventReview: byId('attendance_events', 'POST', '/attendance-events/{id}/review', {
    decision: 'reject',
    reason: 'x',
  }),
  activityEntryCreate: byId('children', 'POST', '/activity-entries', {
    child_id: '{id}',
    client_event_id: SOME_ID,
    type: 'MOOD',
    payload: { mood: 'HAPPY' },
    device_recorded_at: '2026-09-01T06:00:00Z',
  }),
  activityEntryUpdate: byId('activity_entries', 'PATCH', '/activity-entries/{id}', {
    payload: { mood: 'CALM' },
  }),
  activityEntryRemove: byId('activity_entries', 'DELETE', '/activity-entries/{id}'),
  classroomActivityList: byId('classrooms', 'GET', '/classrooms/{id}/activity-entries'),
  dailyReportGet: byId('daily_reports', 'GET', '/daily-reports/{id}'),
  dailyReportUpdate: byId('daily_reports', 'PATCH', '/daily-reports/{id}', {
    content: { ar: null, en: 'x' },
  }),
  dailyReportOpen: byId('daily_reports', 'POST', '/daily-reports/{id}/open'),
  dailyReportDraftRequest: byId('daily_reports', 'POST', '/daily-reports/{id}/request-draft'),
  dailyReportApprove: byId('daily_reports', 'POST', '/daily-reports/{id}/approve'),
  dailyReportReject: byId('daily_reports', 'POST', '/daily-reports/{id}/reject', { note: 'x' }),
  incidentCreate: byId('children', 'POST', '/incidents', {
    children: [{ child_id: '{id}', description: 'x' }],
    type: 'FALL',
    severity: 'MINOR',
    occurred_at: '2026-09-01T06:00:00Z',
  }),
  incidentGet: byId('incidents', 'GET', '/incidents/{id}'),
  incidentUpdate: byId('incidents', 'PATCH', '/incidents/{id}', { description: 'x' }),
  incidentApprove: byId('incidents', 'POST', '/incidents/{id}/approve'),
  incidentAcknowledge: byId('incidents', 'POST', '/incidents/{id}/acknowledge'),
  incidentContactCreate: byId('incidents', 'POST', '/incidents/{id}/contacts', {
    guardian_id: SOME_ID,
    outcome: 'REACHED',
    contacted_at: '2026-09-01T06:00:00Z',
  }),
  incidentClose: byId('incidents', 'POST', '/incidents/{id}/close', { note: 'x' }),
  childMessageContactList: byId('children', 'GET', '/children/{id}/message-contacts'),
  conversationCreate: byId('children', 'POST', '/conversations', {
    child_id: '{id}',
    kind: 'OFFICE',
  }),
  conversationGet: byId('conversations', 'GET', '/conversations/{id}'),
  conversationMessageList: byId('conversations', 'GET', '/conversations/{id}/messages'),
  conversationMessageCreate: byId('conversations', 'POST', '/conversations/{id}/messages', {
    client_message_id: SOME_ID,
    body: 'x',
  }),
  conversationMessageRecall: byId(
    'conversations',
    'POST',
    `/conversations/{id}/messages/${SOME_ID}/recall`,
  ),
  conversationRead: byId('conversations', 'POST', '/conversations/{id}/read', {
    message_id: SOME_ID,
  }),
  conversationEscalate: byId('conversations', 'POST', '/conversations/{id}/escalate', {
    incident_id: SOME_ID,
    reason: 'x',
  }),
  announcementGet: byId('announcements', 'GET', '/announcements/{id}'),
  announcementUpdate: byId('announcements', 'PATCH', '/announcements/{id}', {
    content: { ar: { title: 'x', body: 'x' }, en: null },
  }),
  announcementRemove: byId('announcements', 'DELETE', '/announcements/{id}'),
  announcementPublish: byId('announcements', 'POST', '/announcements/{id}/publish'),
  notificationAcknowledge: byId('notifications', 'POST', '/notifications/{id}/acknowledge'),
  pushSubscriptionRemove: byId('push_subscriptions', 'DELETE', '/push-subscriptions/{id}'),
  childFeedList: byId('children', 'GET', '/children/{id}/feed'),
  childDailyReportList: byId('children', 'GET', '/children/{id}/daily-reports'),
  childDailyReportGet: byId('children', 'GET', '/children/{id}/daily-reports/2026-09-01'),
  analyticsOverviewGet: byId('branches', 'GET', '/analytics/overview?filter[branch_id]={id}'),
  analyticsAttendanceTrendsGet: byId(
    'branches',
    'GET',
    '/analytics/attendance-trends?filter[branch_id]={id}',
  ),
  analyticsEngagementGet: byId('branches', 'GET', '/analytics/engagement?filter[branch_id]={id}'),
  analyticsRevenueTrendsGet: byId(
    'branches',
    'GET',
    '/analytics/revenue-trends?filter[branch_id]={id}',
  ),
  analyticsAgingGet: byId('branches', 'GET', '/analytics/aging?filter[branch_id]={id}'),
  analyticsExportCreate: byId('branches', 'POST', '/analytics/exports', {
    kind: 'daily_reports',
    from: '2026-09-01',
    to: '2026-09-02',
    branch_id: '{id}',
  }),
  classroomCareDueGet: byId('classrooms', 'GET', '/classrooms/{id}/care-due'),
  childMedicationAuthorizationList: byId(
    'children',
    'GET',
    '/children/{id}/medication-authorizations',
  ),
  childMedicationAuthorizationCreate: byId(
    'children',
    'POST',
    '/children/{id}/medication-authorizations',
    {
      medication_name: 'x',
      dose: 'x',
      route: 'x',
      window_start: '12:00',
      window_end: '14:00',
      valid_from: '2026-01-01',
      valid_until: '2026-01-02',
      signature: { signed_name: 'x' },
    },
  ),
  childMedicationAuthorizationApprove: byId(
    'children',
    'POST',
    `/children/{id}/medication-authorizations/${SOME_ID}/approve`,
  ),
  childMedicationAuthorizationRevoke: byId(
    'children',
    'POST',
    `/children/{id}/medication-authorizations/${SOME_ID}/revoke`,
    { reason: 'x' },
  ),
  childMedicationAdministrationList: byId(
    'children',
    'GET',
    '/children/{id}/medication-administrations',
  ),
  medicationAdministrationCreate: byId(
    'medication_authorizations',
    'POST',
    '/medication-administrations',
    { client_event_id: SOME_ID, authorization_id: '{id}' },
  ),
  childDocumentList: byId('children', 'GET', '/children/{id}/documents'),
  childDocumentCreate: byId('children', 'POST', '/children/{id}/documents', {
    type: 'OTHER',
    title: 'x',
    media_id: SOME_ID,
  }),
  childDocumentRemove: byId('children', 'DELETE', `/children/{id}/documents/${SOME_ID}`),
  mediaGet: byId('media_assets', 'GET', '/media/{id}'),
  mediaRemove: byId('media_assets', 'DELETE', '/media/{id}'),
  childMedicalRecordList: byId('children', 'GET', '/children/{id}/medical-records'),
  childMedicalRecordCreate: byId('children', 'POST', '/children/{id}/medical-records', {
    category: 'ALLERGY',
    summary: 'x',
  }),
  childMedicalRecordUpdate: byId('children', 'PATCH', `/children/{id}/medical-records/${SOME_ID}`, {
    summary: 'x',
  }),
  childConsentsGet: byId('children', 'GET', '/children/{id}/consents'),
  feePlanGet: byId('fee_plans', 'GET', '/fee-plans/{id}'),
  feePlanUpdate: byId('fee_plans', 'PATCH', '/fee-plans/{id}', { name: { ar: 'x', en: 'x' } }),
  feePlanArchive: byId('fee_plans', 'POST', '/fee-plans/{id}/archive'),
  discountRuleCreate: byId('fee_plans', 'POST', '/discount-rules', {
    name: { ar: 'x', en: 'x' },
    type: 'FIXED',
    position: 1,
    amount_minor: 1,
    fee_plan_id: '{id}',
  }),
  discountRuleUpdate: byId('discount_rules', 'PATCH', '/discount-rules/{id}', { position: 2 }),
  discountRuleArchive: byId('discount_rules', 'POST', '/discount-rules/{id}/archive'),
  childFeeAssignmentList: byId('children', 'GET', '/children/{id}/fee-assignments'),
  childFeeAssignmentCreate: byId('children', 'POST', '/children/{id}/fee-assignment', {
    fee_plan_id: SOME_ID,
    starts_on: '2026-01-01',
  }),
  childFeeAssignmentUpdate: byId('children', 'PATCH', '/children/{id}/fee-assignment', {
    ends_on: null,
  }),
  invoiceGenerateCycle: byId('branches', 'POST', '/invoices/generate-cycle', {
    cycle_month: '2026-09',
    branch_id: '{id}',
  }),
  invoiceRunGet: byId('invoice_runs', 'GET', '/invoice-runs/{id}'),
  invoiceCycleGet: byId('branches', 'GET', '/invoice-cycles/2026-09?filter[branch_id]={id}'),
  invoiceGet: byId('invoices', 'GET', '/invoices/{id}'),
  invoiceUpdate: byId('invoices', 'PATCH', '/invoices/{id}', { adjustments: [] }),
  invoiceDiscard: byId('invoices', 'POST', '/invoices/{id}/discard'),
  invoiceDiscountApprove: byId('invoices', 'POST', '/invoices/{id}/approve-discount'),
  invoiceIssue: byId('invoices', 'POST', '/invoices/{id}/issue'),
  invoiceAgingGet: byId('branches', 'GET', '/invoice-aging?filter[branch_id]={id}'),
  paymentCreate: byId('guardians', 'POST', '/payments', {
    guardian_id: '{id}',
    amount_minor: 1,
    currency: 'EGP',
    method: 'CASH',
    received_at: '2026-09-01T06:00:00Z',
  }),
  paymentGet: byId('payments', 'GET', '/payments/{id}'),
  paymentReverse: byId('payments', 'POST', '/payments/{id}/reverse', { reason: 'x' }),
  guardianBalanceGet: byId('guardians', 'GET', '/guardians/{id}/balance'),
  guardianCreditApply: byId('guardians', 'POST', '/guardians/{id}/apply-credit', {}),
  creditNoteCreate: byId('invoices', 'POST', '/credit-notes', {
    invoice_id: '{id}',
    amount_minor: 1,
    reason: 'x',
  }),
  creditNoteApprove: byId('credit_notes', 'POST', '/credit-notes/{id}/approve'),
  creditNoteReject: byId('credit_notes', 'POST', '/credit-notes/{id}/reject', { note: 'x' }),
  childConsentsUpdate: byId('children', 'PUT', '/children/{id}/consents', {
    consents: [{ type: 'PHOTO_GROUP', granted: true }],
  }),
});

/**
 * In the contract, not served yet: the screens are built against the contract while the
 * endpoints are. The task that serves an operation takes it out of this list and gives
 * it a probe or an exemption. rbac-matrix.integration.mjs reads the list too.
 */
export const NOT_SERVED = Object.freeze([]);

const OWN_TENANT = 'acts on the tenant of the token; the request carries no identifier';
const PLATFORM =
  'platform plane: no tenant role holds the permission, and it shows the registry and counts only';

/** Operations with a permission code that cannot name another tenant's resource. */
export const ENDPOINT_EXEMPTIONS = Object.freeze({
  ...Object.fromEntries(
    NOT_SERVED.map((id) => [id, 'in the contract, but no endpoint answers yet']),
  ),
  organizationGet: OWN_TENANT,
  organizationUpdate: OWN_TENANT,
  settingsGet: OWN_TENANT,
  settingsUpdate: OWN_TENANT,
  feePlanList: OWN_TENANT,
  feePlanCreate: OWN_TENANT,
  discountRuleList: OWN_TENANT,
  invoiceList: 'a foreign id in a filter gives an empty list; invoices.integration.mjs',
  paymentList: 'a foreign guardian in the filter gives an empty list; payments.integration.mjs',
  creditNoteList: 'a foreign invoice in the filter gives an empty list; payments.integration.mjs',
  myBalanceGet: 'the caller’s own; the request carries no identifier',
  invoiceIssueBatch: 'a foreign invoice FAILS on its own; invoices.integration.mjs',
  aiUsageGet: OWN_TENANT,
  aiSettingsGet: OWN_TENANT,
  aiSettingsUpdate: OWN_TENANT,
  subscriptionGet: OWN_TENANT,
  featureFlagsGet: OWN_TENANT,
  branchList: OWN_TENANT,
  branchCreate: OWN_TENANT,
  classroomList: 'a foreign branch in the filter gives an empty list; tenancy.integration.mjs',
  classroomCreate: 'a foreign branch in the body is 403 SCOPE_DENIED; tenancy.integration.mjs',
  userList: OWN_TENANT,
  userInvite:
    'a foreign branch or classroom in the body is 403 SCOPE_DENIED; users.integration.mjs',
  childList: 'a foreign branch in the filter gives an empty list; children.integration.mjs',
  childCreate:
    'a foreign branch, classroom or guardian in the body is refused; children.integration.mjs',
  announcementList: OWN_TENANT,
  announcementCreate:
    'a foreign branch or classroom in the body is 403 SCOPE_DENIED; announcements.integration.mjs',
  conversationList: 'a foreign child in the filter gives an empty list; messages.integration.mjs',
  incidentList:
    'a foreign branch or child in the filter gives an empty list; incidents.integration.mjs',
  attendanceDayList:
    'a foreign branch in the filter gives an empty list; attendance-days.integration.mjs',
  attendanceEventSync: 'a foreign child is REJECTED on its own; sync.integration.mjs',
  activityEntryBatchCreate: 'a foreign child is REJECTED on its own; activities.integration.mjs',
  activityEntrySync: 'one path with activityEntryBatchCreate; activities.integration.mjs',
  dailyReportList: 'a foreign classroom in the filter gives an empty list; reports.integration.mjs',
  medicationAuthorizationList:
    'a foreign branch in the filter gives an empty list; medication.integration.mjs',
  attendanceReviewList: 'a foreign branch in the filter gives an empty list; sync.integration.mjs',
  syncStateGet: 'a foreign branch in the query is 403 SCOPE_DENIED; sync.integration.mjs',
  attendanceAmendmentList:
    'a foreign branch in the filter gives an empty list; attendance-days.integration.mjs',
  guardianList: OWN_TENANT,
  notificationList: 'only what the caller was told; notifications.integration.mjs',
  notificationMarkRead:
    'an id that is not the caller’s is passed over; notifications.integration.mjs',
  notificationPreferencesGet: 'only the choices of the caller',
  notificationPreferencesUpdate: 'only the choices of the caller',
  pushSubscriptionCreate: 'the browser of the caller; the request carries no identifier',
  pickupList: OWN_TENANT,
  roleList: 'reference data',
  analyticsExportList: OWN_TENANT,
  auditLogExportCreate: 'a foreign user in the filter gives an empty file; exports.integration.mjs',
  childImport:
    'names places by their text, looked up in the tenant of the token; import.integration.mjs',
  auditLogList: 'a foreign user in the filter gives an empty list; audit-log.integration.mjs',
  breakGlassGrantList: OWN_TENANT,
  platformTenantExportCreate: PLATFORM,
  platformTenantExportDownload: PLATFORM,
  platformTenantExportList: PLATFORM,
  platformBreakGlassClose: PLATFORM,
  platformBreakGlassCreate: PLATFORM,
  platformBreakGlassGet: PLATFORM,
  platformBreakGlassList: PLATFORM,
  platformTenantImportCheck:
    'platform plane: reads the names of places and plans of one nursery, and no family; import.integration.mjs',
  platformTenantList: PLATFORM,
  platformTenantSetupGet: PLATFORM,
  platformTenantGet: PLATFORM,
  platformTenantCreate: PLATFORM,
  platformFlagList: PLATFORM,
  platformFlagOverrideRemove: PLATFORM,
  platformFlagOverrideSet: PLATFORM,
  platformFlagUpdate: PLATFORM,
  platformHealthGet: PLATFORM,
  platformTenantOwnerInvite: PLATFORM,
  platformTenantOwnerList: PLATFORM,
  platformTenantOwnerResetSecondFactor:
    'platform plane: looks the owner up inside the nursery of the path; tenant-owners.integration.mjs',
  platformTenantReactivate: PLATFORM,
  platformTenantRequestDeletion: PLATFORM,
  platformTenantSuspend: PLATFORM,
});
