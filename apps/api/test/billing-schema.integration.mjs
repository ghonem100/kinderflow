/**
 * KF-S6-BILL-002 — M-006 against a real database. NEEDS POSTGRESQL.
 *
 * Row isolation is probed per table by the isolation harness. This suite covers what the
 * database holds itself: BR-08, BR-09, the numbers and the projection of a balance.
 *
 * Run: pnpm --filter @kf/api test:schema
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { scratchDatabase, withClient } from './isolation/db.mjs';

const db = scratchDatabase('kf_billing_schema');
const A = randomUUID();
const ids = Object.fromEntries(
  ['branch', 'child', 'guardian', 'staff', 'plan'].map((it) => [it, randomUUID()]),
);
const violates = (constraint) => ({ constraint });
const begin = async (c) => {
  await c.query('BEGIN');
  await c.query(`SELECT set_config('app.tenant_id', $1, true)`, [A]);
};
const tx = (...statements) =>
  withClient(db.urls.api, async (c) => {
    await begin(c);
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
const make = (table, row) => insert(table, { id: randomUUID(), tenant_id: A, ...row });
const add = async (table, row) => (await tx(make(table, row)))[0];
const update = (table, { id }, assignments) => [
  `UPDATE ${table} SET ${assignments} WHERE id = $1 RETURNING *`,
  [id],
];
const set = async (...change) => (await tx(update(...change)))[0];
const remove = (table, { id }) => tx([`DELETE FROM ${table} WHERE id = $1`, [id]]);

const months = (function* () {
  for (let i = 0; ; i += 1)
    yield `20${30 + Math.floor(i / 12)}-${`${(i % 12) + 1}`.padStart(2, '0')}`;
})();
const NEXT = (table) => `(SELECT coalesce(max(sequence), 0) + 1 FROM ${table})`;
const ISSUE = `status = 'ISSUED', sequence = ${NEXT('invoices')},
  number = 'INV-' || ${NEXT('invoices')}, issued_at = now(), issued_by = '${ids.staff}',
  due_date = current_date + 7`;

const draftOf = (lines, over = {}) => {
  const sum = (...types) =>
    lines.filter(([type]) => types.includes(type)).reduce((all, [, amount]) => all + amount, 0);
  const id = randomUUID();
  const [subtotal, discount, adjustment] = [sum('TUITION'), -sum('DISCOUNT'), sum('ADJUSTMENT')];
  return {
    id,
    statements: [
      make('invoices', {
        id,
        child_id: ids.child,
        branch_id: ids.branch,
        cycle: months.next().value,
        period_from: '2026-07-01',
        period_to: '2026-07-31',
        currency: 'EGP',
        subtotal_minor: subtotal,
        discount_minor: discount,
        adjustment_minor: adjustment,
        total_minor: subtotal - discount + adjustment,
        ...over,
      }),
      ...lines.map(([type, amount], i) =>
        make('invoice_lines', {
          invoice_id: id,
          position: i + 1,
          type,
          description_ar: 'x',
          description_en: 'x',
          amount_minor: amount,
          ...(type === 'ADJUSTMENT' ? { reason: 'x' } : { snapshot: '{}' }),
        }),
      ),
    ],
  };
};
const draft = async (...args) => {
  const it = draftOf(...args);
  await tx(...it.statements);
  return it;
};
const issued = async (total) => {
  const it = await draft([['TUITION', total]]);
  await set('invoices', it, ISSUE);
  return it;
};
const read = async ({ id }) => {
  const [it] = await tx([`SELECT * FROM invoices WHERE id = $1`, [id]]);
  return [it.status, it.paid_minor, it.credited_minor, it.balance_minor];
};
const paymentOf = (amount, over = {}) => {
  const [text, values] = make('payments', {
    number: `REC-${randomUUID().slice(0, 8)}`,
    guardian_id: ids.guardian,
    currency: 'EGP',
    amount_minor: amount,
    method: 'CASH',
    received_at: new Date(),
    recorded_by: ids.staff,
    request_key: randomUUID(),
    ...over,
  });
  return [
    text.replace('(id,', '(sequence, id,').replace('($1', `(${NEXT('payments')}, $1`),
    values,
  ];
};
const pay = async (...args) => (await tx(paymentOf(...args)))[0];
const cover = (payment, invoice, amount, initial = false) =>
  make('payment_allocations', {
    payment_id: payment.id,
    invoice_id: invoice.id,
    amount_minor: amount,
    initial,
  });
const reversalOf = ({ id, amount_minor: amount }) =>
  paymentOf(-amount, { reverses_id: id, reason: 'x' });
const creditNote = (invoice, amount) =>
  add('credit_notes', {
    invoice_id: invoice.id,
    currency: 'EGP',
    amount_minor: amount,
    reason: 'x',
    created_by: ids.staff,
    request_key: randomUUID(),
  });
const APPROVE = `status = 'APPROVED', decided_at = now(), decided_by = '${ids.staff}',
  sequence = ${NEXT('credit_notes')}, number = 'CN-' || ${NEXT('credit_notes')}`;

before(async () => {
  await db.create();
  db.migrateAndSeed();
  const name = { name_ar: 'ح', name_en: 'N' };
  await tx(
    insert('organizations', { id: A, slug: 'a', ...name }),
    make('branches', {
      id: ids.branch,
      ...name,
      timezone: 'Africa/Cairo',
      closing_time: '16:00',
    }),
    make('users', { id: ids.staff, email: 's@example.test', full_name: 'M' }),
    make('children', {
      id: ids.child,
      branch_id: ids.branch,
      ...name,
      date_of_birth: '2024-03-01',
    }),
    make('guardians', { id: ids.guardian, full_name: 'G', phone: '+201001234567' }),
    make('fee_plans', { id: ids.plan, ...name, currency: 'EGP' }),
  );
});
after(() => db.drop());

test('AC3 — a child has one plan at a time', async () => {
  const assign = (starts_on, ends_on = null) =>
    add('fee_assignments', { child_id: ids.child, fee_plan_id: ids.plan, starts_on, ends_on });
  await assign('2026-01-01', '2026-03-31');
  const open = await assign('2026-04-01');
  await assert.rejects(assign('2026-06-01'), violates('fee_assignments_open_key'));
  const overlap = violates('fee_assignments_overlap');
  await assert.rejects(assign('2026-03-31', '2026-03-31'), overlap);
  await assert.rejects(set('fee_assignments', open, `starts_on = '2026-02-01'`), overlap);
  await assert.rejects(assign('2025-02-02', '2025-02-01'), violates('fee_assignments_days_check'));
  await set('fee_assignments', open, `ends_on = '2026-04-30'`);
  await assign('2026-05-01');
});

test('a draft is one for a child and a cycle, and starts without a number', async () => {
  const it = draftOf([['TUITION', 100]], { cycle: '2029-01' });
  await tx(...it.statements);
  assert.deepEqual(await read(it), ['DRAFT', 0, 0, 100]);
  await assert.rejects(
    draft([['TUITION', 100]], { cycle: '2029-01' }),
    violates('invoices_child_cycle_key'),
  );
  await tx([`DELETE FROM invoice_lines WHERE invoice_id = $1`, [it.id]]);
  await remove('invoices', it);
  await assert.rejects(
    tx(draftOf([], { status: 'ISSUED' }).statements[0]),
    violates('invoices_issued_check'),
  );
});

test('an invoice is issued only when its lines sum to it, and by an approved discount', async () => {
  const wrong = await draft([['TUITION', 100]], { subtotal_minor: 90, total_minor: 90 });
  await assert.rejects(set('invoices', wrong, ISSUE), violates('invoices_lines_check'));
  await assert.rejects(set('invoices', wrong, 'total_minor = 1'), violates('invoices_total_check'));
  const generous = await draft([
    ['TUITION', 100],
    ['DISCOUNT', -10],
    ['ADJUSTMENT', -20],
  ]);
  await assert.rejects(
    set('invoices', generous, ISSUE),
    violates('invoices_discount_approval_check'),
  );
  await set(
    'invoices',
    generous,
    `discount_approved_at = now(), discount_approved_by = '${ids.staff}'`,
  );
  await set('invoices', generous, ISSUE);
  assert.deepEqual(await read(generous), ['ISSUED', 0, 0, 70]);
  const extra = await draft([
    ['TUITION', 100],
    ['ADJUSTMENT', 20],
  ]);
  assert.equal((await set('invoices', extra, ISSUE)).status, 'ISSUED');
});

test('BR-06 — an amount by hand needs a reason', async () => {
  const it = await draft([['TUITION', 100]]);
  const line = { invoice_id: it.id, position: 9, description_ar: 'x', description_en: 'x' };
  const refused = violates('invoice_lines_reason_check');
  for (const reason of [null, ' '])
    await assert.rejects(
      add('invoice_lines', { ...line, type: 'ADJUSTMENT', amount_minor: 5, reason }),
      refused,
    );
});

test('BR-08 — an issued invoice and its lines never change', async () => {
  const it = await issued(100);
  const refused = violates('invoices_immutable');
  for (const change of [
    `total_minor = 50, subtotal_minor = 50`,
    `due_date = due_date + 1`,
    `number = 'x'`,
    `status = 'DRAFT', number = NULL, sequence = NULL, issued_at = NULL, issued_by = NULL, due_date = NULL`,
    `cycle = '2028-01'`,
    `flags = '{prorated}'`,
    `version = version + 1`,
  ])
    await assert.rejects(set('invoices', it, change), refused, change);
  await assert.rejects(remove('invoices', it), (error) =>
    ['invoices_immutable', 'invoice_lines_tenant_id_invoice_id_fkey'].includes(error.constraint),
  );
  const line = { invoice_id: it.id, position: 2, type: 'TUITION', snapshot: '{}' };
  const words = { description_ar: 'x', description_en: 'x' };
  const locked = violates('invoice_lines_immutable');
  await assert.rejects(add('invoice_lines', { ...line, ...words, amount_minor: 0 }), locked);
  for (const verb of ['UPDATE invoice_lines SET amount_minor = 1', 'DELETE FROM invoice_lines'])
    await assert.rejects(tx([`${verb} WHERE invoice_id = $1`, [it.id]]), locked);
  // What somebody writes into the projection is not what it says.
  await set('invoices', it, `paid_minor = 100, status = 'PAID'`);
  assert.deepEqual(await read(it), ['ISSUED', 0, 0, 100]);
});

test('numbers have no gaps', async () => {
  const it = await draft([['TUITION', 1]]);
  await assert.rejects(
    set('invoices', it, ISSUE.replaceAll('+ 1 FROM', '+ 2 FROM')),
    violates('invoices_sequence_check'),
  );
  const [text, values] = paymentOf(1);
  await assert.rejects(
    tx([text.replace('+ 1 FROM', '+ 2 FROM'), values]),
    violates('payments_sequence_check'),
  );
});

test('AC1 — a payment covers no more than its amount, nor than what is open', async () => {
  const [one, two] = [await issued(100), await issued(100)];
  const payment = await pay(120);
  await tx(cover(payment, one, 90, true));
  const tooMuch = violates('payment_allocations_payment_check');
  await assert.rejects(tx(cover(payment, two, 31, true)), tooMuch);
  await assert.rejects(tx(cover(payment, one, 11)), violates('invoices_balance_check'));
  await assert.rejects(
    tx(cover(payment, one, 5, true)),
    violates('payment_allocations_initial_key'),
  );
  await assert.rejects(tx(cover(payment, one, -91)), tooMuch);
  await assert.rejects(
    tx(cover(payment, await draft([['TUITION', 5]]), 5)),
    violates('payment_allocations_invoice_check'),
  );
  await tx(cover(payment, two, 30, true));
  assert.deepEqual(await read(two), ['PARTIALLY_PAID', 30, 0, 70]);
});

test('AC2 — the balance follows the ledger', async () => {
  const it = await issued(100);
  const payment = await pay(200);
  await tx(cover(payment, it, 40, true));
  assert.deepEqual(await read(it), ['PARTIALLY_PAID', 40, 0, 60]);
  await tx(cover(payment, it, 60));
  assert.deepEqual(await read(it), ['PAID', 100, 0, 0]);
  await tx(cover(payment, it, -100));
  assert.deepEqual(await read(it), ['ISSUED', 0, 0, 100]);
  await set('invoices', it, 'overdue_since = now()');
  await tx(cover(payment, it, 10));
  assert.deepEqual(await read(it), ['OVERDUE', 10, 0, 90]);
  await assert.rejects(set('invoices', it, 'overdue_since = NULL'), violates('invoices_immutable'));
});

test('two payments at once never cover more than what is open', async () => {
  const it = await issued(100);
  const [one, two] = [await pay(80), await pay(80)];
  const results = await Promise.allSettled([one, two].map((p) => tx(cover(p, it, 80, true))));
  assert.deepEqual(results.map((r) => r.status).sort(), ['fulfilled', 'rejected']);
  assert.deepEqual(await read(it), ['PARTIALLY_PAID', 80, 0, 20]);
});

test('the same credit is never spent twice at once', async () => {
  const [one, two] = [await issued(80), await issued(80)];
  const payment = await pay(100);
  const results = await Promise.allSettled([one, two].map((i) => tx(cover(payment, i, 80))));
  assert.deepEqual(results.map((r) => r.status).sort(), ['fulfilled', 'rejected']);
});

test('BR-09 — a payment never changes, and a reversal takes back all of it', async () => {
  const it = await issued(100);
  const payment = await pay(100);
  await tx(cover(payment, it, 100, true));
  await assert.rejects(set('payments', payment, `reference = 'x'`), violates('payments_immutable'));
  await assert.rejects(
    tx([`DELETE FROM payment_allocations WHERE payment_id = $1`, [payment.id]]),
    violates('payment_allocations_immutable'),
  );
  const refused = violates('payments_reversal_check');
  await assert.rejects(tx(reversalOf(payment)), refused);
  await assert.rejects(
    tx(cover(payment, it, -100), reversalOf({ ...payment, amount_minor: 99 })),
    refused,
  );
  await assert.rejects(pay(-5), violates('payments_amount_check'));
  await tx(cover(payment, it, -100), reversalOf(payment));
  assert.deepEqual(await read(it), ['ISSUED', 0, 0, 100]);
  await assert.rejects(tx(cover(payment, it, 1)), violates('payment_allocations_payment_check'));
  await assert.rejects(tx(reversalOf(payment)), violates('payments_tenant_id_reverses_id_key'));
});

test('a credit note counts from its approval, and is decided once', async () => {
  const it = await issued(100);
  const note = await creditNote(it, 30);
  assert.deepEqual(await read(it), ['ISSUED', 0, 0, 100]);
  await set('credit_notes', note, APPROVE);
  assert.deepEqual(await read(it), ['PARTIALLY_PAID', 0, 30, 70]);
  await assert.rejects(
    set('credit_notes', note, `amount_minor = 5`),
    violates('credit_notes_immutable'),
  );
  const large = await creditNote(it, 71);
  await assert.rejects(set('credit_notes', large, APPROVE), violates('invoices_balance_check'));
  const refusal = `status = 'REJECTED', decided_at = now(), decided_by = '${ids.staff}'`;
  await assert.rejects(set('credit_notes', large, refusal), violates('credit_notes_decided_check'));
  await set('credit_notes', large, `${refusal}, decision_note = 'x'`);
  await set('credit_notes', await creditNote(it, 70), APPROVE);
  assert.deepEqual(await read(it), ['CREDIT_ADJUSTED', 0, 100, 0]);
});
