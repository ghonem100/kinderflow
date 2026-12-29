/**
 * KF-S6-BILL-003 and -005 — fee plans, discount rules and the plan of a child. NEEDS
 * POSTGRESQL AND REDIS.
 *
 * Run: pnpm --filter @kf/api test:auth
 */
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';

import { BillingWorkerModule } from '../dist/modules/billing/index.js';
import { OutboxWorkerModule } from '../dist/shared-kernel/outbox/outbox.module.js';
import { authHarness } from './support/auth-harness.mjs';
import { iso, nurseryKit, ok, refused } from './support/nursery.mjs';

const kf = authHarness();
const { nursery } = nurseryKit(kf);
// With the worker in the same process.
before(() => kf.start([BillingWorkerModule, OutboxWorkerModule]));
after(() => kf.stop());
beforeEach(() => kf.clearRateLimits());

const name = (text = 'x') => ({ ar: text, en: text });
const fee = (more = {}) => ({
  name: name('Tuition'),
  type: 'TUITION',
  amount_minor: 250_000,
  period: 'MONTHLY',
  ...more,
});
const REGISTRATION = fee({ type: 'REGISTRATION', period: 'ONCE', discountable: false });
const addPlan = async (person, components = [fee()]) =>
  ok(await person.post('/fee-plans', { name: name('Plan'), components }), 201);
const at = ({ id }, rest = '') => `/fee-plans/${id}${rest}`;
const billing = async (kit) => ({
  owner: await kit.as('OWNER'),
  accountant: await kit.as('ACCOUNTANT'),
  desk: await kit.as('RECEPTIONIST', { branchId: kit.branch }),
});
const assign = (person, child, plan, starts_on, ends_on) =>
  person.post(`/children/${child.id}/fee-assignment`, {
    fee_plan_id: plan.id,
    starts_on,
    ...(ends_on !== undefined && { ends_on }),
  });

test('a plan is made and changed, and a component that stays keeps its id', async () => {
  const kit = await nursery();
  const { accountant, desk } = await billing(kit);
  const plan = await addPlan(accountant, [fee(), REGISTRATION]);
  assert.deepEqual(
    [plan.currency, plan.active_assignments, plan.archived_at, plan.version],
    ['EGP', 0, null, 1],
  );
  assert.deepEqual(
    plan.components.map((it) => [it.type, it.amount_minor, it.period, it.discountable]),
    [
      ['TUITION', 250_000, 'MONTHLY', true],
      ['REGISTRATION', 250_000, 'ONCE', false],
    ],
  );
  const [tuition, registration] = plan.components;
  const components = [registration, fee({ amount_minor: 1 })];
  const changed = ok(await accountant.patch(at(plan), { components }, 1));
  assert.deepEqual([changed.version, changed.components[0]], [2, registration]);
  assert.notEqual(changed.components[1].id, tuition.id);
  refused(await accountant.patch(at(plan), { components }, 1), 409, 'VERSION_CONFLICT');
  refused(
    await accountant.patch(at(plan), { components: [fee({ id: tuition.id })] }, 2),
    422,
    'VALIDATION_FAILED',
    '/components',
  );

  // FL-03.
  assert.equal(ok(await desk.get(at(plan))).components, null);
  assert.equal(ok(await desk.get('/fee-plans'))[0].components, null);
  assert.equal(ok(await kit.manager.get(at(plan))).components.length, 2);
  refused(await kit.manager.patch(at(plan), { name: name() }, 2), 403);
  refused(await (await kit.as('TEACHER', { classroomId: kit.room })).get('/fee-plans'), 403);
  for (const action of ['CREATED', 'UPDATED'])
    assert.equal((await kf.auditRows(kit.id, `FEE-PLAN-${action}`)).length, 1, action);
});

test('AC1 — a plan that a child has is not archived', async () => {
  const kit = await nursery();
  const { owner, accountant } = await billing(kit);
  const [plan, child] = [await addPlan(accountant), await kit.admit()];
  const given = ok(await assign(accountant, child, plan, '2026-01-01'), 201);
  refused(await accountant.post(at(plan, '/archive'), undefined, 1), 403);
  const res = await owner.post(at(plan, '/archive'), undefined, 1);
  refused(res, 422, 'VALIDATION_FAILED');
  assert.equal(res.body.errors[0].code, 'active_assignments');
  assert.equal(ok(await owner.get(at(plan))).active_assignments, 1);

  const path = `/children/${child.id}/fee-assignment`;
  ok(await accountant.patch(path, { ends_on: '2026-01-31' }, given.version));
  const archived = ok(await owner.post(at(plan, '/archive'), undefined, 1));
  assert.ok(archived.archived_at);
  refused(await owner.patch(at(plan), { name: name() }, 2), 409, 'STATE_TRANSITION_INVALID');
  refused(await assign(accountant, child, plan, '2027-01-01'), 422, 'VALIDATION_FAILED');
  assert.deepEqual(ok(await owner.get('/fee-plans')), []);
  assert.equal(ok(await owner.get('/fee-plans?filter[archived]=true')).length, 1);
});

test('BR-07 — discount rules have a place in the order, and the terms of their type', async () => {
  const kit = await nursery();
  const { owner, accountant, desk } = await billing(kit);
  const add = (body) => accountant.post('/discount-rules', { name: name(), position: 2, ...body });
  const tiers = [
    { from_child: 3, rate_bp: 2000 },
    { from_child: 2, rate_bp: 1000 },
  ];
  const sibling = ok(await add({ type: 'SIBLING', tiers }), 201);
  assert.deepEqual(sibling.tiers, tiers.toReversed());
  const fixed = ok(await add({ type: 'FIXED', amount_minor: 5000, position: 1 }), 201);
  refused(await add({ type: 'FIXED', rate_bp: 5 }), 422, 'VALIDATION_FAILED', '/type');
  refused(await add({ type: 'PERCENTAGE' }), 422, 'VALIDATION_FAILED', '/type');
  refused(await add({ type: 'SIBLING', tiers: [tiers[0], tiers[0]] }), 422, 'VALIDATION_FAILED');

  const ids = async (person) => ok(await person.get('/discount-rules')).map(({ id }) => id);
  assert.deepEqual(await ids(kit.manager), [fixed.id, sibling.id]);
  assert.deepEqual(await ids(desk), []);
  const path = `/discount-rules/${fixed.id}`;
  refused(await accountant.patch(path, { tiers }, 1), 422, 'VALIDATION_FAILED', '/tiers');
  ok(await accountant.patch(path, { position: 3 }, 1));
  assert.deepEqual(await ids(owner), [sibling.id, fixed.id]);
  ok(await owner.post(`${path}/archive`, undefined, 2));
  assert.deepEqual(await ids(owner), [sibling.id]);
});

test('AC2 — a child has one plan at a time, and a history', async () => {
  const kit = await nursery();
  const { accountant, desk } = await billing(kit);
  const [plan, other] = [await addPlan(accountant), await addPlan(accountant)];
  const child = await kit.admit();
  const path = `/children/${child.id}/fee-assignment`;
  refused(await accountant.patch(path, { ends_on: null }, 1), 404, 'RESOURCE_NOT_FOUND');
  const first = ok(await assign(accountant, child, plan, '2026-01-01'), 201);
  refused(await assign(accountant, child, other, '2026-06-01'), 409, 'DUPLICATE_RESOURCE');
  refused(await assign(accountant, child, other, '2025-06-01', '2026-01-01'), 409);
  refused(await assign(kit.manager, child, other, '2026-06-01'), 403);
  refused(
    await accountant.patch(path, { ends_on: '2025-12-31' }, first.version),
    422,
    'VALIDATION_FAILED',
    '/ends_on',
  );
  ok(await accountant.patch(path, { ends_on: '2026-05-31' }, first.version));
  // Two at the same moment.
  const both = await Promise.all([
    assign(accountant, child, other, '2026-06-01'),
    assign(accountant, child, plan, '2026-06-01'),
  ]);
  assert.deepEqual(both.map(({ status }) => status).sort(), [201, 409]);

  const parent = await kit.parentOf(child.id);
  const history = ok(await parent.get(`${path}s`));
  assert.deepEqual(
    history.map((it) => [it.starts_on, it.ends_on]),
    [
      ['2026-06-01', null],
      ['2026-01-01', '2026-05-31'],
    ],
  );
  assert.equal(history[0].fee_plan.components[0].amount_minor, 250_000);
  assert.equal(ok(await desk.get(`${path}s`))[0].fee_plan.components, null);
  const stranger = await kit.parentOf((await kit.admit()).id);
  refused(await stranger.get(`${path}s`), 404);
});

test('AC1 — the plan ends with the day on which the child leaves', async () => {
  const kit = await nursery();
  const { accountant, owner } = await billing(kit);
  const [plan, child] = [await addPlan(accountant), await kit.admit()];
  const later = new Date(Date.now() + 90 * 86_400_000);
  const path = `/children/${child.id}/fee-assignment`;
  ok(await assign(accountant, child, plan, child.enrolled_on ?? iso(new Date()), iso(later)), 201);
  ok(await assign(accountant, child, plan, iso(new Date(later.getTime() + 86_400_000))), 201);
  const today = iso(new Date());
  ok(
    await owner.post(
      `/children/${child.id}/withdraw`,
      { reason: 'x', withdrawn_on: today },
      child.version,
    ),
  );
  const read = async () => ok(await accountant.get(`${path}s`));
  for (let i = 0; i < 100 && (await read()).length > 1; i++) await delay(100);
  const [left, ...rest] = await read();
  assert.deepEqual([left.ends_on, rest.length], [today, 0]);
  refused(await assign(accountant, child, plan, today), 409, 'STATE_TRANSITION_INVALID');
  refused(await accountant.patch(path, { ends_on: null }, left.version), 409);
  assert.equal((await kf.auditRows(kit.id, 'FEE-ASSIGNMENT-REMOVED')).length, 1);
});

test('the owner sets how the nursery bills', async () => {
  const kit = await nursery();
  const { owner, accountant } = await billing(kit);
  const { billing: was, version } = ok(await owner.get('/settings'));
  assert.deepEqual(was, {
    currency: 'EGP',
    due_days: 7,
    reminder_days: [3, 7, 14],
    late_fee: null,
    payment_instructions: null,
  });
  const late_fee = { type: 'PERCENTAGE', amount_minor: null, rate_bp: 200, grace_days: 5 };
  const change = { reminder_days: [10, 1], late_fee, payment_instructions: name('InstaPay') };
  refused(await accountant.patch('/settings', { billing: change }, version), 403);
  const now = ok(await owner.patch('/settings', { billing: change }, version));
  assert.deepEqual(now.billing, { ...was, ...change, reminder_days: [1, 10] });
  const off = ok(await owner.patch('/settings', { billing: { late_fee: null } }, now.version));
  assert.deepEqual(off.billing, { ...now.billing, late_fee: null });
});
