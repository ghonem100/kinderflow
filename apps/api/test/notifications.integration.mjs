/**
 * KF-S4-FE-PAR-003 — the family hears of a published report, and everyone reads their own
 * notifications (API Contract §2.12). NEEDS POSTGRESQL AND REDIS.
 *
 * Run: pnpm --filter @kf/api test:auth
 */
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';

import { CommunicationWorkerModule } from '../dist/modules/communication/index.js';
import { OutboxWorkerModule } from '../dist/shared-kernel/outbox/outbox.module.js';
import { log } from './support/activities.mjs';
import { attendanceKit, noonZone } from './support/attendance.mjs';
import { authHarness } from './support/auth-harness.mjs';
import { nurseryKit, ok, refused } from './support/nursery.mjs';

const kf = authHarness();
const { nursery: anyNursery } = nurseryKit(kf);
const { gate } = attendanceKit(kf);
// With the worker in the same process.
before(() => kf.start([CommunicationWorkerModule, OutboxWorkerModule]));
after(() => kf.stop());
beforeEach(() => kf.clearRateLimits());

async function nursery() {
  const place = await anyNursery();
  await kf.sql('UPDATE branches SET timezone = $2 WHERE id = $1', [place.branch, noonZone()]);
  const child = await place.admit();
  return {
    ...place,
    child,
    parent: await place.parentOf(child.id),
    teacher: await place.as('TEACHER', { classroomId: place.room }),
    desk: await place.as('RECEPTIONIST', { branchId: place.branch }),
  };
}
async function publish(teacher, child) {
  const { date } = ok(await log(teacher, child, 'MOOD'), 201);
  const { id, version } = ok(await teacher.get(`/daily-reports?filter[date]=${date}`)).find(
    (it) => it.child.id === child.id,
  );
  const path = `/daily-reports/${id}`;
  const draft = ok(await teacher.post(`${path}/request-draft`, undefined, version));
  ok(await teacher.post(`${path}/open`));
  ok(await teacher.post(`${path}/approve`, undefined, draft.version));
  return { id, date };
}
/** The inbox once there are `count`. */
async function inbox(person, count, query = '') {
  for (let i = 0; ; i++) {
    const res = await person.get(`/notifications${query}`);
    if (ok(res).length >= count || i === 100) {
      assert.equal(res.body.data.length, count);
      return res.body;
    }
    await delay(100);
  }
}
const read = (person, ids) => person.post('/notifications/mark-read', { ids });

test('FE-PAR-003 — the family hears of the report, once, without what is in it', async () => {
  const { child, parent, teacher, admit, parentOf } = await nursery();
  const stranger = await parentOf((await admit()).id);
  const report = await publish(teacher, child);
  const { data, meta } = await inbox(parent, 1);
  const [{ id, created_at: createdAt, data: event, ...notice }] = data;
  assert.ok(id && Date.now() - Date.parse(createdAt) < 30_000);
  assert.deepEqual(notice, {
    type: 'ReportPublished',
    category: 'REPORTS',
    child: { id: child.id, name: child.name },
    read_at: null,
    acknowledged_at: null,
  });
  assert.equal(event.report_id, report.id);
  assert.doesNotMatch(JSON.stringify(event), /ليلى|Laila/, 'ids, no names');
  assert.deepEqual([meta.unread_count, meta.next_cursor], [1, null]);
  for (const person of [stranger, teacher]) assert.deepEqual((await inbox(person, 0)).data, []);
});

test('who does not want to hear of reports still hears of an arrival', async () => {
  const { id, child, parent, teacher, desk } = await nursery();
  await kf.sql(
    `INSERT INTO notification_preferences (tenant_id, user_id, category, channel, enabled)
     VALUES ($1, $2, 'REPORTS', 'IN_APP', false)`,
    [id, parent.user.id],
  );
  await publish(teacher, child);
  ok(await gate(desk, child, 'CHECK_IN'), 201);
  const { data } = await inbox(parent, 1);
  assert.equal(data[0].type, 'ChildCheckedIn');
});

test('read is read, only by the one it was for, and the newest is first', async () => {
  const { child, parent, teacher, desk } = await nursery();
  await publish(teacher, child);
  await inbox(parent, 1);
  ok(await gate(desk, child, 'CHECK_IN'), 201);
  const { data } = await inbox(parent, 2);
  const [newer, older] = data;
  assert.deepEqual([newer.type, older.type], ['ChildCheckedIn', 'ReportPublished']);

  const first = await inbox(parent, 1, '?limit=1');
  assert.equal(first.data[0].id, newer.id);
  assert.equal(first.meta.unread_count, 2, 'of all, not of this page');
  const cursor = encodeURIComponent(first.meta.next_cursor);
  assert.equal((await inbox(parent, 1, `?limit=1&cursor=${cursor}`)).data[0].id, older.id);

  assert.equal((await read(teacher, [older.id])).status, 204, 'passed over');
  assert.equal((await inbox(parent, 2)).meta.unread_count, 2);
  assert.equal((await read(parent, [older.id])).status, 204);
  const at = (await inbox(parent, 2)).data[1].read_at;
  assert.ok(at);
  assert.equal((await read(parent, [older.id, newer.id])).status, 204);
  const { data: all, meta } = await inbox(parent, 2);
  assert.deepEqual([all[1].read_at, meta.unread_count], [at, 0], 'the first time counts');
  await inbox(parent, 0, '?filter[unread]=true');
  await inbox(parent, 2, '?filter[unread]=false');
  refused(await parent.get('/notifications?filter[unread]=maybe'), 422, 'VALIDATION_FAILED');
  refused(await read(parent, []), 422, 'VALIDATION_FAILED');
});

test('a child who is out of reach is no longer named', async () => {
  const { child, parent, teacher } = await nursery();
  await publish(teacher, child);
  await inbox(parent, 1);
  await kf.sql('UPDATE children SET deleted_at = now() WHERE id = $1', [child.id]);
  assert.equal((await inbox(parent, 1)).data[0].child, null);
});
