/**
 * KF-S6-BILL-006, -007, -008 and -011 — the drafts of a cycle, their review, and issuing
 * them. NEEDS POSTGRESQL AND REDIS.
 *
 * Run: pnpm --filter @kf/api test:auth
 */
import { randomUUID } from 'node:crypto';
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';

import { BillingWorkerModule } from '../dist/modules/billing/index.js';
import { InvoiceRuns } from '../dist/modules/billing/application/invoice-runs.js';
import { CommunicationWorkerModule } from '../dist/modules/communication/index.js';
import { OutboxWorkerModule } from '../dist/shared-kernel/outbox/outbox.module.js';
import { authHarness } from './support/auth-harness.mjs';
import { nurseryKit, ok, refused } from './support/nursery.mjs';

const kf = authHarness();
const { nursery, eventsOf } = nurseryKit(kf);
// With the worker in the same process.
before(() => kf.start([BillingWorkerModule, CommunicationWorkerModule, OutboxWorkerModule]));
after(() => kf.stop());
beforeEach(() => kf.clearRateLimits());

const CYCLE = '2026-06';
const name = (text = 'x') => ({ ar: text, en: text });
const fee = (more = {}) => ({
  name: name('Tuition'),
  type: 'TUITION',
  amount_minor: 300_000,
  period: 'MONTHLY',
  ...more,
});
const adjustment = (amount, reason = 'agreed with the family') => ({
  description: name('Adjustment'),
  amount_minor: amount,
  reason,
});
const key = () => ({ 'idempotency-key': randomUUID() });
const at = ({ id }, rest = '') => `/invoices/${id}${rest}`;

async function until(what, get) {
  for (let i = 0; i < 100; i++) {
    const value = await get();
    if (value) return value;
    await delay(100);
  }
  return assert.fail(`no ${what}`);
}

/** A nursery with an accountant, a plan, and children who are in care since January. */
async function billed({ children = 1, plan = true, seats = 40 } = {}) {
  const kit = await nursery({ seats });
  const owner = await kit.as('OWNER');
  const accountant = await kit.as('ACCOUNTANT');
  const feePlan = ok(
    await accountant.post('/fee-plans', { name: name('Plan'), components: [fee()] }),
    201,
  );
  const enroll = async (more = {}, { from = '2026-01-01', assigned = plan } = {}) => {
    const child = await kit.admit(more);
    await kf.sql('UPDATE children SET enrolled_on = $2 WHERE id = $1', [child.id, from]);
    if (assigned)
      ok(
        await accountant.post(`/children/${child.id}/fee-assignment`, {
          fee_plan_id: feePlan.id,
          starts_on: from,
        }),
        201,
      );
    return child;
  };
  const enrolled = [];
  for (let i = 0; i < children; i++) enrolled.push(await enroll());
  const generate = (body = {}, headers = key(), cycle_month = CYCLE) =>
    accountant.post('/invoices/generate-cycle', { cycle_month, ...body }, undefined, headers);
  const finished = ({ id }) =>
    until('finished run', async () => {
      const run = ok(await accountant.get(`/invoice-runs/${id}`));
      return run.finished_at && run;
    });
  const run = async (...args) => finished(ok(await generate(...args), 202));
  const list = async (query = '', person = accountant) =>
    ok(await person.get(`/invoices?limit=100${query}`));
  const batch = (invoices, person = accountant, headers = key()) =>
    person.post(
      '/invoices/issue-batch',
      { invoices: invoices.map(({ id, version }) => ({ id, version })) },
      undefined,
      headers,
    );
  const cycle = async (query = '') => ok(await accountant.get(`/invoice-cycles/${CYCLE}${query}`));
  return {
    ...kit,
    owner,
    accountant,
    feePlan,
    enroll,
    children: enrolled,
    generate,
    finished,
    run,
    list,
    batch,
    cycle,
  };
}

test('AC1, AC3 — a cycle has one draft for each child with a plan, however often it runs', async () => {
  const kit = await billed({ children: 2 });
  const late = await kit.enroll({}, { from: '2026-06-10' });
  const without = await kit.enroll({}, { assigned: false });
  const future = await kit.enroll({}, { from: '2026-07-01' });
  const preview = await kit.cycle();
  assert.deepEqual(
    [preview.children, preview.to_create, preview.drafts.count, preview.latest_run],
    [4, 3, 0, null],
  );
  assert.deepEqual(preview.period, { from: '2026-06-01', to: '2026-06-30' });

  const headers = key();
  const first = ok(await kit.generate({}, headers), 202);
  assert.equal(ok(await kit.generate({}, headers), 202).id, first.id, 'the same request');
  const run = await kit.finished(first);
  assert.deepEqual(
    [run.status, run.total, run.done, run.created, run.missing_assignment, run.failed],
    ['COMPLETED', 4, 4, 3, 1, 0],
  );
  const again = await kit.run();
  assert.deepEqual([again.created, again.kept], [0, 3]);
  const drafts = await kit.list();
  assert.equal(drafts.length, 3);
  assert.ok(drafts.every((it) => it.status === 'DRAFT' && it.number === null));
  assert.ok(!drafts.some(({ child }) => child.id === future.id));

  const cycle = await kit.cycle();
  assert.deepEqual([cycle.to_create, cycle.drafts.count, cycle.latest_run.id], [0, 3, again.id]);
  assert.deepEqual(
    cycle.missing_assignment.map(({ id }) => id),
    [without.id],
  );
  assert.equal(cycle.drafts.total_minor, 300_000 * 2 + 210_000);

  // AC2.
  const { id } = drafts.find(({ child }) => child.id === late.id);
  const invoice = ok(await kit.accountant.get(at({ id })));
  assert.deepEqual([invoice.total_minor, invoice.flags], [210_000, ['prorated']]);
  const { full_amount_minor: full, days, of_days: ofDays } = invoice.lines[0].snapshot;
  assert.deepEqual([full, days, ofDays], [300_000, 21, 30]);
  assert.equal((await kf.auditRows(kit.id, 'INVOICE-RUN-REQUESTED')).length, 2);
  assert.equal((await kf.auditRows(kit.id, 'INVOICE-DRAFTED')).length, 3);
});

test('runs at the same time make one set of drafts', async () => {
  const kit = await billed({ children: 6 });
  const requests = await Promise.all(Array.from({ length: 4 }, () => kit.generate()));
  const ids = requests.map((res) => ok(res, 202).id);
  // Side by side, and not only one after the other in the queue.
  await Promise.all(ids.map((runId) => kf.app.get(InvoiceRuns).make({ tenantId: kit.id, runId })));
  const runs = await Promise.all(ids.map((id) => kit.finished({ id })));
  assert.equal((await kit.list()).length, 6);
  assert.ok(runs.every(({ failed }) => failed === 0));
});

test('a run whose job was lost is found again', async () => {
  const kit = await billed();
  const [{ id }] = await kf.sql(
    `INSERT INTO invoice_runs (tenant_id, cycle, request_key, requested_by, created_at, updated_at)
     VALUES ($1, $2, gen_random_uuid(), $3, now() - interval '1 hour', now() - interval '1 hour')
     RETURNING id`,
    [kit.id, CYCLE, kit.owner.user.id],
  );
  await kf.app.get(InvoiceRuns).queueWaiting();
  assert.equal((await kit.finished({ id })).created, 1);
});

test('a refresh calculates drafts again and keeps what was adjusted', async () => {
  const kit = await billed({ children: 2 });
  await kit.run();
  const [issued, draft] = await kit.list();
  ok(await kit.accountant.post(at(issued, '/issue'), undefined, issued.version));
  const adjusted = ok(
    await kit.accountant.patch(at(draft), { adjustments: [adjustment(-1_000)] }, draft.version),
  );
  ok(await kit.owner.post(at(draft, '/approve-discount'), undefined, adjusted.version));
  const idle = await kit.run({ refresh_drafts: true });
  assert.deepEqual([idle.refreshed, idle.kept], [1, 1]);
  const same = ok(await kit.accountant.get(at(draft)));
  assert.ok(!same.needs_discount_approval, 'nothing changed, so the approval stays');

  const [component] = kit.feePlan.components;
  const components = [fee({ id: component.id, amount_minor: 400_000 })];
  ok(await kit.accountant.patch(`/fee-plans/${kit.feePlan.id}`, { components }, 1));
  await kit.run({ refresh_drafts: true });
  const now = ok(await kit.accountant.get(at(draft)));
  assert.deepEqual([now.total_minor, now.needs_discount_approval], [399_000, true]);
  assert.equal(ok(await kit.accountant.get(at(issued))).total_minor, 300_000);
  const changes = await eventsOf(kit.id, 'FeePlanChanged');
  assert.deepEqual(
    changes.map(({ change }) => change),
    ['created', 'changed'],
  );
});

test('a registration is billed once, and siblings get their discount', async () => {
  const kit = await billed();
  const once = fee({ type: 'REGISTRATION', period: 'ONCE', amount_minor: 50_000 });
  const [component] = kit.feePlan.components;
  const components = [fee({ id: component.id }), { ...once, discountable: false }];
  ok(await kit.accountant.patch(`/fee-plans/${kit.feePlan.id}`, { components }, 1));
  ok(
    await kit.accountant.post('/discount-rules', {
      name: name('Siblings'),
      type: 'SIBLING',
      position: 1,
      tiers: [{ from_child: 2, rate_bp: 1000 }],
    }),
    201,
  );
  const [{ guardian }] = await kit.guardiansOf(kit.children[0].id);
  const second = await kit.enroll(
    { guardians: [{ guardian_id: guardian.id, relationship: 'MOTHER', is_primary: true }] },
    { from: '2026-02-01' },
  );
  await kit.run();
  await kit.run({}, key(), '2026-07');
  const totals = async (child) =>
    (await kit.list(`&filter[child_id]=${child.id}`)).map((it) => [it.cycle, it.total_minor]);
  assert.deepEqual(await totals(kit.children[0]), [
    ['2026-07', 300_000],
    ['2026-06', 350_000],
  ]);
  assert.deepEqual(await totals(second), [
    ['2026-07', 270_000],
    ['2026-06', 320_000],
  ]);
});

test('BILL-007 — a draft is adjusted with a reason, and by the version that was read', async () => {
  const kit = await billed();
  await kit.run();
  const [draft] = await kit.list();
  const patch = (adjustments, version, person = kit.accountant) =>
    person.patch(at(draft), { adjustments }, version);
  const noReason = [{ description: name(), amount_minor: 500 }];
  refused(await patch(noReason, 1), 422, 'VALIDATION_FAILED');
  refused(await patch([adjustment(-300_001)], 1), 422, 'VALIDATION_FAILED', '/adjustments');
  refused(await patch([], 1, kit.owner), 403);
  const more = ok(await patch([adjustment(5_000)], 1));
  assert.deepEqual(
    [more.total_minor, more.adjustment_minor, more.version, more.needs_discount_approval],
    [305_000, 5_000, 2, false],
  );
  refused(await patch([], 1), 409, 'VERSION_CONFLICT');

  // BR-07: up and down are not the same as nothing.
  const less = ok(await patch([adjustment(5_000), adjustment(-5_000)], 2));
  assert.ok(less.needs_discount_approval);
  assert.equal((await kit.cycle()).waiting_for_approval, 1);
  assert.equal((await kit.list('&filter[needs_discount_approval]=true')).length, 1);
  const early = await kit.accountant.post(at(draft, '/issue'), undefined, 3);
  refused(early, 422, 'VALIDATION_FAILED');
  assert.equal(early.body.errors[0].code, 'discount_not_approved');
  refused(await kit.accountant.post(at(draft, '/approve-discount'), undefined, 3), 403);
  const approved = ok(await kit.owner.post(at(draft, '/approve-discount'), undefined, 3));
  assert.ok(!approved.needs_discount_approval);
  refused(
    await kit.owner.post(at(draft, '/approve-discount'), undefined, 4),
    409,
    'STATE_TRANSITION_INVALID',
  );

  const issued = ok(await kit.accountant.post(at(draft, '/issue'), undefined, 4));
  assert.deepEqual([issued.status, issued.version], ['ISSUED', 5]);
  refused(await patch([], 5), 422, 'INVOICE_IMMUTABLE');
  refused(await kit.accountant.post(at(draft, '/discard'), undefined, 5), 422, 'INVOICE_IMMUTABLE');
  assert.equal((await kf.auditRows(kit.id, 'INVOICE-UPDATED')).length, 2);
});

test('a discarded draft is gone until the next run', async () => {
  const kit = await billed();
  await kit.run();
  const [draft] = await kit.list();
  refused(await kit.accountant.post(at(draft, '/discard'), undefined, 9), 409, 'VERSION_CONFLICT');
  ok(await kit.accountant.post(at(draft, '/discard'), undefined, 1), 204);
  refused(await kit.accountant.get(at(draft)), 404, 'RESOURCE_NOT_FOUND');
  assert.deepEqual(await kit.list(), []);
  await kit.run();
  assert.equal((await kit.list()).length, 1);
});

test('BILL-008 — issuing gives a number and a due date, and tells the family', async () => {
  const kit = await billed();
  const parent = await kit.parentOf(kit.children[0].id);
  await kit.run();
  const [draft] = await kit.list();
  assert.deepEqual(await kit.list('', parent), [], 'a family sees no draft');
  refused(await parent.get(at(draft)), 404, 'RESOURCE_NOT_FOUND');

  const issued = ok(await kit.accountant.post(at(draft, '/issue'), undefined, 1));
  assert.match(issued.number, /^INV-20\d\d-000001$/);
  const due = (new Date(issued.due_date) - new Date(issued.issued_at)) / 86_400_000;
  assert.ok(due > 5 && due < 8, 'seven days later');
  assert.equal(issued.balance_minor, 300_000);
  const again = ok(await kit.accountant.post(at(draft, '/issue'), undefined, 1));
  assert.equal(again.number, issued.number);
  assert.equal((await kf.auditRows(kit.id, 'SEC-FIN-001')).length, 1);
  assert.deepEqual(await eventsOf(kit.id, 'InvoiceIssued'), [
    { invoice_id: draft.id, child_id: kit.children[0].id, branch_id: kit.branch },
  ]);
  const told = await until('notification', async () => {
    const all = ok(await parent.get('/notifications'));
    return all.find(({ category }) => category === 'BILLING');
  });
  assert.equal(told.type, 'InvoiceIssued');

  const seen = ok(await parent.get(at(draft)));
  assert.deepEqual([seen.view, seen.flags, seen.lines.length], ['family', [], 1]);
});

test('AC2 — a hundred at once, from two people, get numbers without a gap', async () => {
  const kit = await billed({ children: 1 });
  // Written straight into the table, because a hundred admissions take a minute.
  await kf.sql(
    `WITH made AS (
       INSERT INTO invoices (tenant_id, child_id, branch_id, cycle, period_from, period_to,
                             currency, subtotal_minor, total_minor, updated_at)
       SELECT $1, $2, $3, (2020 + n / 12)::text || '-' || lpad((n % 12 + 1)::text, 2, '0'),
              '2026-06-01', '2026-06-30', 'EGP', 100, 100, now()
         FROM generate_series(0, 99) AS n
       RETURNING id
     )
     INSERT INTO invoice_lines (tenant_id, invoice_id, position, type, description_ar,
                                description_en, amount_minor, snapshot, updated_at)
     SELECT $1, id, 1, 'TUITION', 'x', 'x', 100, '{}', now() FROM made`,
    [kit.id, kit.children[0].id, kit.branch],
  );
  const drafts = await kit.list();
  assert.equal(drafts.length, 100);
  const other = await kit.as('ACCOUNTANT');
  const responses = await Promise.all([
    kit.batch(drafts),
    kit.batch(drafts.toReversed(), other),
    ...drafts
      .slice(0, 8)
      .map(({ id, version }) => other.post(`/invoices/${id}/issue`, undefined, version)),
  ]);
  for (const res of responses) ok(res);
  assert.ok(ok(responses[0]).every(({ result }) => result === 'ISSUED'));
  const numbers = (await kit.list()).map(({ number }) => Number(number.slice(-6)));
  assert.deepEqual(
    numbers.sort((a, b) => a - b),
    Array.from({ length: 100 }, (_, index) => index + 1),
  );
  assert.equal((await kf.auditRows(kit.id, 'SEC-FIN-001')).length, 100);
  assert.equal((await eventsOf(kit.id, 'InvoiceIssued')).length, 100);
});

test('a batch says of each why it was not issued', async () => {
  const [kit, elsewhere] = [await billed({ children: 3 }), await billed()];
  await Promise.all([kit.run(), elsewhere.run()]);
  const [a, b, c] = await kit.list();
  const [foreign] = await elsewhere.list();
  ok(await kit.accountant.patch(at(b), { adjustments: [adjustment(-1)] }, 1));
  const results = ok(await kit.batch([{ ...a, version: 7 }, { ...b, version: 2 }, foreign, c]));
  assert.deepEqual(
    results.map(({ result, code }) => [result, code]),
    [
      ['FAILED', 'VERSION_CONFLICT'],
      ['FAILED', 'discount_not_approved'],
      ['FAILED', 'RESOURCE_NOT_FOUND'],
      ['ISSUED', null],
    ],
  );
  assert.match(results[3].number, /-000001$/);
  assert.equal((await elsewhere.list())[0].status, 'DRAFT');
  assert.deepEqual(await kit.list(`&filter[child_id]=${foreign.child.id}`), []);
});

test('FL-03 — the reception sees where an invoice stands, and a manager their branch', async () => {
  const kit = await billed({ children: 2 });
  const desk = await kit.as('RECEPTIONIST', { branchId: kit.branch });
  const elsewhere = await kf.branch(kit.id);
  const otherManager = await kit.as('BRANCH_MANAGER', { branchId: elsewhere });
  await kit.run();
  const [a] = await kit.list();
  ok(await kit.accountant.post(at(a, '/issue'), undefined, 1));

  const [seen, ...none] = await kit.list('', desk);
  assert.deepEqual(none, []);
  assert.deepEqual(
    Object.keys(seen).sort(),
    [
      'id',
      'view',
      'number',
      'status',
      'due_date',
      'currency',
      'total_minor',
      'balance_minor',
    ].sort(),
  );
  assert.equal(ok(await desk.get(at(a))).view, 'status');
  assert.deepEqual(await kit.list('&q=Laila', desk), []);
  assert.equal((await kit.list('', kit.manager)).length, 2);
  assert.deepEqual(await kit.list('', otherManager), []);
  refused(await otherManager.get(at(a)), 404, 'RESOURCE_NOT_FOUND');
  refused(await (await kit.as('TEACHER', { classroomId: kit.room })).get('/invoices'), 403);

  const count = async (query) => (await kit.list(query)).length;
  assert.equal(await count('&q=laila'), 2);
  assert.equal(await count('&q=000001'), 1);
  assert.equal(await count('&q=nobody'), 0);
  assert.equal(await count('&filter[status]=DRAFT,PAID'), 1);
  assert.equal(await count('&filter[status]=DRAFT,ISSUED'), 2);
  assert.equal(await count('&filter[open]=true'), 1);
  assert.equal(await count('&filter[overdue_bucket]=not_due'), 1);
  assert.equal(await count('&filter[overdue_bucket]=days_1_30'), 0);
  assert.equal(await count(`&filter[branch_id]=${elsewhere}`), 0);
  const [{ guardian }] = await kit.guardiansOf(a.child.id);
  assert.equal(await count(`&filter[guardian_id]=${guardian.id}`), 1);
  refused(await kit.accountant.get('/invoices?filter[status]=NOPE'), 422);

  const page = await kit.accountant.get('/invoices?limit=1');
  assert.equal(page.body.data[0].id, a.id, 'newest first');
  const next = await kit.accountant.get(`/invoices?limit=1&cursor=${page.body.meta.next_cursor}`);
  assert.notEqual(next.body.data[0].id, a.id);
  assert.equal(next.body.meta.next_cursor, null);
});

test('BILL-010 — the ages sum to every open balance', async () => {
  const kit = await billed({ children: 3 });
  await kit.run();
  ok(await kit.batch(await kit.list()));
  // An issued invoice never changes, so the clock is moved and not the invoice.
  const aging = (person, query = '') => person.get(`/invoice-aging${query}`);
  const now = ok(await aging(kit.owner));
  assert.deepEqual([now.total_minor, now.overdue_minor], [900_000, 0]);
  assert.deepEqual(
    now.buckets.map(({ bucket, invoices }) => [bucket, invoices]),
    [
      ['not_due', 3],
      ['days_1_30', 0],
      ['days_31_60', 0],
      ['days_61_90', 0],
      ['days_over_90', 0],
    ],
  );
  refused(await aging(kit.manager), 422, 'VALIDATION_FAILED', '/filter[branch_id]');
  const own = `?filter[branch_id]=${kit.branch}`;
  assert.equal(ok(await aging(kit.manager, own)).total_minor, 900_000);
  const elsewhere = `?filter[branch_id]=${await kf.branch(kit.id)}`;
  refused(await aging(kit.manager, elsewhere), 404, 'RESOURCE_NOT_FOUND');
  assert.equal(ok(await aging(kit.owner, elsewhere)).total_minor, 0);
});

test('a child who leaves pays until the last day, also in a draft that was there', async () => {
  const kit = await billed();
  const [child] = kit.children;
  const parent = await kit.parentOf(child.id);
  const today = new Date();
  const month = today.toISOString().slice(0, 7);
  const nextMonth = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + 1, 1))
    .toISOString()
    .slice(0, 7);
  await kit.run();
  const [june] = await kit.list();
  ok(await kit.accountant.post(at(june, '/issue'), undefined, 1));
  await kit.run({}, key(), month);
  await kit.run({}, key(), nextMonth);
  assert.equal((await kit.list()).length, 3);
  const { version } = ok(await kit.owner.get(`/children/${child.id}`));
  ok(await kit.owner.post(`/children/${child.id}/withdraw`, { reason: 'moved' }, version));
  await until('smaller list', async () => (await kit.list()).length === 2);
  const [draft] = await kit.list();
  assert.equal(draft.cycle, month);
  const [seen] = await kit.list('', parent);
  assert.equal(seen.id, june.id, 'what is owed stays in sight');
});

test('a cycle is at most three months ahead', async () => {
  const kit = await billed({ children: 0 });
  const far = await kit.generate({}, key(), '2030-01');
  refused(far, 422, 'VALIDATION_FAILED', '/cycle_month');
  refused(
    await kit.accountant.post('/invoices/generate-cycle', { cycle_month: CYCLE }),
    400,
    'REQUEST_MALFORMED',
  );
  refused(await kit.accountant.get('/invoice-cycles/2026-13'), 422);
  const empty = await kit.run();
  assert.deepEqual([empty.status, empty.total], ['COMPLETED', 0]);
});
