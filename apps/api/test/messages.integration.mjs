/**
 * KF-S5-COMM-002, -003 and -004 — who writes to whom, when it arrives and who reads it
 * (BR-18, FL-09). NEEDS POSTGRESQL AND REDIS.
 *
 * Run: pnpm --filter @kf/api test:auth
 */
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';

import { MessageDelivery } from '../dist/modules/communication/application/message-delivery.js';
import { CommunicationWorkerModule } from '../dist/modules/communication/index.js';
import { OutboxWorkerModule } from '../dist/shared-kernel/outbox/outbox.module.js';
import { authHarness } from './support/auth-harness.mjs';
import { nurseryKit, ok, refused } from './support/nursery.mjs';

const kf = authHarness();
const { nursery: anyNursery } = nurseryKit(kf);
// With the worker in the same process.
before(() => kf.start([CommunicationWorkerModule, OutboxWorkerModule]));
after(() => kf.stop());
beforeEach(() => kf.clearRateLimits());

/** `HH:MM` in Cairo, some minutes from now. */
const inCairo = (minutes) =>
  new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Cairo',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(new Date(Date.now() + minutes * 60_000));

async function nursery({ quiet = false } = {}) {
  const place = await anyNursery();
  await kf.sql(`UPDATE branches SET timezone = 'Africa/Cairo' WHERE id = $1`, [place.branch]);
  const setQuiet = (isQuiet) =>
    kf.sql(
      `UPDATE tenant_settings SET quiet_hours_start = $2::time, quiet_hours_end = $3::time
        WHERE tenant_id = $1`,
      [place.id, ...(isQuiet ? [inCairo(-60), inCairo(120)] : [inCairo(120), inCairo(240)])],
    );
  await setQuiet(quiet);
  const child = await place.admit();
  return {
    ...place,
    setQuiet,
    child,
    parent: await place.parentOf(child.id),
    teacher: await place.as('TEACHER', { classroomId: place.room }),
    desk: await place.as('RECEPTIONIST', { branchId: place.branch }),
  };
}
const open = (person, child, kind, other) =>
  person.post('/conversations', {
    child_id: child.id,
    kind,
    ...(other && { person_id: other.user.id }),
  });
const withTeacher = async ({ parent, child, teacher }) =>
  ok(await open(parent, child, 'TEACHER', teacher), 201);
const path = ({ id }, rest = '') => `/conversations/${id}${rest}`;
const send = (person, conversation, body = 'Hello', id = randomUUID()) =>
  person.post(path(conversation, '/messages'), { client_message_id: id, body });
const bodies = async (person, conversation) =>
  ok(await person.get(path(conversation, '/messages'))).map(({ body }) => body);
const seenBy = async (person, conversation) => ok(await person.get(path(conversation)));
const told = (user) =>
  kf.sql(`SELECT * FROM notifications WHERE user_id = $1 AND type = 'MessageSent' ORDER BY id`, [
    user.id,
  ]);
async function notices(user, count) {
  for (let i = 0; i < 150 && (await told(user)).length < count; i++) await delay(100);
  const rows = await told(user);
  assert.equal(rows.length, count);
  return rows;
}

test('COMM-002 AC1 — a parent reaches the teachers of the classroom and the office, nobody else', async () => {
  const place = await nursery();
  const { id, branch, child, parent, teacher, desk, manager, as } = place;
  const stranger = await as('TEACHER', { classroomId: await kf.classroom(id, branch) });
  const contacts = async (person) =>
    ok(await person.get(`/children/${child.id}/message-contacts`)).map((it) => [
      it.kind,
      it.person?.id ?? null,
    ]);
  assert.deepEqual(await contacts(parent), [
    ['TEACHER', teacher.user.id],
    ['OFFICE', null],
  ]);
  assert.deepEqual(await contacts(teacher), [['TEACHER', parent.user.id]]);
  assert.deepEqual(await contacts(desk), [['OFFICE', parent.user.id]]);
  assert.deepEqual(await contacts(manager), []);

  for (const [kind, other] of [
    ['TEACHER', stranger],
    ['TEACHER', manager],
    ['TEACHER', undefined],
    ['OFFICE', teacher],
  ])
    refused(await open(parent, child, kind, other), 422, 'CONVERSATION_NOT_ALLOWED');
  refused(await open(stranger, child, 'TEACHER', parent), 404);
  refused(await open(manager, child, 'OFFICE', parent), 422, 'CONVERSATION_NOT_ALLOWED');
  refused(await open(teacher, child, 'OFFICE', parent), 422, 'CONVERSATION_NOT_ALLOWED');

  const conversation = await withTeacher(place);
  assert.deepEqual(
    [conversation.status, conversation.can_send, conversation.content_access],
    ['OPEN', true, 'participant'],
  );
  // The same one, whoever opens it.
  assert.equal(ok(await open(teacher, child, 'TEACHER', parent), 201).id, conversation.id);
  const office = ok(await open(parent, child, 'OFFICE'), 201);
  assert.equal(ok(await open(desk, child, 'OFFICE', parent), 201).id, office.id);

  // The desk has nothing to do with what a teacher and a parent write, nor the other way round.
  refused(await desk.get(path(conversation)), 404);
  refused(await teacher.get(path(office)), 404);
  const other = await place.admit({ name: { ar: 'عمر', en: 'Omar' } });
  const otherParent = await place.parentOf(other.id);
  refused(await otherParent.get(path(conversation)), 404);
  refused(await send(otherParent, conversation), 404);
  assert.deepEqual(ok(await otherParent.get('/conversations')), []);
});

test('DISC-047 — the branch manager answers the office while there is no reception', async () => {
  const place = await nursery();
  const { id, branch, child, parent, teacher, desk, manager, as } = place;
  const talk = await withTeacher(place);
  ok(await send(parent, talk, 'TO-THE-TEACHER'), 201);
  const office = ok(await open(parent, child, 'OFFICE'), 201);
  ok(await send(parent, office, 'Is Monday a holiday?'), 201);
  await notices(desk.user, 1);
  const access = async (person, it) => {
    const { content_access: content, can_send: canSend } = await seenBy(person, it);
    return [content, canSend];
  };
  assert.deepEqual(await access(manager, office), ['none', false], 'the reception does');
  refused(await send(manager, office), 403, 'SCOPE_DENIED');

  const set = (person, status) =>
    kf.sql('UPDATE users SET status = $2::user_status WHERE id = $1', [person.user.id, status]);
  await set(desk, 'DEACTIVATED');
  assert.deepEqual(await access(manager, office), ['participant', true]);
  assert.deepEqual(await bodies(manager, office), ['Is Monday a holiday?']);
  ok(await send(manager, office, 'No.'), 201);
  await notices(parent.user, 1);
  ok(await send(parent, office, 'Thanks'), 201);
  await notices(manager.user, 1);
  // Nothing else opens: neither what a teacher reads, nor another branch, nor the owner.
  assert.deepEqual(await access(manager, talk), ['none', false]);
  refused(await manager.get(path(talk, '/messages')), 403, 'SCOPE_DENIED');
  refused(await send(manager, talk), 403, 'SCOPE_DENIED');
  assert.deepEqual(await access(await as('OWNER'), office), ['none', false]);
  const elsewhere = await as('BRANCH_MANAGER', { branchId: await kf.branch(id) });
  refused(await elsewhere.get(path(office)), 404);
  refused(await open(manager, child, 'OFFICE', parent), 422, 'CONVERSATION_NOT_ALLOWED');

  // A new reception takes it over at once.
  const next = await as('RECEPTIONIST', { branchId: branch });
  assert.deepEqual(await access(next, office), ['participant', true]);
  assert.deepEqual(await access(manager, office), ['none', false]);
  refused(await manager.get(path(office, '/messages')), 403, 'SCOPE_DENIED');

  // With neither of them, nobody would read it.
  for (const person of [next, manager]) await set(person, 'DEACTIVATED');
  assert.deepEqual(
    ok(await parent.get(`/children/${child.id}/message-contacts`)).map((it) => it.person?.id),
    [teacher.user.id],
  );
  refused(await open(parent, child, 'OFFICE'), 422, 'CONVERSATION_NOT_ALLOWED');
  assert.deepEqual(await access(parent, office), ['participant', false]);
  refused(await send(parent, office), 422, 'CONVERSATION_NOT_ALLOWED');
});

test('COMM-002 AC2 — a teacher who leaves the classroom loses it, and the next one starts anew', async () => {
  const place = await nursery();
  const { room, child, parent, teacher, as } = place;
  const old = await withTeacher(place);
  ok(await send(parent, old, 'SECRET-OF-THE-FAMILY'), 201);
  await kf.sql('DELETE FROM user_roles WHERE user_id = $1', [teacher.user.id]);
  const id = randomUUID();
  const next = await as('TEACHER', { classroomId: room });
  assert.ok([403, 404].includes((await teacher.get(path(old))).status));
  refused(await next.get(path(old)), 404);
  assert.deepEqual(ok(await next.get('/conversations')), []);

  const mine = await seenBy(parent, old);
  assert.deepEqual([mine.status, mine.can_send], ['CLOSED', false]);
  assert.deepEqual(await bodies(parent, old), ['SECRET-OF-THE-FAMILY']);
  refused(await send(parent, old, 'x', id), 422, 'CONVERSATION_NOT_ALLOWED');
  const fresh = ok(await open(parent, child, 'TEACHER', next), 201);
  assert.notEqual(fresh.id, old.id);
  assert.deepEqual(await bodies(next, fresh), []);
});

test('a guardian who was unlinked loses it, and nobody writes to them any more', async () => {
  const place = await nursery();
  const { parent, teacher } = place;
  const conversation = await withTeacher(place);
  await kf.sql('UPDATE guardians SET user_id = NULL WHERE user_id = $1', [parent.user.id]);
  refused(await parent.get(path(conversation)), 404);
  assert.equal((await seenBy(teacher, conversation)).status, 'CLOSED');
  refused(await send(teacher, conversation), 422, 'CONVERSATION_NOT_ALLOWED');
});

test('messages arrive, are counted, read and told once', async () => {
  const place = await nursery();
  const { parent, teacher, child } = place;
  const conversation = await withTeacher(place);
  const key = randomUUID();
  const first = ok(await send(parent, conversation, 'One', key), 201);
  assert.deepEqual(
    [first.status, first.queued_until, first.is_mine, first.body],
    ['DELIVERED', null, true, 'One'],
  );
  assert.equal(ok(await send(parent, conversation, 'One', key), 201).id, first.id);
  const second = ok(await send(parent, conversation, 'Two'), 201);
  assert.deepEqual(await bodies(teacher, conversation), ['Two', 'One']);
  assert.equal((await seenBy(teacher, conversation)).unread_count, 2);
  assert.equal((await seenBy(parent, conversation)).unread_count, 0);

  refused(await teacher.post(path(conversation, '/read'), { message_id: randomUUID() }), 404);
  const read = (message) => teacher.post(path(conversation, '/read'), { message_id: message.id });
  ok(await read(first), 204);
  assert.equal((await seenBy(teacher, conversation)).unread_count, 1);
  ok(await read(second), 204);
  const [latest] = ok(await parent.get(path(conversation, '/messages')));
  assert.equal(latest.status, 'READ');

  const heard = await notices(teacher.user, 2);
  assert.equal(heard[0].category, 'MESSAGES');
  assert.doesNotMatch(JSON.stringify(heard), /One|Two/, 'a notification holds no text');
  assert.equal((await told(parent.user)).length, 0);

  // The same key in another conversation is a mistake of the client.
  const office = ok(await open(parent, child, 'OFFICE'), 201);
  refused(await send(parent, office, 'One', key), 422, 'VALIDATION_FAILED', '/client_message_id');
  // The latest message first, whichever conversation is older.
  const order = async () => ok(await parent.get('/conversations')).map(({ id }) => id);
  assert.deepEqual(await order(), [office.id, conversation.id]);
  ok(await send(teacher, conversation, 'Three'), 201);
  assert.deepEqual(await order(), [conversation.id, office.id]);
  const page = await parent.get('/conversations?limit=1');
  const cursor = encodeURIComponent(page.body.meta.next_cursor);
  const rest = ok(await parent.get(`/conversations?limit=1&cursor=${cursor}`));
  assert.deepEqual(
    rest.map(({ id }) => id),
    [office.id],
  );
  assert.deepEqual(ok(await parent.get(`/conversations?filter[child_id]=${randomUUID()}`)), []);
  const messages = await parent.get(path(conversation, '/messages?limit=2'));
  assert.deepEqual(
    messages.body.data.map(({ body }) => body),
    ['Three', 'Two'],
  );
});

test('COMM-003 AC1 — in the quiet hours a parent’s message waits, a teacher’s does not', async () => {
  const place = await nursery({ quiet: true });
  const { parent, teacher, desk, child } = place;
  const conversation = await withTeacher(place);
  const { delivers_at: arrival } = await seenBy(parent, conversation);
  const message = ok(await send(parent, conversation, 'Good night'), 201);
  assert.deepEqual([message.status, message.queued_until], ['QUEUED', arrival]);
  const wait = Date.parse(message.queued_until) - Date.now();
  assert.ok(wait > 118 * 60_000 && wait <= 120 * 60_000, `${wait}`);
  assert.deepEqual(await bodies(parent, conversation), ['Good night']);

  const forTeacher = await seenBy(teacher, conversation);
  assert.deepEqual(
    [forTeacher.last_message_at, forTeacher.unread_count, forTeacher.delivers_at],
    [null, 0, null],
  );
  assert.deepEqual(await bodies(teacher, conversation), []);
  assert.equal(await kf.app.get(MessageDelivery).deliverDue(), 0);

  // The other directions ring nobody's phone at home, or are for the office.
  assert.equal(ok(await send(teacher, conversation, 'Bye'), 201).status, 'DELIVERED');
  const office = ok(await open(parent, child, 'OFFICE'), 201);
  assert.equal(ok(await send(parent, office), 201).status, 'DELIVERED');
  await notices(desk.user, 1);
  assert.equal((await told(teacher.user)).length, 0);

  // The night is over. A message never changes, so the clock is what has to.
  await kf.sql('ALTER TABLE messages DISABLE TRIGGER messages_guard');
  await kf.sql(`UPDATE messages SET deliver_at = now() - interval '1 second' WHERE id = $1`, [
    message.id,
  ]);
  await kf.sql('ALTER TABLE messages ENABLE TRIGGER messages_guard');
  assert.deepEqual(await bodies(teacher, conversation), ['Bye', 'Good night']);
  await kf.app.get(MessageDelivery).deliverDue();
  await kf.app.get(MessageDelivery).deliverDue();
  await notices(teacher.user, 1);
});

test('COMM-003 AC2 — an author recalls a message for 15 minutes', async () => {
  const place = await nursery({ quiet: true });
  const { parent, teacher, desk, child } = place;
  const conversation = await withTeacher(place);
  const recall = (person, where, message) =>
    person.post(path(where, `/messages/${message.id}/recall`));
  const waiting = ok(await send(parent, conversation, 'Waits'), 201);
  assert.ok(Date.parse(waiting.recallable_until) > Date.now());
  const gone = ok(await recall(parent, conversation, waiting));
  assert.deepEqual([gone.body, gone.recallable_until], [null, null]);
  assert.ok(gone.recalled_at);
  assert.deepEqual(ok(await recall(parent, conversation, waiting)), gone);

  const office = ok(await open(parent, child, 'OFFICE'), 201);
  const arrived = ok(await send(parent, office, 'Arrived'), 201);
  assert.deepEqual(await bodies(desk, office), ['Arrived']);
  refused(await recall(desk, office, arrived), 404);
  refused(await recall(parent, conversation, arrived), 404);
  ok(await recall(parent, office, arrived));
  assert.deepEqual(await bodies(desk, office), []);
  assert.equal((await seenBy(desk, office)).last_message_at, null);
  assert.deepEqual(await bodies(parent, office), [null]);

  const [{ id: old }] = await kf.sql(
    `INSERT INTO messages (tenant_id, conversation_id, sender_id, from_parent, client_message_id,
                           body, deliver_at, announced_at, created_at)
     VALUES ($1, $2, $3, false, $4, 'Old', now(), now(), now() - interval '16 minutes')
     RETURNING id`,
    [place.id, conversation.id, teacher.user.id, randomUUID()],
  );
  refused(await recall(teacher, conversation, { id: old }), 409, 'STATE_TRANSITION_INVALID');
});

test('COMM-004 — an owner sees that they write, and what only with an incident, on record', async () => {
  const place = await nursery();
  const { id, parent, teacher, child, manager, as } = place;
  const conversation = await withTeacher(place);
  ok(await send(parent, conversation, 'SECRET-TEXT'), 201);
  const owner = await as('OWNER');
  for (const person of [owner, manager]) {
    const list = await person.get('/conversations');
    const [seen] = ok(list);
    assert.deepEqual(
      [seen.id, seen.content_access, seen.can_send, seen.unread_count],
      [conversation.id, 'none', false, 0],
    );
    assert.ok(seen.last_message_at);
    assert.doesNotMatch(JSON.stringify(list.body), /SECRET/);
    refused(await person.get(path(conversation, '/messages')), 403, 'SCOPE_DENIED');
    refused(await person.post(path(conversation, '/read'), { message_id: randomUUID() }), 403);
    refused(await send(person, conversation), 403);
  }

  const incidentOf = async (about) =>
    ok(
      await teacher.post(
        '/incidents',
        {
          children: [{ child_id: about.id, description: 'Fell.' }],
          type: 'FALL',
          severity: 'MINOR',
          occurred_at: new Date().toISOString(),
        },
        undefined,
        { 'idempotency-key': randomUUID() },
      ),
      201,
    )[0].id;
  const escalate = (person, incidentId) =>
    person.post(path(conversation, '/escalate'), {
      incident_id: incidentId,
      reason: 'A complaint',
    });
  refused(await escalate(owner, undefined), 422, 'VALIDATION_FAILED');
  const elsewhere = await place.admit({ name: { ar: 'عمر', en: 'Omar' } });
  refused(await escalate(owner, await incidentOf(elsewhere)), 422, undefined, '/incident_id');
  const incident = await incidentOf(child);
  for (const person of [parent, teacher])
    refused(await escalate(person, incident), 403, 'SCOPE_DENIED');

  const escalation = ok(await escalate(owner, incident), 201);
  const lasts = Date.parse(escalation.expires_at) - Date.now();
  assert.ok(lasts > 59 * 60_000 && lasts <= 60 * 60_000);
  assert.deepEqual(await bodies(owner, conversation), ['SECRET-TEXT']);
  assert.deepEqual(await bodies(owner, conversation), ['SECRET-TEXT']);
  assert.equal((await seenBy(owner, conversation)).content_access, 'escalated');
  const log = await kf.auditRows(id, 'SEC-MSG-001');
  assert.deepEqual(
    log.map(({ diff, entity_id: about }) => [diff.step.after, diff.incident_id.after, about]),
    ['escalated', 'viewed', 'viewed'].map((step) => [step, incident, conversation.id]),
  );
  // It is the owner's alone, and it ends.
  refused(await manager.get(path(conversation, '/messages')), 403, 'SCOPE_DENIED');
  await kf.sql('ALTER TABLE conversation_escalations DISABLE TRIGGER USER');
  await kf.sql('UPDATE conversation_escalations SET expires_at = now() WHERE tenant_id = $1', [id]);
  await kf.sql('ALTER TABLE conversation_escalations ENABLE TRIGGER USER');
  refused(await owner.get(path(conversation, '/messages')), 403, 'SCOPE_DENIED');
  const other = await as('BRANCH_MANAGER', { branchId: await kf.branch(id) });
  refused(await other.get(path(conversation)), 404);
});
