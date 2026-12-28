/**
 * KF-S2-CHILD-005 — who may collect a child. NEEDS POSTGRESQL, REDIS AND MAILPIT.
 *
 * Run: pnpm --filter @kf/api test:auth
 */
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { ChildrenWorkerModule, PickupAuthorization } from '../dist/modules/children/index.js';
import { MailWorkerModule } from '../dist/shared-kernel/mail/mail.module.js';
import { OutboxWorkerModule } from '../dist/shared-kernel/outbox/outbox.module.js';
import { uniq } from './isolation/coverage.mjs';
import { authHarness } from './support/auth-harness.mjs';
import { nurseryKit, ok, others, refused } from './support/nursery.mjs';
import { PICKUP_CASES } from './support/pickup-cases.mjs';

const kf = authHarness();
const { nursery, eventsOf } = nurseryKit(kf);
// With the worker in the same process.
before(() => kf.start([MailWorkerModule, OutboxWorkerModule, ChildrenWorkerModule]));
after(() => kf.stop());
beforeEach(() => kf.clearRateLimits());

const PERSON = {
  full_name: 'Samir Ali',
  relationship: 'Uncle',
  phone: '+201009876543',
  national_id: '29001011234567',
  identity_descriptor: 'Tall, glasses',
};
const listOf = (child) => `/children/${child.id}/authorized-pickups`;
const decide = (tenantId, childId, pickupId) =>
  kf.inTenant(tenantId, () => kf.app.get(PickupAuthorization).decide(childId, pickupId));
const allows = async (...question) => (await decide(...question)).refusal === null;

test('BR-01 — only an approved, active entry of this child authorizes anyone', async () => {
  const { id, admit } = await nursery();
  const sibling = await admit();
  for (const { name, columns, child: state, asked, refusal } of PICKUP_CASES) {
    const child = await admit();
    const entry = {
      tenant_id: id,
      child_id: child.id,
      full_name: 'Samir',
      relationship: 'Uncle',
      phone: '+201009876543',
      ...columns,
    };
    const keys = Object.keys(entry);
    const [row] = await kf.sql(
      `INSERT INTO authorized_pickups (${keys.join(', ')})
       VALUES (${keys.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING id`,
      Object.values(entry),
    );
    if (state)
      await kf.sql(
        `UPDATE children SET status = $2::child_status, withdrawn_on = current_date,
                withdrawal_reason = 'x', retention_until = current_date + 1 WHERE id = $1`,
        [child.id, state.status],
      );
    const childId = asked === 'sibling' ? sibling.id : child.id;
    const decision = await decide(id, childId, row.id);
    assert.deepEqual(decision, { refusal, person: { id: row.id, fullName: 'Samir' } }, name);
  }
  const nobody = (refusal) => ({ refusal, person: null });
  assert.deepEqual(await decide(id, sibling.id, randomUUID()), nobody('NOT_ON_LIST'));
  assert.deepEqual(await decide(id, sibling.id, null), nobody('NO_PERSON'));
});

test('AC1 — a parent’s entry waits, and again after each change of theirs', async () => {
  const { id, manager, as, admit, parentOf } = await nursery();
  const child = await admit();
  const parent = await parentOf(child.id);
  const owner = await as('OWNER');
  const added = ok(await parent.post(listOf(child), PERSON), 201);
  const entry = `${listOf(child)}/${added.id}`;
  assert.equal(added.status, 'pending_approval');
  assert.equal(added.approved_at, null);
  assert.equal(await allows(id, child.id, added.id), false);

  refused(await parent.post(`${entry}/approve`, undefined, 1), 403, 'PERMISSION_DENIED');
  refused(await parent.patch(entry, { is_active: true }, 1), 403, 'SCOPE_DENIED');
  refused(await manager.patch(entry, { is_active: true }, 1), 409, 'STATE_TRANSITION_INVALID');

  const approved = ok(await owner.post(`${entry}/approve`, undefined, 1));
  assert.equal(approved.status, 'active');
  assert.equal(await allows(id, child.id, added.id), true);
  // Twice changes nothing.
  assert.deepEqual(ok(await manager.post(`${entry}/approve`, undefined, 1)), approved);

  const changed = ok(await parent.patch(entry, { phone: '+201000000001' }, 2));
  assert.equal(changed.status, 'pending_approval');
  assert.equal(await allows(id, child.id, added.id), false);
  // The manager looked at the details before that change.
  refused(await manager.post(`${entry}/approve`, undefined, 2), 409, 'VERSION_CONFLICT');
  ok(await manager.post(`${entry}/approve`, undefined, 3));

  assert.equal((await parent.delete(entry)).status, 204);
  assert.deepEqual(others(ok(await parent.get(listOf(child)))), []);
  assert.equal(await allows(id, child.id, added.id), false);
  refused(await manager.patch(entry, { full_name: 'x' }, 5), 404, 'RESOURCE_NOT_FOUND');
});

test('a manager’s entry counts at once, and can be switched off and on', async () => {
  const { id, manager, as, admit } = await nursery();
  const child = await admit();
  const first = ok(await manager.post(listOf(child), PERSON), 201);
  const entry = `${listOf(child)}/${first.id}`;
  assert.equal(first.status, 'active');
  const second = ok(await manager.post(listOf(child), { ...PERSON, full_name: 'Huda' }), 201);
  const off = ok(await manager.patch(entry, { is_active: false }, 1));
  assert.equal(off.status, 'inactive');
  assert.equal(await allows(id, child.id, first.id), false);
  assert.deepEqual(
    others(ok(await manager.get(listOf(child)))).map(({ id: pickup }) => pickup),
    [second.id, first.id],
    'active entries first',
  );
  assert.equal(ok(await manager.patch(entry, { is_active: true }, 2)).status, 'active');
  assert.equal(ok(await manager.patch(entry, { relationship: 'Driver' }, 3)).status, 'active');
  refused(
    await manager.patch(entry, { photo_media_id: randomUUID() }, 4),
    422,
    'VALIDATION_FAILED',
    '/photo_media_id',
  );
  const reception = await as('RECEPTIONIST', { branchId: child.branch_id });
  assert.equal(others(ok(await reception.get(listOf(child)))).length, 2);
  refused(await reception.post(listOf(child), PERSON), 403, 'PERMISSION_DENIED');
});

test('AC3 — the national id is encrypted, masked, and read in full only by a manager', async () => {
  const { id, room, manager, as, admit, parentOf } = await nursery();
  const child = await admit();
  const parent = await parentOf(child.id);
  const teacher = await as('TEACHER', { classroomId: room });
  const added = ok(await parent.post(listOf(child), PERSON), 201);
  assert.equal(added.national_id, null);
  assert.equal(added.national_id_masked, '••••4567');
  const [row] = await kf.sql('SELECT * FROM authorized_pickups WHERE id = $1', [added.id]);
  assert.ok(!JSON.stringify(row).includes(PERSON.national_id));

  const inFull = `${listOf(child)}?include=national_id`;
  for (const caller of [parent, teacher]) {
    assert.equal(others(ok(await caller.get(listOf(child))))[0].national_id, null);
    refused(await caller.get(inFull), 403, 'PERMISSION_DENIED');
  }
  assert.equal(others(ok(await manager.get(inFull)))[0].national_id, PERSON.national_id);
  const reads = await kf.sql(
    `SELECT actor_id, entity_id FROM audit_log WHERE tenant_id = $1 AND action = 'PICKUP-IDENTITY-READ'`,
    [id],
  );
  assert.deepEqual(reads, [{ actor_id: manager.user.id, entity_id: child.id }]);
});

test('AC2 — every change is audited and told to the primary guardians', async () => {
  const { id, manager, admit, guardiansOf } = await nursery();
  const child = await admit();
  const [{ guardian }] = await guardiansOf(child.id);
  const email = `${uniq('mona')}@example.test`;
  await kf.sql('UPDATE guardians SET email = $2 WHERE id = $1', [guardian.id, email]);

  const added = ok(await manager.post(listOf(child), PERSON), 201);
  const entry = `${listOf(child)}/${added.id}`;
  ok(await manager.patch(entry, { phone: '+201000000001' }, 1));
  ok(await manager.patch(entry, {}, 2));
  await manager.delete(entry);

  const audited = await kf.sql(
    `SELECT diff FROM audit_log WHERE tenant_id = $1 AND action = 'SEC-SAFE-003' AND entity_id = $2
     ORDER BY chain_seq`,
    [id, added.id],
  );
  assert.deepEqual(
    audited.map(({ diff }) => diff.status ?? null),
    [{ before: null, after: 'active' }, null, { before: 'active', after: 'removed' }],
  );
  assert.deepEqual(audited[1].diff.phone, { changed: true });

  const events = await eventsOf(id, 'PickupListChanged');
  assert.deepEqual(
    events.map(({ change }) => change),
    ['added', 'changed', 'removed'],
  );
  const mails = await kf.mail(email, 3);
  assert.ok(mails.every(({ Text }) => Text.includes(PERSON.full_name)));
  assert.ok(mails.some(({ Text }) => Text.includes('حُذف')));
  assert.ok(!mails.some(({ Text }) => Text.includes(PERSON.national_id)));
});

test('the approval queue holds what waits in the caller’s branches, page by page', async () => {
  const { id, manager, as, admit, parentOf } = await nursery();
  const owner = await as('OWNER');
  const child = await admit();
  const parent = await parentOf(child.id);
  const waiting = [];
  for (const name of ['One', 'Two', 'Three'])
    waiting.push(ok(await parent.post(listOf(child), { ...PERSON, full_name: name }), 201).id);
  ok(await manager.post(listOf(child), PERSON), 201);

  const queue = '/authorized-pickups?filter[status]=pending_approval';
  const page = await manager.get(`${queue}&limit=2`);
  const next = await manager.get(`${queue}&limit=2&cursor=${page.body.meta.next_cursor}`);
  assert.deepEqual(
    [...ok(page), ...ok(next)].map(({ pickup }) => pickup.id),
    waiting,
  );
  assert.deepEqual(ok(page)[0].child, { id: child.id, name: child.name });
  assert.equal(ok(page)[0].branch_id, child.branch_id);
  assert.equal(others(ok(await manager.get('/authorized-pickups'))).length, 4);
  const active = ok(await manager.get('/authorized-pickups?filter[status]=active'));
  assert.equal(others(active).length, 1);

  const elsewhere = await as('BRANCH_MANAGER', { branchId: await kf.branch(id) });
  assert.deepEqual(ok(await elsewhere.get(queue)), []);
  refused(await elsewhere.get(listOf(child)), 404, 'RESOURCE_NOT_FOUND');

  ok(await owner.post(`/children/${child.id}/withdraw`, { reason: 'moved' }, child.version));
  assert.deepEqual(ok(await manager.get(queue)), []);
});

test('an entry is reached only through its own child', async () => {
  const { manager, admit, parentOf } = await nursery();
  const [child, other] = [await admit(), await admit()];
  const parent = await parentOf(child.id);
  const theirs = ok(await manager.post(listOf(other), PERSON), 201);
  const through = `${listOf(child)}/${theirs.id}`;
  refused(await parent.patch(through, { full_name: 'x' }, 1), 404, 'RESOURCE_NOT_FOUND');
  refused(await parent.delete(through), 404, 'RESOURCE_NOT_FOUND');
  refused(await manager.post(`${through}/approve`, undefined, 1), 404, 'RESOURCE_NOT_FOUND');
  refused(await parent.get(listOf(other)), 404, 'RESOURCE_NOT_FOUND');
});

test('KF-S3-ATT-002 — a person may be let in until a day, and no longer', async () => {
  const { id, manager, admit } = await nursery();
  const child = await admit();
  const day = (offset) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
  const added = ok(await manager.post(listOf(child), { ...PERSON, valid_until: day(7) }), 201);
  assert.equal(added.valid_until, day(7));
  assert.equal(await allows(id, child.id, added.id), true);
  const entry = `${listOf(child)}/${added.id}`;
  ok(await manager.patch(entry, { valid_until: day(-2) }, 1));
  assert.equal((await decide(id, child.id, added.id)).refusal, 'EXPIRED');
  assert.equal(ok(await manager.patch(entry, { valid_until: null }, 2)).valid_until, null);
  assert.equal(await allows(id, child.id, added.id), true);
});

test('DISC-042 — a primary guardian may collect their child, once a manager agrees', async () => {
  const { id, branch, manager, as, admit, form, guardiansOf } = await nursery();
  const guardian = (name, is_primary, more = {}) => ({
    profile: { full_name: name, phone: '+201005556677', national_id: '28805051234599', ...more },
    relationship: 'FATHER',
    is_primary,
  });
  const entryOf = async (child, name) =>
    ok(await manager.get(`${listOf(child)}?include=national_id`)).find(
      (it) => it.full_name === name,
    );

  // A manager admits the child: the mother can collect it the same day, and gets no email.
  const child = await admit();
  const mother = await entryOf(child, 'Mona Ali');
  assert.deepEqual([mother.status, mother.relationship], ['active', 'الأم']);
  assert.equal(await allows(id, child.id, mother.id), true);
  assert.deepEqual(await eventsOf(id, 'PickupListChanged'), []);
  assert.equal((await kf.auditRows(id, 'SEC-SAFE-003')).length, 1);

  // A receptionist admits one: the entry waits like any other.
  const desk = await as('RECEPTIONIST', { branchId: branch });
  const second = ok(await desk.post('/children', form()), 201);
  const waiting = await entryOf(second, 'Mona Ali');
  assert.equal(waiting.status, 'pending_approval');
  assert.equal(await allows(id, second.id, waiting.id), false);
  ok(await manager.post(`${listOf(second)}/${waiting.id}/approve`, undefined, 1));
  assert.equal(await allows(id, second.id, waiting.id), true);

  // Any other guardian is not on the list, until they become a primary one.
  const link = `/children/${child.id}/guardians`;
  ok(await manager.post(link, guardian('Ali Omar', false)), 201);
  assert.equal(await entryOf(child, 'Ali Omar'), undefined);
  const father = (await guardiansOf(child.id)).find((it) => !it.is_primary).guardian;
  ok(await manager.patch(`${link}/${father.id}`, { is_primary: true }));
  const his = await entryOf(child, 'Ali Omar');
  assert.deepEqual(
    [his.status, his.national_id, his.national_id_masked],
    ['active', null, '••••4599'],
    'nobody reads the id of a guardian in full',
  );
  ok(await manager.patch(`${link}/${father.id}`, { is_primary: false }));
  assert.equal(await entryOf(child, 'Ali Omar'), undefined);
  assert.equal(await allows(id, child.id, his.id), false);

  // One who is unlinked is off the list too.
  ok(await manager.patch(`${link}/${father.id}`, { is_primary: true }));
  const again = await entryOf(child, 'Ali Omar');
  assert.equal((await manager.delete(`${link}/${father.id}`)).status, 204);
  assert.equal(await allows(id, child.id, again.id), false);
});
