/**
 * KF-S3-ATT-001 — M-005a against a real database. NEEDS POSTGRESQL.
 *
 * Row isolation is probed per table by the isolation harness. This suite covers the
 * rules the database holds itself: BR-11, BR-12 and one row per event of a device.
 *
 * Run: pnpm --filter @kf/api test:schema
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { scratchDatabase, withClient } from './isolation/db.mjs';

const db = scratchDatabase('kf_att_schema');
const A = randomUUID();
const B = randomUUID();
const ids = {};
const violates = (constraint) => ({ constraint });

const session = async (c, tenantId) => {
  await c.query('BEGIN');
  await c.query(`SELECT set_config('app.tenant_id', $1, true)`, [tenantId]);
};
/** Statements in one transaction as kf_api; the last result's rows. */
const tx = (tenantId, ...statements) =>
  withClient(db.urls.api, async (c) => {
    await session(c, tenantId);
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
const add = async (tenantId, table, row) =>
  (await tx(tenantId, insert(table, { id: randomUUID(), tenant_id: tenantId, ...row })))[0];

const at = (time) => `2026-09-01T${time}:00Z`;
const newDay = async (tenantId = A, over = {}) => {
  const child = await add(tenantId, 'children', {
    branch_id: ids[tenantId].branch,
    name_ar: 'ليلى',
    name_en: 'Laila',
    date_of_birth: '2024-03-01',
  });
  return add(tenantId, 'attendance_days', {
    child_id: child.id,
    branch_id: ids[tenantId].branch,
    date: '2026-09-01',
    ...over,
  });
};
const event = (day, direction, time, over = {}) => ({
  id: randomUUID(),
  tenant_id: day.tenant_id,
  attendance_day_id: day.id,
  child_id: day.child_id,
  branch_id: day.branch_id,
  direction,
  occurred_at: at(time),
  device_recorded_at: at(time),
  client_event_id: randomUUID(),
  sync_status: 'APPLIED',
  recorded_by: ids[day.tenant_id].user,
  ...(direction === 'CHECK_OUT' && { pickup_person_id: ids[day.tenant_id].pickup }),
  ...over,
});
const put = (...args) => {
  const row = event(...args);
  return add(row.tenant_id, 'attendance_events', row);
};
const WAITING = { sync_status: 'PENDING_REVIEW', review_code: 'ATTENDANCE_SEQUENCE_CONFLICT' };
const amend = (day, over) =>
  add(day.tenant_id, 'attendance_amendments', {
    attendance_day_id: day.id,
    reason: 'Forgotten',
    requested_by: ids[day.tenant_id].user,
    ...(over.status && { decided_by: ids[day.tenant_id].user, decided_at: new Date() }),
    ...over,
  });
const APPROVED = { status: 'APPROVED' };
const entriesOf = async (day) =>
  (
    await tx(day.tenant_id, [
      `SELECT direction, to_char(occurred_at AT TIME ZONE 'UTC', 'HH24:MI') AS time
         FROM attendance_entries WHERE attendance_day_id = $1 ORDER BY occurred_at`,
      [day.id],
    ])
  ).map(({ direction, time }) => `${direction === 'CHECK_IN' ? 'in' : 'out'} ${time}`);

before(async () => {
  await db.create();
  db.migrateAndSeed();
  for (const tenantId of [A, B]) {
    ids[tenantId] = { branch: randomUUID() };
    await tx(
      tenantId,
      insert('organizations', {
        id: tenantId,
        slug: `t-${tenantId.slice(0, 8)}`,
        name_ar: 'ح',
        name_en: 'N',
      }),
      insert('branches', {
        id: ids[tenantId].branch,
        tenant_id: tenantId,
        name_ar: 'ف',
        name_en: 'B',
        timezone: 'Africa/Cairo',
        closing_time: '16:00',
      }),
    );
    const user = await add(tenantId, 'users', {
      email: `${tenantId}@example.test`,
      full_name: 'M',
    });
    ids[tenantId].user = user.id;
    const { child_id: childId } = await newDay(tenantId);
    const pickup = await add(tenantId, 'authorized_pickups', {
      child_id: childId,
      full_name: 'Omar',
      relationship: 'Uncle',
      phone: '+201000000002',
    });
    ids[tenantId].pickup = pickup.id;
  }
});
after(() => db.drop());

test('AC1 — BR-11: a day goes in, out, in, out, whatever the application does', async () => {
  const day = await newDay();
  const breaks = violates('attendance_alternation_check');
  await assert.rejects(put(day, 'CHECK_OUT', '07:00'), breaks);
  await put(day, 'CHECK_IN', '07:00');
  await assert.rejects(put(day, 'CHECK_IN', '08:00'), breaks);
  await put(day, 'CHECK_OUT', '12:00');
  await put(day, 'CHECK_IN', '13:00');
  // A late one that would land in the middle.
  await assert.rejects(put(day, 'CHECK_IN', '10:00'), breaks);
  await assert.rejects(put(day, 'CHECK_OUT', '06:00'), breaks);
  await put(day, 'CHECK_OUT', '14:00');
  assert.deepEqual(await entriesOf(day), ['in 07:00', 'out 12:00', 'in 13:00', 'out 14:00']);
  // What waits or repeats counts for nothing.
  await put(day, 'CHECK_OUT', '15:00', WAITING);
  assert.equal((await entriesOf(day)).length, 4);
});

test('AC1 — two check-ins at the same moment: one of them wins', async () => {
  const day = await newDay();
  await withClient(db.urls.api, (one) =>
    withClient(db.urls.api, async (two) => {
      await session(one, A);
      await session(two, A);
      const first = event(day, 'CHECK_IN', '07:00');
      await one.query(...insert('attendance_events', first));
      const second = two.query(...insert('attendance_events', event(day, 'CHECK_IN', '07:01')));
      const outcome = assert.rejects(second, violates('attendance_alternation_check'));
      await one.query('COMMIT');
      await outcome;
    }),
  );
  assert.deepEqual(await entriesOf(day), ['in 07:00']);
});

test('AC2 — BR-12: an event never changes and a closed day takes no more', async () => {
  const day = await newDay();
  const row = await put(day, 'CHECK_IN', '07:00');
  const immutable = violates('attendance_events_immutable');
  for (const statement of [
    `UPDATE attendance_events SET occurred_at = now() WHERE id = $1`,
    `UPDATE attendance_events SET note = 'x' WHERE id = $1`,
    `DELETE FROM attendance_events WHERE id = $1`,
  ])
    await assert.rejects(tx(A, [statement, [row.id]]), immutable, statement);

  await tx(A, [
    `UPDATE attendance_days SET status = 'CLOSED', closed_at = now(), needs_review = true WHERE id = $1`,
    [day.id],
  ]);
  await assert.rejects(put(day, 'CHECK_OUT', '14:00'), violates('attendance_day_closed_check'));
  // It still arrives, to wait for a person.
  await put(day, 'CHECK_OUT', '14:00', WAITING);
  for (const statement of [
    `UPDATE attendance_days SET status = 'OPEN', closed_at = NULL, needs_review = false WHERE id = $1`,
    `UPDATE attendance_days SET date = '2026-09-02' WHERE id = $1`,
  ])
    await assert.rejects(tx(A, [statement, [day.id]]), violates('attendance_days_immutable'));
  const unused = await newDay();
  await assert.rejects(
    tx(A, [`DELETE FROM attendance_days WHERE id = $1`, [unused.id]]),
    violates('attendance_days_immutable'),
  );
});

test('AC3 — an event of a device is one row in its nursery', async () => {
  const day = await newDay();
  const sent = { client_event_id: randomUUID() };
  await put(day, 'CHECK_IN', '07:00', sent);
  await assert.rejects(put(day, 'CHECK_OUT', '14:00', sent), {
    code: '23505',
    constraint: 'attendance_events_tenant_id_client_event_id_key',
  });
  await put(await newDay(B), 'CHECK_IN', '07:00', sent);
  await assert.rejects(
    add(A, 'attendance_days', {
      child_id: day.child_id,
      branch_id: day.branch_id,
      date: '2026-09-01',
    }),
    { constraint: 'attendance_days_tenant_id_child_id_date_key' },
  );
});

test('BR-01 — nobody leaves with a person who is not named', async () => {
  const day = await newDay();
  await put(day, 'CHECK_IN', '07:00');
  const unnamed = { pickup_person_id: null };
  await assert.rejects(
    put(day, 'CHECK_OUT', '14:00', unnamed),
    violates('attendance_events_pickup_check'),
  );
  await put(day, 'CHECK_OUT', '14:00', {
    ...unnamed,
    ...WAITING,
    presented_person: 'A stranger',
    blocked_at_gate: true,
  });
  const status = violates('attendance_events_status_check');
  for (const over of [
    { sync_status: 'REJECTED' },
    { sync_status: 'PENDING_REVIEW' },
    { sync_status: 'DUPLICATE' },
    { blocked_at_gate: true },
  ])
    await assert.rejects(put(day, 'CHECK_OUT', '14:00', over), status);
});

test('BR-12 — a correction takes the place of what it corrects, and can be corrected', async () => {
  const day = await newDay();
  const arrived = await put(day, 'CHECK_IN', '07:00');
  const entry = (direction, time) => ({
    direction,
    occurred_at: at(time),
    ...(direction === 'CHECK_OUT' && { pickup_person_id: ids[A].pickup }),
  });
  const wish = await amend(day, { kind: 'ADD', ...entry('CHECK_OUT', '14:00') });
  assert.deepEqual(await entriesOf(day), ['in 07:00'], 'a request changes nothing');
  const decide = (id, status) => [
    `UPDATE attendance_amendments SET status = $2::attendance_amendment_status,
            decided_by = $3, decided_at = now() WHERE id = $1`,
    [id, status, ids[A].user],
  ];
  await tx(A, decide(wish.id, 'APPROVED'));
  assert.deepEqual(await entriesOf(day), ['in 07:00', 'out 14:00']);

  const fixed = await amend(day, {
    kind: 'CORRECT',
    event_id: arrived.id,
    ...entry('CHECK_IN', '08:00'),
    ...APPROVED,
  });
  assert.deepEqual(await entriesOf(day), ['in 08:00', 'out 14:00']);
  await assert.rejects(
    amend(day, { kind: 'VOID', event_id: arrived.id, ...APPROVED }),
    { constraint: 'attendance_amendments_one_per_event' },
    'the event is already corrected',
  );
  // The day would start with a check-out.
  const breaks = violates('attendance_alternation_check');
  await assert.rejects(amend(day, { kind: 'VOID', replaces_id: fixed.id, ...APPROVED }), breaks);
  await assert.rejects(
    amend(day, { kind: 'ADD', ...entry('CHECK_IN', '09:00'), ...APPROVED }),
    breaks,
  );
  await amend(day, {
    kind: 'CORRECT',
    replaces_id: fixed.id,
    ...entry('CHECK_IN', '07:30'),
    ...APPROVED,
  });
  await amend(day, { kind: 'VOID', replaces_id: wish.id, ...APPROVED });
  assert.deepEqual(await entriesOf(day), ['in 07:30']);

  const decided = violates('attendance_amendments_immutable');
  await assert.rejects(tx(A, decide(wish.id, 'REJECTED')), decided);
  const open = await amend(day, { kind: 'ADD', ...entry('CHECK_OUT', '15:00') });
  await assert.rejects(
    tx(A, [`UPDATE attendance_amendments SET reason = 'x' WHERE id = $1`, [open.id]]),
    decided,
  );
  await assert.rejects(
    tx(A, [`DELETE FROM attendance_amendments WHERE id = $1`, [open.id]]),
    decided,
  );
  await assert.rejects(
    amend(day, { kind: 'VOID', event_id: arrived.id, reason: '  ' }),
    violates('attendance_amendments_reason_check'),
  );
});

test('API Contract §5.3 — an event that waits is decided once', async () => {
  const day = await newDay();
  const arrived = await put(day, 'CHECK_IN', '07:00');
  const waits = await put(day, 'CHECK_OUT', '14:00', WAITING);
  const review = (eventId, over = {}) =>
    amend(day, {
      kind: 'REVIEW',
      event_id: eventId,
      direction: 'CHECK_OUT',
      occurred_at: at('14:00'),
      presented_person: 'Aunt',
      ...APPROVED,
      ...over,
    });
  const wrongKind = violates('attendance_amendments_event_check');
  await assert.rejects(review(arrived.id), wrongKind);
  await assert.rejects(amend(day, { kind: 'VOID', event_id: waits.id }), wrongKind);
  await review(waits.id);
  assert.deepEqual(await entriesOf(day), ['in 07:00', 'out 14:00']);
  await assert.rejects(review(waits.id), { code: '23505' });

  const refusedOne = await put(day, 'CHECK_OUT', '15:00', WAITING);
  const nothing = { direction: null, occurred_at: null, presented_person: null };
  await review(refusedOne.id, { ...nothing, status: 'REJECTED' });
  assert.equal((await entriesOf(day)).length, 2);
});

test('AC4 — nothing here can point at a row of another tenant, even with RLS bypassed', async () => {
  const mine = await newDay();
  const theirs = await newDay(B);
  const theirEvent = await put(theirs, 'CHECK_IN', '07:00');
  const rows = [
    ['attendance_days', { child_id: theirs.child_id, branch_id: mine.branch_id }],
    ['attendance_days', { child_id: mine.child_id, branch_id: theirs.branch_id }],
    ['attendance_events', { ...event(mine, 'CHECK_IN', '07:00'), attendance_day_id: theirs.id }],
    ['attendance_events', { ...event(mine, 'CHECK_IN', '07:00'), child_id: theirs.child_id }],
    ['attendance_events', { ...event(mine, 'CHECK_IN', '07:00'), recorded_by: ids[B].user }],
    ['attendance_events', { ...event(mine, 'CHECK_IN', '07:00'), submitted_by: ids[B].user }],
    [
      'attendance_events',
      { ...event(mine, 'CHECK_OUT', '07:00', WAITING), pickup_person_id: ids[B].pickup },
    ],
    [
      'attendance_amendments',
      { attendance_day_id: mine.id, kind: 'VOID', event_id: theirEvent.id },
    ],
  ];
  await withClient(db.urls.super(), async (c) => {
    for (const [table, row] of rows) {
      const defaults = {
        attendance_days: { date: '2026-09-02' },
        attendance_events: {},
        attendance_amendments: { reason: 'x', requested_by: ids[A].user },
      }[table];
      await assert.rejects(
        c.query(...insert(table, { tenant_id: A, ...defaults, ...row })),
        { code: '23503' },
        `${table} ${JSON.stringify(row)}`,
      );
    }
  });
});

test('the job that closes days sees which tenants have an open one, and no more', async () => {
  const { rows } = await withClient(db.urls.api, (c) =>
    c.query('SELECT attendance_open_tenants() AS id'),
  );
  assert.deepEqual(rows.map(({ id }) => id).sort(), [A, B].sort());
});
