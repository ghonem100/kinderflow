/**
 * KF-S6-BILL-009 — overdue invoices, reminders and late fees (BR-10). NEEDS POSTGRESQL AND
 * REDIS. The clock is given to the job, so nothing waits for a day to pass.
 *
 * Run: pnpm --filter @kf/api test:auth
 */
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';

import { BillingWorkerModule } from '../dist/modules/billing/index.js';
import { OverdueInvoices } from '../dist/modules/billing/application/overdue.js';
import { OutboxWorkerModule } from '../dist/shared-kernel/outbox/outbox.module.js';
import { authHarness } from './support/auth-harness.mjs';
import { billingKit } from './support/billing.mjs';
import { nurseryKit, ok, refused } from './support/nursery.mjs';

const kf = authHarness();
const { eventsOf } = nurseryKit(kf);
const { family } = billingKit(kf);
before(() => kf.start([BillingWorkerModule, OutboxWorkerModule]));
after(() => kf.stop());
beforeEach(() => kf.clearRateLimits());

/** Noon of a day so many days from now, for the job. */
const look = (days = 0) => {
  const now = new Date(Date.now() + days * 86_400_000);
  now.setUTCHours(12);
  return kf.app.get(OverdueInvoices).look(now);
};
const settings = async ({ owner }, billing) => {
  const { version } = ok(await owner.get('/settings'));
  return ok(await owner.patch('/settings', { billing }, version));
};
const get = async (kit, id) => ok(await kit.accountant.get(`/invoices/${id}`));
const told = async (kit) =>
  (await eventsOf(kit.id, 'InvoiceOverdue'))
    .map((it) => [it.invoice_id, it.days_overdue, it.is_reminder])
    .sort(([, a], [, b]) => a - b);

test('it is overdue on the day after the due date, once', async () => {
  const kit = await family();
  const [today, yesterday] = [
    await kit.invoice(100, { due: 0 }),
    await kit.invoice(100, { due: -1 }),
  ];
  await look();
  await Promise.all([look(), look()]);
  assert.equal((await get(kit, today)).status, 'ISSUED');
  assert.equal((await get(kit, yesterday)).status, 'OVERDUE');
  assert.deepEqual(await told(kit), [[yesterday, 1, false]]);
  const aging = ok(await kit.owner.get('/invoice-aging'));
  assert.deepEqual([aging.total_minor, aging.overdue_minor], [200, 100]);

  ok(await kit.pay(200), 201);
  assert.equal((await get(kit, yesterday)).status, 'PAID');
  await look(5);
  assert.equal((await told(kit)).length, 1, 'nobody is reminded of what is paid');
});

test('AC3 — reminders follow the days of the nursery', async () => {
  const kit = await family();
  await settings(kit, { reminder_days: [2, 5] });
  const id = await kit.invoice(100, { due: 0 });
  for (const day of [1, 1, 2, 2, 3, 4, 5, 6, 9, 20]) await look(day);
  assert.deepEqual(await told(kit), [
    [id, 1, false],
    [id, 2, true],
    [id, 5, true],
  ]);
});

test('an invoice found late is told of once, and reminded of on the next day of the sequence', async () => {
  const kit = await family();
  // The worker was away for four days, or a payment was taken back after them.
  const id = await kit.invoice(100, { due: -4 });
  for (const day of [0, 0, 1, 3, 3]) await look(day);
  assert.deepEqual(await told(kit), [
    [id, 4, false],
    [id, 7, true],
  ]);
});

test('AC1 — without late fees there is never one', async () => {
  const kit = await family();
  assert.equal(ok(await kit.owner.get('/settings')).billing.late_fee, null);
  await kit.invoice(100, { due: 0 });
  for (const day of [1, 30, 90]) await look(day);
  assert.equal(ok(await kit.accountant.get('/invoices')).length, 1);
});

test('AC2 — a late fee is a draft of its own, once, after the grace days', async () => {
  const kit = await family();
  const fee = { type: 'PERCENTAGE', amount_minor: null, rate_bp: 250, grace_days: 5 };
  await settings(kit, { late_fee: fee });
  const id = await kit.invoice(100_000, { due: 0 });
  ok(await kit.pay(40_000), 201);
  const drafts = async () => ok(await kit.accountant.get('/invoices?filter[status]=DRAFT'));
  await look(5);
  assert.deepEqual(await drafts(), []);
  await look(6);
  await Promise.all([look(7), look(8)]);
  const [draft, ...more] = await drafts();
  assert.deepEqual(more, []);
  const penalty = await get(kit, draft.id);
  assert.deepEqual(
    [penalty.kind, penalty.total_minor, penalty.late_fee_for.id],
    ['PENALTY', 1_500, id],
  );
  const [line] = penalty.lines;
  assert.deepEqual(
    [line.type, line.snapshot.base_minor, line.snapshot.rate_bp],
    ['PENALTY', 60_000, 250],
  );
  const original = await get(kit, id);
  assert.deepEqual([original.total_minor, original.balance_minor], [100_000, 60_000]);

  // The accountant decides. A discarded one does not come back.
  ok(await kit.accountant.post(`/invoices/${draft.id}/discard`, undefined, 1), 204);
  await look(9);
  assert.deepEqual(await drafts(), []);

  // A flat one, that is issued, and has no late fee of its own.
  const flat = { type: 'FLAT', amount_minor: 5_000, rate_bp: null, grace_days: 0 };
  await settings(kit, { late_fee: flat });
  await kit.invoice(100, { due: 0 });
  await look(1);
  const [second] = await drafts();
  assert.equal(second.total_minor, 5_000);
  const issued = ok(await kit.accountant.post(`/invoices/${second.id}/issue`, undefined, 1));
  refused(
    await kit.accountant.patch(`/invoices/${second.id}`, { adjustments: [] }, issued.version),
    422,
    'INVOICE_IMMUTABLE',
  );
  await look(60);
  assert.deepEqual(await drafts(), []);
});
