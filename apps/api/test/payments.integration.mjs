/**
 * KF-S6-PAY-001 to -007 and KF-S6-QA-002 — payments, credit, credit notes and balances,
 * also with many at once. NEEDS POSTGRESQL AND REDIS.
 *
 * Run: pnpm --filter @kf/api test:auth
 */
import { randomUUID } from 'node:crypto';
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';

import { OPERATIONS } from '@kf/contracts';

import { Ledger } from '../dist/modules/billing/application/ledger.js';
import { PaymentsService } from '../dist/modules/billing/application/payments.service.js';
import { CommunicationWorkerModule } from '../dist/modules/communication/index.js';
import { runWithAuditContext } from '../dist/shared-kernel/audit/audit-context.js';
import { Access } from '../dist/shared-kernel/auth/access.js';
import { PrismaService } from '../dist/shared-kernel/database/prisma.service.js';
import { OutboxWorkerModule } from '../dist/shared-kernel/outbox/outbox.module.js';
import { authHarness } from './support/auth-harness.mjs';
import { nurseryKit, ok, refused } from './support/nursery.mjs';

const kf = authHarness();
const { nursery, eventsOf } = nurseryKit(kf);
before(() => kf.start([CommunicationWorkerModule, OutboxWorkerModule]));
after(() => kf.stop());
beforeEach(() => kf.clearRateLimits());

/** As after a restart of Redis. */
const forget = async () => kf.redis.del(await kf.redis.keys('kf:idempotency:*'));
const key = () => ({ 'idempotency-key': randomUUID() });

/** A nursery with a child and its guardian, and a way to give them issued invoices. */
async function family() {
  const kit = await nursery();
  const owner = await kit.as('OWNER');
  const accountant = await kit.as('ACCOUNTANT');
  const child = await kit.admit();
  const [{ guardian }] = await kit.guardiansOf(child.id);
  let made = 0;
  /** `due` days from now. Straight into the tables: how it is made is tested elsewhere. */
  const invoice = async (minor, { due = 7, of = child } = {}) => {
    made += 1;
    const [row] = await kf.sql(
      `INSERT INTO invoices (tenant_id, child_id, branch_id, cycle, period_from, period_to,
                             currency, subtotal_minor, total_minor, updated_at)
       VALUES ($1, $2, $3, $4, '2026-06-01', '2026-06-30', 'EGP', $5, $5, now()) RETURNING id`,
      [kit.id, of.id, kit.branch, `20${10 + made}-06`, minor],
    );
    await kf.sql(
      `INSERT INTO invoice_lines (tenant_id, invoice_id, position, type, description_ar,
                                  description_en, amount_minor, snapshot, updated_at)
       VALUES ($1, $2, 1, 'TUITION', 'x', 'x', $3, '{}', now())`,
      [kit.id, row.id, minor],
    );
    await kf.sql(
      `UPDATE invoices SET status = 'ISSUED', number = 'INV-' || $2::int, sequence = $2::int,
              issued_at = now() - interval '30 days', issued_by = $3, due_date = current_date + $4::int
        WHERE id = $1`,
      [row.id, made, owner.user.id, due],
    );
    return row.id;
  };
  const pay = (minor, more = {}, headers = key(), person = accountant) =>
    person.post(
      '/payments',
      {
        guardian_id: guardian.id,
        amount_minor: minor,
        currency: 'EGP',
        method: 'CASH',
        received_at: new Date().toISOString(),
        ...more,
      },
      undefined,
      headers,
    );
  const balance = async (person = accountant) =>
    ok(await person.get(`/guardians/${guardian.id}/balance`));
  const open = async () => (await balance()).open_invoices.map((it) => [it.id, it.balance_minor]);
  const reverse = (payment, headers = key(), person = accountant) =>
    person.post(`/payments/${payment.id}/reverse`, { reason: 'wrong family' }, undefined, headers);
  const applyCredit = (body = {}) =>
    accountant.post(`/guardians/${guardian.id}/apply-credit`, body, undefined, key());
  const note = (invoiceId, minor, more = {}) =>
    accountant.post(
      '/credit-notes',
      { invoice_id: invoiceId, amount_minor: minor, reason: 'two weeks closed', ...more },
      undefined,
      key(),
    );
  return {
    ...kit,
    owner,
    accountant,
    child,
    guardian,
    invoice,
    pay,
    balance,
    open,
    reverse,
    applyCredit,
    note,
  };
}

/** The sums that must hold whatever happened. */
async function reconcile(kit) {
  const [sums] = await kf.sql(
    `SELECT (SELECT coalesce(sum(amount_minor), 0) FROM payments WHERE tenant_id = $1)::int AS paid,
            (SELECT coalesce(sum(amount_minor), 0) FROM payment_allocations
              WHERE tenant_id = $1)::int AS used,
            (SELECT coalesce(sum(total_minor), 0) FROM invoices
              WHERE tenant_id = $1 AND status <> 'DRAFT')::int AS asked,
            (SELECT coalesce(sum(amount_minor), 0) FROM credit_notes
              WHERE tenant_id = $1 AND status = 'APPROVED')::int AS credited,
            (SELECT count(*) FROM invoices
              WHERE tenant_id = $1 AND (balance_minor < 0
                 OR balance_minor <> total_minor - paid_minor - credited_minor))::int AS wrong`,
    [kit.id],
  );
  const now = await kit.balance();
  assert.equal(sums.wrong, 0);
  assert.equal(now.credit_minor, sums.paid - sums.used, 'credit');
  assert.equal(now.owed_minor, sums.asked - sums.used - sums.credited, 'owed');
  const { balance_minor: left, owed_minor: owed, credit_minor: credit } = now;
  assert.equal(left, owed - credit);
  return now;
}

test('PAY-001 — a payment settles the oldest invoice first, once for each request', async () => {
  const kit = await family();
  const later = await kit.invoice(100_000, { due: 9 });
  const first = await kit.invoice(100_000, { due: 2 });
  const headers = key();
  const request = { reference: 'T-1', received_at: '2026-06-01T10:00:00.000Z' };
  const paid = ok(await kit.pay(150_000, request, headers), 201);
  assert.match(paid.number, /^REC-20\d\d-000001$/);
  assert.deepEqual(
    paid.allocations.map((it) => [it.invoice_id, it.amount_minor]),
    [
      [first, 100_000],
      [later, 50_000],
    ],
  );
  assert.deepEqual([paid.unallocated_minor, paid.recorded_by.id], [0, kit.accountant.user.id]);

  // AC1. Also when Redis no longer knows the request.
  assert.equal(ok(await kit.pay(150_000, request, headers), 201).id, paid.id);
  await forget();
  assert.equal(ok(await kit.pay(150_000, request, headers), 201).id, paid.id);
  refused(await kit.pay(1, request, headers), 409, 'DUPLICATE_RESOURCE');
  assert.equal((await kf.sql('SELECT 1 FROM payments WHERE tenant_id = $1', [kit.id])).length, 1);
  assert.deepEqual(await kit.open(), [[later, 50_000]]);
  assert.equal((await kf.auditRows(kit.id, 'SEC-FIN-002')).length, 1);
  await reconcile(kit);
});

test('PAY-001 — what is chosen by hand is held to what is open', async () => {
  const kit = await family();
  const [a, b] = [await kit.invoice(100), await kit.invoice(200)];
  const part = (invoice_id, amount_minor) => ({ invoice_id, amount_minor });
  const paid = ok(await kit.pay(250, { allocations: [part(b, 200)] }), 201);
  assert.equal(paid.unallocated_minor, 50);
  const pointer = '/allocations/0/amount_minor';
  const more = await kit.pay(500, { allocations: [part(a, 101)] });
  refused(more, 422, 'ALLOCATION_EXCEEDS_BALANCE', pointer);
  const settled = await kit.pay(500, { allocations: [part(b, 1)] });
  refused(settled, 422, 'ALLOCATION_EXCEEDS_BALANCE', pointer);
  const over = await kit.pay(50, { allocations: [part(a, 100)] });
  refused(over, 422, 'VALIDATION_FAILED', '/allocations');
  refused(await kit.pay(5, { allocations: [part(randomUUID(), 1)] }), 404);
  refused(await kit.pay(5, { currency: 'USD' }), 422, 'VALIDATION_FAILED', '/currency');
  const tomorrow = new Date(Date.now() + 86_400_000).toISOString();
  refused(await kit.pay(5, { received_at: tomorrow }), 422, 'VALIDATION_FAILED', '/received_at');

  // An invoice of another family is not this guardian's to pay.
  const other = await kit.admit({
    guardians: [
      {
        profile: { full_name: 'Hana', phone: '+201001234568' },
        relationship: 'MOTHER',
        is_primary: true,
      },
    ],
  });
  const theirs = await kit.invoice(100, { of: other });
  refused(await kit.pay(100, { allocations: [part(theirs, 100)] }), 404);
  ok(await kit.pay(100), 201);
  const nothing = await kit.pay(100);
  refused(nothing, 422, 'VALIDATION_FAILED', '/guardian_id');
  assert.equal(nothing.body.errors[0].code, 'no_open_invoice');
});

test('PAY-001 — no route changes or removes a payment, and the database would refuse', async () => {
  const routes = Object.values(OPERATIONS).filter(({ path }) => /^\/payments/.test(path));
  assert.ok(routes.length >= 4);
  assert.ok(routes.every(({ method }) => ['get', 'post'].includes(method.toLowerCase())));
  const kit = await family();
  await kit.invoice(100);
  const { id } = ok(await kit.pay(100), 201);
  await assert.rejects(kf.sql('UPDATE payments SET amount_minor = 1 WHERE id = $1', [id]));
  await assert.rejects(kf.sql('DELETE FROM payments WHERE id = $1', [id]));
});

test('PAY-003 — 1500 for 1000 leaves 500, which pays a later invoice', async () => {
  const kit = await family();
  await kit.invoice(100_000);
  ok(await kit.pay(150_000), 201);
  assert.equal((await reconcile(kit)).credit_minor, 50_000);
  const none = await kit.applyCredit();
  refused(none, 422, 'VALIDATION_FAILED');
  assert.equal(none.body.errors[0].code, 'no_open_invoice');

  const next = await kit.invoice(80_000);
  assert.equal((await reconcile(kit)).balance_minor, 30_000);
  const tooMuch = await kit.applyCredit({
    allocations: [{ invoice_id: next, amount_minor: 50_001 }],
  });
  refused(tooMuch, 422, 'VALIDATION_FAILED', '/allocations');
  assert.equal(tooMuch.body.errors[0].code, 'not_enough_credit');
  const now = ok(await kit.applyCredit());
  assert.deepEqual([now.credit_minor, now.owed_minor], [0, 30_000]);
  refused(await kit.applyCredit(), 422, 'VALIDATION_FAILED');
  await reconcile(kit);
});

test('PAY-004 — a credit note counts when the owner approves it', async () => {
  const kit = await family();
  const parent = await kit.parentOf(kit.child.id);
  const id = await kit.invoice(100_000);
  ok(await kit.pay(100_000), 201);
  refused(await kit.note(id, 1, { reason: ' ' }), 422, 'VALIDATION_FAILED', '/reason');
  refused(await kit.note(id, 100_001), 422, 'VALIDATION_FAILED', '/amount_minor');
  refused(await kit.note(randomUUID(), 1), 404);
  const asked = ok(await kit.note(id, 30_000), 201);
  assert.deepEqual([asked.status, asked.number], ['PENDING', null]);
  assert.equal((await reconcile(kit)).credit_minor, 0);
  assert.deepEqual(ok(await parent.get(`/invoices/${id}`)).credit_notes, []);

  const approve = ({ id: noteId }, person = kit.owner) =>
    person.post(`/credit-notes/${noteId}/approve`);
  refused(await approve(asked, kit.accountant), 403);
  const approved = ok(await approve(asked));
  assert.match(approved.number, /^CN-20\d\d-000001$/);
  refused(await approve(asked), 409, 'STATE_TRANSITION_INVALID');
  const invoice = ok(await kit.accountant.get(`/invoices/${id}`));
  assert.deepEqual(
    [invoice.total_minor, invoice.paid_minor, invoice.credited_minor, invoice.status],
    [100_000, 70_000, 30_000, 'CREDIT_ADJUSTED'],
  );
  assert.equal((await reconcile(kit)).credit_minor, 30_000, 'what was paid is free again');
  const [seen] = ok(await parent.get(`/invoices/${id}`)).credit_notes;
  assert.deepEqual([seen.amount_minor, seen.created_by, seen.decided_by], [30_000, null, null]);

  const refusedNote = ok(await kit.note(id, 70_000), 201);
  const rejected = ok(
    await kit.owner.post(`/credit-notes/${refusedNote.id}/reject`, { note: 'no' }),
  );
  assert.deepEqual([rejected.status, rejected.decision_note], ['REJECTED', 'no']);
  assert.equal((await kf.auditRows(kit.id, 'SEC-FIN-002')).length, 5);
  assert.equal((await eventsOf(kit.id, 'CreditIssued')).length, 1);
  const list = async (query = '', person = kit.owner) =>
    ok(await person.get(`/credit-notes${query}`)).map((it) => it.id);
  assert.deepEqual(await list(), [refusedNote.id, asked.id]);
  assert.deepEqual(await list('?filter[status]=APPROVED'), [asked.id]);
  assert.deepEqual(await list(`?filter[invoice_id]=${randomUUID()}`), []);
  assert.deepEqual(await list('', parent), []);
});

test('PAY-004 — two notes that together are too much', async () => {
  const kit = await family();
  const id = await kit.invoice(100);
  const notes = [ok(await kit.note(id, 60), 201), ok(await kit.note(id, 60), 201)];
  const results = await Promise.all(
    notes.map((it) => kit.owner.post(`/credit-notes/${it.id}/approve`)),
  );
  assert.deepEqual(results.map(({ status }) => status).sort(), [200, 422]);
  assert.equal((await reconcile(kit)).owed_minor, 40);
});

test('PAY-007 — a counter-entry takes a payment back, and both stay', async () => {
  const kit = await family();
  const id = await kit.invoice(100, { due: -3 });
  const payment = ok(await kit.pay(150), 201);
  const desk = await kit.as('RECEPTIONIST', { branchId: kit.branch });
  refused(await kit.reverse(payment, key(), desk), 403, 'SCOPE_DENIED');
  const headers = key();
  const counter = ok(await kit.reverse(payment, headers), 201);
  assert.deepEqual(
    [counter.amount_minor, counter.reverses.id, counter.reason, counter.unallocated_minor],
    [-150, payment.id, 'wrong family', 0],
  );
  assert.equal(ok(await kit.reverse(payment, headers), 201).id, counter.id);
  refused(await kit.reverse(payment), 409, 'STATE_TRANSITION_INVALID');
  refused(await kit.reverse(counter), 409, 'STATE_TRANSITION_INVALID');
  const original = ok(await kit.accountant.get(`/payments/${payment.id}`));
  assert.deepEqual(
    [original.amount_minor, original.allocations, original.reversed_by.id],
    [150, [], counter.id],
  );
  const now = await reconcile(kit);
  assert.deepEqual([now.owed_minor, now.overdue_minor, now.credit_minor], [100, 100, 0]);
  assert.deepEqual(await kit.open(), [[id, 100]]);
  assert.equal((await eventsOf(kit.id, 'PaymentRecorded')).length, 1);
});

test('PAY-005, PAY-006 — a parent sees their balance and their receipts', async () => {
  const kit = await family();
  const parent = await kit.parentOf(kit.child.id);
  const id = await kit.invoice(100, { due: -1 });
  const payment = ok(await kit.pay(40), 201);
  const res = await parent.get('/me/balance');
  assert.equal(res.headers.get('cache-control'), 'private, no-store');
  const mine = ok(res);
  assert.deepEqual(
    [mine.owed_minor, mine.overdue_minor, mine.guardian.id],
    [60, 60, kit.guardian.id],
  );
  assert.deepEqual(ok(await parent.get(`/guardians/${kit.guardian.id}/balance`)), mine);
  refused(await kit.accountant.get('/me/balance'), 404);

  const receipt = ok(await parent.get(`/payments/${payment.id}`));
  assert.deepEqual([receipt.number, receipt.recorded_by], [payment.number, null]);
  assert.equal(receipt.allocations[0].invoice_id, id);
  assert.equal(ok(await parent.get('/payments')).length, 1);
  const [covers] = ok(await parent.get(`/invoices/${id}`)).payments;
  assert.equal(covers.payment_id, payment.id);

  // The other guardian owes the same invoice, and does not see who paid what.
  const [father] = await kf.sql(
    `INSERT INTO guardians (tenant_id, full_name, phone, updated_at)
     VALUES ($1, 'Father', '+201009999999', now()) RETURNING id`,
    [kit.id],
  );
  await kf.sql(
    `INSERT INTO child_guardians (tenant_id, child_id, guardian_id, relationship, updated_at)
     VALUES ($1, $2, $3, 'FATHER', now())`,
    [kit.id, kit.child.id, father.id],
  );
  const user = await kf.user({ tenantId: kit.id, role: 'PARENT' });
  await kf.sql('UPDATE guardians SET user_id = $2 WHERE id = $1', [father.id, user.id]);
  const other = await kit.client(user);
  assert.equal(ok(await other.get('/me/balance')).owed_minor, 60);
  assert.deepEqual(ok(await other.get('/payments')), []);
  refused(await other.get(`/payments/${payment.id}`), 404);
  refused(await other.get(`/guardians/${kit.guardian.id}/balance`), 404);
  const [hidden] = ok(await other.get(`/invoices/${id}`)).payments;
  assert.deepEqual(hidden, {
    payment_id: null,
    number: null,
    received_at: null,
    amount_minor: 40,
  });
  let told;
  for (let i = 0; i < 100 && !told; i++) {
    told = ok(await parent.get('/notifications')).find((it) => it.type === 'PaymentRecorded');
    if (!told) await delay(100);
  }
  assert.equal(told.data.payment_id, payment.id);
  assert.ok(!ok(await other.get('/notifications')).some((it) => it.type === 'PaymentRecorded'));
});

test('the reception takes cash, for the families of its branch', async () => {
  const kit = await family();
  await kit.invoice(1000);
  const desk = await kit.as('RECEPTIONIST', { branchId: kit.branch });
  const elsewhere = await kit.as('RECEPTIONIST', { branchId: await kf.branch(kit.id) });
  const transfer = ok(await kit.pay(100, { method: 'BANK_TRANSFER' }), 201);
  const byDesk = (more, person = desk) => kit.pay(100, more, key(), person);
  refused(await byDesk({ method: 'CHEQUE' }), 422, 'VALIDATION_FAILED', '/method');
  refused(await byDesk({}, elsewhere), 404);
  const cash = ok(await byDesk({}), 201);
  const list = async (person, query = '') =>
    ok(await person.get(`/payments${query}`)).map(({ id }) => id);
  assert.deepEqual(await list(desk), [cash.id]);
  refused(await desk.get(`/payments/${transfer.id}`), 404);
  assert.deepEqual(await list(kit.manager), [cash.id, transfer.id]);
  assert.deepEqual(await list(elsewhere), []);
  assert.equal((await kit.balance(desk)).owed_minor, 800);
  refused(await elsewhere.get(`/guardians/${kit.guardian.id}/balance`), 404);

  assert.deepEqual(await list(kit.owner, '?filter[method]=CASH'), [cash.id]);
  assert.deepEqual(await list(kit.owner, `?filter[guardian_id]=${randomUUID()}`), []);
  assert.deepEqual(await list(kit.owner, '?filter[to]=2020-01-01'), []);
  assert.equal((await list(kit.owner, '?filter[from]=2020-01-01')).length, 2);
});

test('PAY-002 AC1 — fifty at once never overdraw an invoice, and none is lost', async () => {
  const kit = await family();
  const id = await kit.invoice(3_000);
  const responses = await Promise.all(
    Array.from({ length: 50 }, () =>
      kit.pay(100, { allocations: [{ invoice_id: id, amount_minor: 100 }] }),
    ),
  );
  const count = (status) => responses.filter((res) => res.status === status).length;
  const others = responses.filter(({ status }) => status !== 201 && status !== 422);
  assert.deepEqual(
    others.map(({ body }) => body),
    [],
  );
  assert.deepEqual([count(201), count(422)], [30, 20]);
  const rows = await kf.sql('SELECT number FROM payments WHERE tenant_id = $1', [kit.id]);
  assert.equal(new Set(rows.map(({ number }) => number)).size, 30);
  const now = await reconcile(kit);
  assert.deepEqual([now.owed_minor, now.credit_minor], [0, 0]);
});

test('PAY-002 — the lock of the database holds between processes too', async () => {
  const kit = await family();
  const id = await kit.invoice(500);
  const access = new Access(
    [{ role: 'ACCOUNTANT', level: 'tenant', id: null }],
    kit.accountant.user.id,
  );
  // Each with a queue of its own, as in another process.
  const service = () =>
    Object.assign(Object.create(PaymentsService.prototype), kf.app.get(PaymentsService), {
      ledger: new Ledger(kf.app.get(PrismaService)),
    });
  const results = await Promise.allSettled(
    Array.from({ length: 8 }, () =>
      runWithAuditContext({ actorId: null, traceId: randomUUID(), ip: null }, () =>
        service().record(
          kit.id,
          access,
          {
            guardian_id: kit.guardian.id,
            amount_minor: 100,
            currency: 'EGP',
            method: 'CASH',
            received_at: new Date().toISOString(),
            allocations: [{ invoice_id: id, amount_minor: 100 }],
          },
          randomUUID(),
        ),
      ),
    ),
  );
  const codes = results.map(({ reason }) => reason?.code ?? 'recorded').sort();
  assert.equal(codes.filter((code) => code === 'recorded').length, 5, codes.join());
  assert.equal(codes.filter((code) => /EXCEEDS|VALIDATION/.test(code)).length, 3, codes.join());
  await reconcile(kit);
});

test('QA-002 — payments, credit, reversals and credit notes at once keep every sum', async () => {
  const kit = await family();
  const ids = [];
  for (const minor of [500, 700, 900, 1100]) ids.push(await kit.invoice(minor));
  const first = [ok(await kit.pay(2_000), 201), ok(await kit.pay(1_500), 201)];
  const notes = [ok(await kit.note(ids[0], 300), 201), ok(await kit.note(ids[2], 900), 201)];
  const responses = await Promise.all([
    ...first.flatMap((it) => [kit.reverse(it), kit.reverse(it)]),
    ...notes.map((it) => kit.owner.post(`/credit-notes/${it.id}/approve`)),
    ...Array.from({ length: 8 }, (_, i) => kit.pay(100 + i)),
    ...Array.from({ length: 4 }, () => kit.applyCredit()),
  ]);
  for (const res of responses)
    assert.ok([200, 201, 409, 422].includes(res.status), JSON.stringify(res.body));
  const reversals = await kf.sql(
    'SELECT 1 FROM payments WHERE tenant_id = $1 AND reverses_id IS NOT NULL',
    [kit.id],
  );
  assert.equal(reversals.length, 2);
  await reconcile(kit);
});

test('PAY-003 AC2 — a hundred steps in any order, and the credit is never off', async () => {
  const kit = await family();
  let seed = 20_261_229;
  const random = (below) => {
    seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
    return seed % below;
  };
  const invoices = [];
  const payments = [];
  for (let step = 0; step < 100; step++) {
    const kind = random(10);
    if (kind < 3 && invoices.length < 80)
      invoices.push(await kit.invoice(1 + random(5_000), { due: random(30) - 10 }));
    else if (kind < 6) {
      const res = await kit.pay(1 + random(8_000));
      if (res.status === 201) payments.push(res.body.data);
      else refused(res, 422);
    } else if (kind < 7 && payments.length > 0) {
      const res = await kit.reverse(payments[random(payments.length)]);
      assert.ok([201, 409].includes(res.status), JSON.stringify(res.body));
    } else if (kind < 9 && invoices.length > 0) {
      const res = await kit.note(invoices[random(invoices.length)], 1 + random(2_000));
      if (res.status === 201) {
        const { status } = await kit.owner.post(`/credit-notes/${res.body.data.id}/approve`);
        assert.ok([200, 422].includes(status));
      } else refused(res, 422);
    } else {
      const { status } = await kit.applyCredit();
      assert.ok([200, 422].includes(status));
    }
    if (step % 5 === 0) await reconcile(kit);
    if (step % 20 === 0) await kf.clearRateLimits();
  }
  await reconcile(kit);
});
