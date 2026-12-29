/**
 * KF-S2-CHILD-001 — M-004 against a real database. NEEDS POSTGRESQL.
 *
 * Row isolation is probed per table by the isolation harness. This suite covers the
 * rules the database holds itself.
 *
 * Run: pnpm --filter @kf/api test:schema
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { scratchDatabase, withClient } from './isolation/db.mjs';

const db = scratchDatabase('kf_child_schema');
const A = randomUUID();
const B = randomUUID();
const ids = {};
const violates = (constraint) => ({ constraint });

/** Statements in one transaction as kf_api; the last result's rows. */
const tx = (tenantId, ...statements) =>
  withClient(db.urls.api, async (c) => {
    await c.query('BEGIN');
    await c.query(`SELECT set_config('app.tenant_id', $1, true)`, [tenantId]);
    let rows;
    for (const [text, values] of statements) ({ rows } = await c.query(text, values));
    await c.query('COMMIT');
    return rows;
  });

/** An INSERT, with the id chosen here. */
const insert = (table, row) => [
  `INSERT INTO ${table} (${Object.keys(row).join(', ')})
   VALUES (${Object.keys(row).map((_, i) => `$${i + 1}`)}) RETURNING *`,
  Object.values(row),
];
const child = (tenantId, over = {}) =>
  insert('children', {
    id: randomUUID(),
    tenant_id: tenantId,
    branch_id: ids[tenantId].branch,
    name_ar: 'ليلى',
    name_en: 'Laila',
    date_of_birth: '2024-03-01',
    ...over,
  });
const enrolled = (over = {}) =>
  child(A, {
    status: 'ENROLLED',
    classroom_id: ids[A].classroom,
    enrolled_on: '2026-09-01',
    ...over,
  });
const link = (tenantId, childId, guardianId, isPrimary) =>
  insert('child_guardians', {
    tenant_id: tenantId,
    child_id: childId,
    guardian_id: guardianId,
    relationship: 'MOTHER',
    is_primary: isPrimary,
  });
const guardian = (tenantId, over = {}) =>
  insert('guardians', {
    id: randomUUID(),
    tenant_id: tenantId,
    full_name: 'Mona',
    phone: '+201000000001',
    ...over,
  });
const add = async (tenantId, statement) => (await tx(tenantId, statement))[0].id;

before(async () => {
  await db.create();
  db.migrateAndSeed();
  for (const tenantId of [A, B]) {
    const branch = randomUUID();
    const classroom = randomUUID();
    ids[tenantId] = { branch, classroom };
    await tx(
      tenantId,
      insert('organizations', {
        id: tenantId,
        slug: `t-${tenantId.slice(0, 8)}`,
        name_ar: 'ح',
        name_en: 'N',
      }),
      insert('branches', {
        id: branch,
        tenant_id: tenantId,
        name_ar: 'ف',
        name_en: 'B',
        timezone: 'Africa/Cairo',
        closing_time: '16:00',
      }),
      insert('classrooms', {
        id: classroom,
        tenant_id: tenantId,
        branch_id: branch,
        name_ar: 'ف',
        name_en: 'C',
        capacity: 10,
        age_min_months: 12,
        age_max_months: 48,
      }),
    );
    ids[tenantId].child = await add(tenantId, child(tenantId));
    ids[tenantId].guardian = await add(tenantId, guardian(tenantId));
  }
});

after(() => db.drop());

test('AC1 — a record cannot point at a child of another tenant, even with RLS bypassed', async () => {
  const own = { tenant_id: A, child_id: ids[B].child };
  const media = (tenantId, id) => ({
    id,
    tenant_id: tenantId,
    owner_type: 'child_document',
    owner_id: ids[tenantId].child,
    storage_key: `tenants/${tenantId}/media/${id}`,
    filename: 'x.pdf',
    mime: 'application/pdf',
    size_bytes: 1,
    request_key: id,
  });
  const files = { [A]: randomUUID(), [B]: randomUUID() };
  await withClient(db.urls.super(), async (c) => {
    for (const tenantId of [A, B])
      await c.query(...insert('media_assets', media(tenantId, files[tenantId])));
  });
  const rows = {
    medical_records: { ...own, category: 'ALLERGY', summary: 'Peanuts' },
    authorized_pickups: { ...own, full_name: 'O', relationship: 'Uncle', phone: '+201000000002' },
    child_documents: { ...own, doc_type: 'OTHER', title: 'x', media_asset_id: files[A] },
    media_asset_children: { ...own, media_asset_id: files[A] },
    child_guardians: { ...own, guardian_id: ids[A].guardian, relationship: 'MOTHER' },
    consents: {
      ...own,
      consent_type: 'PHOTO_GROUP',
      granted: true,
      granted_by: ids[A].guardian,
      notice_version: 'x',
    },
  };
  await withClient(db.urls.super(), async (c) => {
    for (const [table, row] of Object.entries(rows)) {
      await assert.rejects(
        c.query(...insert(table, row)),
        violates(`${table}_tenant_id_child_id_fkey`),
        table,
      );
      // The same row with the tenant's own child goes in: only the link was wrong.
      await c.query('BEGIN');
      await c.query(...insert(table, { ...row, child_id: ids[A].child }));
      await c.query('ROLLBACK');
    }
  });
});

test('a child sits in a classroom of its own branch', async () => {
  const branch = await add(
    A,
    insert('branches', {
      tenant_id: A,
      name_ar: 'ف',
      name_en: 'Second',
      timezone: 'Africa/Cairo',
      closing_time: '16:00',
    }),
  );
  for (const over of [{ classroom_id: ids[B].classroom }, { branch_id: branch }])
    await assert.rejects(
      tx(A, enrolled(over)),
      violates('children_tenant_id_branch_id_classroom_id_fkey'),
    );
});

test('AC2 — a child without a primary guardian cannot be active', async () => {
  const noPrimary = violates('children_primary_guardian_check');
  await assert.rejects(tx(A, enrolled()), noPrimary);

  const id = randomUUID();
  await assert.rejects(
    tx(A, enrolled({ id }), link(A, id, ids[A].guardian, false)),
    noPrimary,
    'a guardian who is not primary',
  );
  await assert.rejects(
    tx(A, [
      `UPDATE children SET status = 'ENROLLED', classroom_id = $2, enrolled_on = now() WHERE id = $1`,
      [ids[A].child, ids[A].classroom],
    ]),
    noPrimary,
    'activating later',
  );

  await tx(A, enrolled({ id }), link(A, id, ids[A].guardian, true));
  await assert.rejects(
    tx(A, ['DELETE FROM child_guardians WHERE child_id = $1', [id]]),
    noPrimary,
    'removing the last one',
  );
  await assert.rejects(
    tx(A, ['UPDATE child_guardians SET is_primary = false WHERE child_id = $1', [id]]),
    noPrimary,
    'demoting the last one',
  );
});

test('two transactions cannot each remove one of two primary guardians', async () => {
  const id = randomUUID();
  const second = await add(A, guardian(A));
  await tx(A, enrolled({ id }), link(A, id, ids[A].guardian, true), link(A, id, second, true));
  const outcomes = await Promise.allSettled(
    [ids[A].guardian, second].map((guardianId) =>
      tx(
        A,
        ['DELETE FROM child_guardians WHERE child_id = $1 AND guardian_id = $2', [id, guardianId]],
        ['SELECT pg_sleep(0.3)'],
      ),
    ),
  );
  assert.deepEqual(outcomes.map((o) => o.status).sort(), ['fulfilled', 'rejected']);
});

test('a child who left has a retention date, and only then', async () => {
  const left = violates('children_withdrawn_check');
  await assert.rejects(tx(A, child(A, { status: 'WITHDRAWN' })), left);
  await assert.rejects(tx(A, child(A, { status: 'WITHDRAWN', withdrawn_on: '2026-09-01' })), left);
  await assert.rejects(tx(A, child(A, { retention_until: '2031-09-01' })), left);
  await tx(
    A,
    child(A, {
      status: 'WITHDRAWN',
      withdrawn_on: '2026-09-01',
      retention_until: '2031-09-01',
    }),
  );
});

test('impossible birth dates and phone numbers are refused', async () => {
  for (const date_of_birth of ['1999-12-31', '2100-01-01'])
    await assert.rejects(
      tx(A, child(A, { date_of_birth })),
      violates('children_date_of_birth_check'),
    );
  await assert.rejects(
    tx(A, guardian(A, { phone: '01000000001' })),
    violates('guardians_phone_check'),
  );
});

test('an account belongs to one guardian, of the same tenant', async () => {
  const account = (tenantId) =>
    add(
      tenantId,
      insert('users', {
        tenant_id: tenantId,
        email: `${randomUUID()}@example.test`,
        full_name: 'M',
      }),
    );
  const user = await account(A);
  await tx(A, guardian(A, { user_id: user }));
  await assert.rejects(tx(A, guardian(A, { user_id: user })), violates('guardians_one_per_user'));
  await assert.rejects(
    tx(A, guardian(A, { user_id: await account(B) })),
    violates('guardians_tenant_id_user_id_fkey'),
  );
});

test('BR-01 — a pickup person is not active before an approval, or after removal', async () => {
  const pickup = (over) =>
    insert('authorized_pickups', {
      tenant_id: A,
      child_id: ids[A].child,
      full_name: 'Omar',
      relationship: 'Uncle',
      phone: '+201000000002',
      is_active: true,
      ...over,
    });
  const refused = violates('authorized_pickups_active_check');
  await assert.rejects(tx(A, pickup()), refused);
  const id = await add(A, pickup({ approved_at: new Date() }));
  await assert.rejects(
    tx(A, ['UPDATE authorized_pickups SET deleted_at = now() WHERE id = $1', [id]]),
    refused,
  );
});

test('a dose is inside an approved window, and its record never changes', async () => {
  const given_by = await add(
    A,
    insert('users', { tenant_id: A, email: 'nurse@example.test', full_name: 'Huda' }),
  );
  const authorization = (over) =>
    insert('medication_authorizations', {
      tenant_id: A,
      child_id: ids[A].child,
      medication_name: 'Paracetamol',
      dosage: '5 ml',
      route: 'oral',
      starts_at: '2026-09-01T00:00:00Z',
      ends_at: '2026-09-08T00:00:00Z',
      signed_by: ids[A].guardian,
      signature_ref: 'paper',
      signed_name: 'Mona',
      window_start: '12:00',
      window_end: '13:00',
      ...over,
    });
  const dose = (authorization_id, given_at) =>
    insert('medication_administrations', {
      tenant_id: A,
      authorization_id,
      given_at,
      // The branch is in Cairo, three hours ahead of UTC in September.
      given_on: given_at.slice(0, 10),
      client_event_id: randomUUID(),
      dose: '5 ml',
      given_by,
    });
  const outside = violates('medication_administrations_window_check');
  const pending = await add(A, authorization());
  await assert.rejects(tx(A, dose(pending, '2026-09-02T09:30:00Z')), outside);
  const approved = await add(A, authorization({ status: 'APPROVED', approved_at: new Date() }));
  await assert.rejects(tx(A, dose(approved, '2026-09-09T09:30:00Z')), outside);
  await assert.rejects(tx(A, dose(approved, '2026-09-02T08:59:59Z')), outside);
  await assert.rejects(tx(A, dose(approved, '2026-09-02T10:01:00Z')), outside);
  const given = await add(A, dose(approved, '2026-09-02T10:00:59Z'));
  await assert.rejects(
    tx(A, dose(approved, '2026-09-02T09:30:00Z')),
    violates('medication_administrations_tenant_id_authorization_id_given_key'),
  );
  for (const text of [
    `UPDATE medication_administrations SET dose = '50 ml' WHERE id = $1`,
    'DELETE FROM medication_administrations WHERE id = $1',
  ])
    await assert.rejects(tx(A, [text, [given]]), violates('medication_administrations_immutable'));
});

test('the tripwire knows the new records', async () => {
  for (const [table, id] of [
    ['children', ids[B].child],
    ['guardians', ids[B].guardian],
  ]) {
    const ask = (tenantId) =>
      tx(tenantId, ['SELECT belongs_to_another_tenant($1, $2) AS yes', [table, id]]);
    assert.deepEqual(await ask(A), [{ yes: true }], table);
    assert.deepEqual(await ask(B), [{ yes: false }], table);
  }
});
