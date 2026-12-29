/**
 * KF-S5-COMM-005 — who writes, approves and reads an announcement. NEEDS POSTGRESQL AND
 * REDIS.
 *
 * Run: pnpm --filter @kf/api test:auth
 */
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';

import { CommunicationWorkerModule } from '../dist/modules/communication/index.js';
import { OutboxWorkerModule } from '../dist/shared-kernel/outbox/outbox.module.js';
import { authHarness } from './support/auth-harness.mjs';
import { nurseryKit, ok, refused } from './support/nursery.mjs';

const kf = authHarness();
const { nursery } = nurseryKit(kf);
// With the worker in the same process.
before(() => kf.start([CommunicationWorkerModule, OutboxWorkerModule]));
after(() => kf.stop());
beforeEach(() => kf.clearRateLimits());

const to = (branch = null, room = null) => ({ branch_id: branch, classroom_id: room });
const textOf = (title) => ({ ar: { title, body: 'التفاصيل' }, en: null });
const write = (person, audience, more = {}) =>
  person.post('/announcements', { content: textOf('رحلة'), audience, ...more });
const path = ({ id }, rest = '') => `/announcements/${id}${rest}`;
const publish = (person, { id, version }) =>
  person.post(`/announcements/${id}/publish`, undefined, version);
const published = async (person, audience, more) =>
  ok(await publish(person, ok(await write(person, audience, more), 201)));
const idsFor = async (person, query = '') =>
  ok(await person.get(`/announcements${query}`)).map(({ id }) => id);
const told = (user) =>
  kf.sql(
    `SELECT * FROM notifications WHERE user_id = $1 AND channel = 'IN_APP'
        AND type = 'AnnouncementPublished' ORDER BY id`,
    [user.id],
  );
async function notices(user, count) {
  for (let i = 0; i < 150 && (await told(user)).length < count; i++) await delay(100);
  const rows = await told(user);
  assert.equal(rows.length, count);
  return rows;
}

test('AC1 — what a teacher writes is a draft until the branch manager publishes it', async () => {
  const { id, branch, room, admit, parentOf, manager, as } = await nursery();
  const teacher = await as('TEACHER', { classroomId: room });
  const desk = await as('RECEPTIONIST', { branchId: branch });
  const parent = await parentOf((await admit()).id);
  const draft = ok(await write(teacher, to(branch, room)), 201);
  assert.deepEqual([draft.status, draft.published_at], ['DRAFT', null]);
  refused(await publish(teacher, draft), 403);
  refused(await publish(parent, draft), 403);
  for (const person of [parent, desk]) {
    refused(await person.get(path(draft)), 404);
    assert.deepEqual(await idsFor(person), []);
  }

  assert.deepEqual(await idsFor(manager, '?filter[status]=DRAFT'), [draft.id]);
  const edited = ok(await manager.patch(path(draft), { content: textOf('نزهة') }, draft.version));
  refused(await publish(manager, draft), 409, 'VERSION_CONFLICT');
  assert.equal((await told(parent.user)).length, 0);
  const done = ok(await publish(manager, edited));
  assert.equal(done.status, 'PUBLISHED');
  assert.equal(done.author.id, teacher.user.id);
  const seen = ok(await parent.get(path(draft)));
  assert.equal(seen.content.ar.title, 'نزهة');
  assert.equal(seen.author, null);
  assert.deepEqual(await idsFor(desk), [draft.id]);
  const [notice] = await notices(parent.user, 1);
  assert.equal(notice.category, 'ANNOUNCEMENTS');
  assert.doesNotMatch(JSON.stringify(notice.data), /نزهة/);
  for (const action of ['CREATED', 'UPDATED', 'PUBLISHED'])
    assert.equal((await kf.auditRows(id, `ANNOUNCEMENT-${action}`)).length, 1, action);
});

test('AC2 — a published one never changes, and a correction follows it', async () => {
  const { branch, room, manager, as } = await nursery();
  const owner = await as('OWNER');
  const first = await published(manager, to(branch));
  const change = { content: textOf('x') };
  for (const person of [manager, owner])
    refused(
      await person.patch(path(first), change, first.version),
      409,
      'STATE_TRANSITION_INVALID',
    );
  refused(await publish(manager, first), 409, 'STATE_TRANSITION_INVALID');
  refused(await owner.delete(path(first)), 409, 'STATE_TRANSITION_INVALID');

  const second = await published(manager, to(branch), { follows_id: first.id });
  assert.equal(second.follows_id, first.id);
  const draft = ok(await write(manager, to(branch, room)), 201);
  refused(
    await write(manager, to(branch), { follows_id: draft.id }),
    422,
    undefined,
    '/follows_id',
  );
  refused(await manager.delete(path(draft)), 403);
  ok(await owner.delete(path(draft)), 204);
  refused(await owner.get(path(draft)), 404);
});

test('AC3 — an audience is no wider than what the author answers for', async () => {
  const { id, branch, room, manager, as } = await nursery();
  const [teacher, owner] = [await as('TEACHER', { classroomId: room }), await as('OWNER')];
  const elsewhere = await kf.branch(id);
  const otherRoom = await kf.classroom(id, branch);
  const stranger = await nursery();
  const tries = [
    [teacher, to()],
    [teacher, to(branch)],
    [teacher, to(branch, otherRoom)],
    [teacher, to(elsewhere, room)],
    [manager, to()],
    [manager, to(elsewhere)],
    [owner, to(stranger.branch)],
    [owner, to(branch, stranger.room)],
  ];
  for (const [person, audience] of tries)
    refused(await write(person, audience), 403, 'SCOPE_DENIED');
  for (const [person, audience] of [
    [manager, to(branch, otherRoom)],
    [owner, to()],
    [owner, to(elsewhere)],
  ])
    ok(await write(person, audience), 201);
  const mine = ok(await write(manager, to(branch)), 201);
  const wider = { audience: to(elsewhere) };
  refused(await manager.patch(path(mine), wider, mine.version), 403, 'SCOPE_DENIED');
  // A manager reads what the owner told everyone, and does not see or change its draft.
  const all = ok(await write(owner, to()), 201);
  refused(await manager.get(path(all)), 404);
  ok(await publish(owner, all));
  ok(await manager.get(path(all)));
  refused(await manager.patch(path(all), wider, all.version), 403, 'SCOPE_DENIED');
});

test('each family gets what is for it, the last published first', async () => {
  const { id, branch, room, admit, parentOf, manager, as } = await nursery();
  const owner = await as('OWNER');
  const otherRoom = await kf.classroom(id, branch);
  const elsewhere = await kf.branch(id);
  const parent = await parentOf((await admit()).id);
  const neighbour = await parentOf((await admit({ classroom_id: otherRoom })).id);
  const early = ok(await write(manager, to(branch, room)), 201);
  const forBranch = await published(manager, to(branch));
  const forNeighbour = await published(manager, to(branch, otherRoom));
  const forElsewhere = await published(owner, to(elsewhere));
  const forAll = await published(owner, to());
  // It was a draft for longer than the others.
  ok(await publish(manager, early));

  assert.deepEqual(await idsFor(parent), [early.id, forAll.id, forBranch.id]);
  assert.deepEqual(await idsFor(neighbour), [forAll.id, forNeighbour.id, forBranch.id]);
  refused(await parent.get(path(forElsewhere)), 404);
  await notices(parent.user, 3);
  await notices(neighbour.user, 3);
  const page = await parent.get('/announcements?limit=2');
  const cursor = encodeURIComponent(page.body.meta.next_cursor);
  assert.deepEqual(await idsFor(parent, `?limit=2&cursor=${cursor}`), [forBranch.id]);
  assert.equal((await told(manager.user)).length, 0);
});
