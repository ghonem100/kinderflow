/**
 * KF-S5-COMM-001 — M-005g against a real database. NEEDS POSTGRESQL.
 *
 * Row isolation is probed per table by the isolation harness. This suite covers what the
 * database holds itself: BR-14 and what is never changed or removed.
 *
 * Run: pnpm --filter @kf/api test:schema
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { scratchDatabase, withClient } from './isolation/db.mjs';

const db = scratchDatabase('kf_comm_schema');
const A = randomUUID();
const ids = Object.fromEntries(
  ['branch', 'classroom', 'child', 'guardian', 'staff', 'parent'].map((it) => [it, randomUUID()]),
);
const violates = (constraint) => ({ constraint });
const tx = (...statements) =>
  withClient(db.urls.api, async (c) => {
    await c.query('BEGIN');
    await c.query(`SELECT set_config('app.tenant_id', $1, true)`, [A]);
    let rows;
    for (const [text, values] of statements) ({ rows } = await c.query(text, values));
    await c.query('COMMIT');
    return rows;
  });
const insert = (table, row) => [
  `INSERT INTO ${table} (${Object.keys(row).join(', ')})
   VALUES (${Object.keys(row).map((_, i) => `$${i + 1}`)}) RETURNING *`,
  Object.values(row),
];
const add = async (table, row) =>
  (await tx(insert(table, { id: randomUUID(), tenant_id: A, ...row })))[0];
const set = (table, { id }, assignments) =>
  tx([`UPDATE ${table} SET ${assignments} WHERE id = $1`, [id]]);
const remove = (table, { id }) => tx([`DELETE FROM ${table} WHERE id = $1`, [id]]);

const incident = (over = {}) =>
  add('incidents', {
    child_id: ids.child,
    branch_id: ids.branch,
    classroom_id: ids.classroom,
    filing_id: randomUUID(),
    type: 'FALL',
    severity: 'MINOR',
    occurred_at: '2026-09-01T09:00:00Z',
    description: 'She fell.',
    filed_by: ids.staff,
    ...over,
  });
const STEPS = {
  FILED: `status = 'FILED'`,
  UNDER_REVIEW: `status = 'UNDER_REVIEW'`,
  APPROVED: `status = 'APPROVED', approved_at = now(), approved_by = '${ids.staff}'`,
  NOTIFIED: `status = 'NOTIFIED', notified_at = now()`,
  ACKNOWLEDGED: `status = 'ACKNOWLEDGED'`,
  CLOSED: `status = 'CLOSED', closed_at = now(), closed_by = '${ids.staff}', close_note = 'ok'`,
};
const NEXT = {
  FILED: ['UNDER_REVIEW', 'APPROVED', 'CLOSED'],
  UNDER_REVIEW: ['APPROVED', 'CLOSED'],
  APPROVED: ['NOTIFIED', 'ACKNOWLEDGED', 'CLOSED'],
  NOTIFIED: ['ACKNOWLEDGED', 'CLOSED'],
  ACKNOWLEDGED: ['CLOSED'],
  CLOSED: [],
};
const PATH = {
  FILED: [],
  UNDER_REVIEW: ['UNDER_REVIEW'],
  APPROVED: ['APPROVED'],
  NOTIFIED: ['APPROVED', 'NOTIFIED'],
  ACKNOWLEDGED: ['APPROVED', 'ACKNOWLEDGED'],
  CLOSED: ['CLOSED'],
};
const incidentAt = async (status, over) => {
  const row = await incident(over);
  for (const step of PATH[status]) await set('incidents', row, STEPS[step]);
  return row;
};
const contact = (row, outcome) =>
  add('incident_contacts', {
    incident_id: row.id,
    guardian_id: ids.guardian,
    outcome,
    contacted_at: '2026-09-01T09:10:00Z',
    recorded_by: ids.staff,
  });

before(async () => {
  await db.create();
  db.migrateAndSeed();
  const name = { name_ar: 'ح', name_en: 'N' };
  const user = (id, email) => insert('users', { id, tenant_id: A, email, full_name: 'M' });
  await tx(
    insert('organizations', { id: A, slug: 'a', ...name }),
    insert('branches', {
      id: ids.branch,
      tenant_id: A,
      ...name,
      timezone: 'Africa/Cairo',
      closing_time: '16:00',
    }),
    insert('classrooms', {
      id: ids.classroom,
      tenant_id: A,
      branch_id: ids.branch,
      ...name,
      capacity: 10,
      age_min_months: 1,
      age_max_months: 72,
    }),
    user(ids.staff, 's@example.test'),
    user(ids.parent, 'p@example.test'),
    insert('children', {
      id: ids.child,
      tenant_id: A,
      branch_id: ids.branch,
      ...name,
      date_of_birth: '2024-03-01',
    }),
    insert('guardians', { id: ids.guardian, tenant_id: A, full_name: 'G', phone: '+201001234567' }),
  );
});
after(() => db.drop());

test('BR-14 — an incident goes only where the model lets it', async () => {
  const from = async (status) => {
    for (const next of Object.keys(STEPS)) {
      if (next === status) continue;
      const row = await incidentAt(status);
      const step = set('incidents', row, STEPS[next]);
      if (NEXT[status].includes(next)) await step;
      else await assert.rejects(step, { code: '23514' }, `${status} -> ${next}`);
    }
  };
  await Promise.all(Object.keys(STEPS).map(from));
  await assert.rejects(
    incident({ status: 'UNDER_REVIEW' }),
    violates('incidents_transition_check'),
  );
});

test('BR-14 — a serious one is closed only after a call that reached somebody', async () => {
  const refused = violates('incidents_contact_check');
  for (const status of ['FILED', 'NOTIFIED']) {
    const row = await incidentAt(status, { severity: 'SERIOUS' });
    await assert.rejects(set('incidents', row, STEPS.CLOSED), refused);
    await contact(row, 'MISSED');
    await assert.rejects(set('incidents', row, STEPS.CLOSED), refused);
    await contact(row, 'REACHED');
    await set('incidents', row, STEPS.CLOSED);
  }
});

test('BR-14 — what was approved never changes, and nothing is removed', async () => {
  const open = await incident();
  await set('incidents', open, `description = 'She slipped.'`);
  for (const status of ['APPROVED', 'NOTIFIED', 'ACKNOWLEDGED', 'CLOSED']) {
    const row = await incidentAt(status);
    for (const change of [`description = 'x'`, `severity = 'SERIOUS'`, `occurred_at = now()`])
      await assert.rejects(
        set('incidents', row, change),
        violates('incidents_approved_immutable'),
        `${status}: ${change}`,
      );
  }
  await assert.rejects(
    set('incidents', open, `filing_id = '${randomUUID()}'`),
    violates('incidents_immutable'),
  );
  await assert.rejects(remove('incidents', open), violates('incidents_immutable'));
  const call = await contact(open, 'REACHED');
  await assert.rejects(
    set('incident_contacts', call, `outcome = 'MISSED'`),
    violates('incident_contacts_immutable'),
  );
});

test('approved by nobody, or closed without a note, is refused', async () => {
  const row = await incident();
  await assert.rejects(
    set('incidents', row, `status = 'APPROVED'`),
    violates('incidents_approved_check'),
  );
  await assert.rejects(
    set('incidents', row, `status = 'CLOSED', closed_at = now()`),
    violates('incidents_closed_check'),
  );
});

test('one conversation for two people about a child, and a message is only recalled', async () => {
  const about = {
    child_id: ids.child,
    branch_id: ids.branch,
    parent_user_id: ids.parent,
  };
  const office = await add('conversations', { ...about, kind: 'OFFICE' });
  await assert.rejects(
    add('conversations', { ...about, kind: 'OFFICE' }),
    violates('conversations_pair_key'),
  );
  await assert.rejects(
    add('conversations', { ...about, kind: 'TEACHER' }),
    violates('conversations_kind_check'),
  );
  const message = await add('messages', {
    conversation_id: office.id,
    sender_id: ids.parent,
    from_parent: true,
    client_message_id: randomUUID(),
    body: 'Hello',
    deliver_at: new Date(),
  });
  const refused = violates('messages_immutable');
  await assert.rejects(set('messages', message, `body = 'x'`), refused);
  await assert.rejects(remove('messages', message), refused);
  await set('messages', message, 'recalled_at = now()');
  await assert.rejects(set('messages', message, 'recalled_at = NULL'), refused);
});

test('a published announcement never changes', async () => {
  const draft = await add('announcements', {
    author_id: ids.staff,
    title_ar: 'رحلة',
    body_ar: 'غدًا',
  });
  await set('announcements', draft, `body_ar = 'بعد غد'`);
  await set('announcements', draft, `published_at = now(), published_by = '${ids.staff}'`);
  const refused = violates('announcements_immutable');
  await assert.rejects(set('announcements', draft, `body_ar = 'x'`), refused);
  await assert.rejects(remove('announcements', draft), refused);
  await assert.rejects(
    add('announcements', { author_id: ids.staff, title_ar: 'x' }),
    violates('announcements_content_check'),
  );
});
