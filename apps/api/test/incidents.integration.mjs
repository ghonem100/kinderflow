/**
 * KF-S5-COMM-006, KF-S5-COMM-007 — an incident from the classroom to the family (BR-14).
 * NEEDS POSTGRESQL, REDIS AND MAILPIT.
 *
 * Run: pnpm --filter @kf/api test:auth
 */
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';

import { CommunicationWorkerModule } from '../dist/modules/communication/index.js';
import { MailWorkerModule } from '../dist/shared-kernel/mail/mail.module.js';
import { OutboxWorkerModule } from '../dist/shared-kernel/outbox/outbox.module.js';
import { uniq } from './isolation/coverage.mjs';
import { authHarness } from './support/auth-harness.mjs';
import { nurseryKit, ok, refused } from './support/nursery.mjs';

const kf = authHarness();
const { nursery: anyNursery, eventsOf } = nurseryKit(kf);
// With the worker in the same process.
before(() => kf.start([CommunicationWorkerModule, MailWorkerModule, OutboxWorkerModule]));
after(() => kf.stop());
beforeEach(() => kf.clearRateLimits());

const LAILA = { ar: 'ليلى أحمد', en: 'Laila Ahmed' };
const OMAR = { ar: 'عمر خالد', en: 'Omar Khaled' };
const minutesAgo = (minutes) => new Date(Date.now() - minutes * 60_000).toISOString();

async function nursery() {
  const place = await anyNursery();
  const teacher = await place.as('TEACHER', { classroomId: place.room });
  /** A child whose mother has an account and an address. */
  const family = async (name = LAILA, more = {}) => {
    const email = `${uniq('mother')}@example.test`;
    const child = await place.admit({
      name,
      guardians: [
        {
          profile: { full_name: 'Mona Ali', phone: '+201001234567', email },
          relationship: 'MOTHER',
          is_primary: true,
        },
      ],
      ...more,
    });
    return { child, email, parent: await place.parentOf(child.id) };
  };
  return { ...place, teacher, family };
}
const formOf = (children, more = {}) => ({
  children: children.map((child) =>
    child.child_id ? child : { child_id: child.id, description: 'Fell in the garden.' },
  ),
  type: 'FALL',
  severity: 'MINOR',
  occurred_at: minutesAgo(10),
  ...more,
});
const file = (person, children, more, key = randomUUID()) =>
  person.post('/incidents', formOf(children, more), undefined, { 'idempotency-key': key });
const filed = async (...args) => ok(await file(...args), 201)[0];
const path = ({ id }, rest = '') => `/incidents/${id}${rest}`;
const versionOf = (incident) => incident.review.version;
const approve = (person, incident) =>
  person.post(path(incident, '/approve'), undefined, versionOf(incident));
const call = (person, incident, guardianId, more = {}) =>
  person.post(path(incident, '/contacts'), {
    guardian_id: guardianId,
    outcome: 'REACHED',
    contacted_at: minutesAgo(5),
    ...more,
  });
const close = (person, incident, version = versionOf(incident)) =>
  person.post(path(incident, '/close'), { note: 'Talked to the mother' }, version);
const told = (user) =>
  kf.sql(
    `SELECT * FROM notifications WHERE user_id = $1 AND channel = 'IN_APP' AND type LIKE 'Incident%' ORDER BY id`,
    [user.id],
  );
async function notices(user, count) {
  for (let i = 0; i < 150 && (await told(user)).length < count; i++) await delay(100);
  const rows = await told(user);
  assert.equal(rows.length, count, rows.map(({ type }) => type).join());
  return rows;
}
async function reaches(person, incident, status) {
  for (let i = 0; i < 150; i++) {
    const seen = ok(await person.get(path(incident)));
    if (seen.status === status) return seen;
    await delay(100);
  }
  throw new Error(`it never became ${status}`);
}
const trail = async (tenantId, { id }) =>
  (await kf.auditRows(tenantId, 'SEC-SAFE-002'))
    .filter((row) => row.entity_id === id)
    .map(({ diff }) => diff.status?.after ?? null);

test('COMM-006 AC1 — two children are two records, and neither names the other', async () => {
  const { id, teacher, manager, family } = await nursery();
  const [laila, omar] = [await family(), await family(OMAR)];
  const text = (child, description) => ({ child_id: child.id, description });
  const named = [
    text(laila.child, 'Collided with another child.'),
    text(omar.child, 'اصطدم بليلى أثناء اللعب'),
  ];
  const res = await file(teacher, named);
  refused(res, 422, 'VALIDATION_FAILED', '/children/1/description');
  assert.equal(res.body.errors[0].code, 'names_other_child');
  assert.equal((await eventsOf(id, 'IncidentFiled')).length, 0, 'nothing was filed');

  named[1] = text(omar.child, 'اصطدم بطفل آخر');
  const [a, b] = ok(await file(teacher, named), 201);
  assert.deepEqual([a.child.id, b.child.id], [laila.child.id, omar.child.id]);
  assert.notEqual(a.id, b.id);
  // Neither says that there is another record, to nobody.
  assert.ok(!JSON.stringify(a).includes(omar.child.id) && !JSON.stringify(a).includes(b.id));
  assert.equal((await eventsOf(id, 'IncidentFiled')).length, 2);
  refused(
    await manager.patch(path(a), { actions_taken: 'Separated from Omar' }, versionOf(a)),
    422,
    'VALIDATION_FAILED',
    '/actions_taken',
  );

  for (const incident of [a, b]) ok(await approve(manager, incident));
  ok(await laila.parent.get(path(a)));
  refused(await laila.parent.get(path(b)), 404);
  const list = await laila.parent.get('/incidents');
  assert.deepEqual(
    ok(list).map((it) => it.id),
    [a.id],
  );
  assert.doesNotMatch(JSON.stringify(list.body), /عمر|Omar/);
});

test('the same request twice files once, also when the first answer is forgotten', async () => {
  const { id, teacher, family } = await nursery();
  const { child } = await family();
  const [form, key] = [formOf([child]), randomUUID()];
  const post = () => teacher.post('/incidents', form, undefined, { 'idempotency-key': key });
  const first = ok(await post(), 201);
  assert.deepEqual(ok(await post(), 201), first);
  await kf.forgetReplies();
  assert.deepEqual(ok(await post(), 201), first, 'known by its filing');
  assert.equal((await eventsOf(id, 'IncidentFiled')).length, 1);
  refused(await teacher.post('/incidents', form), 400);
});

test('COMM-006 — the family sees it only after the approval, and nothing of the review', async () => {
  const { id, teacher, manager, family } = await nursery();
  const { child, email, parent } = await family();
  const incident = await filed(teacher, [child]);
  assert.deepEqual([incident.status, incident.approved_at], ['FILED', null]);
  const [notice] = await notices(manager.user, 1);
  assert.deepEqual([notice.type, notice.category], ['IncidentFiled', 'INCIDENTS']);
  assert.doesNotMatch(JSON.stringify(notice.data), /Laila|ليلى|garden/);

  refused(await parent.get(path(incident)), 404);
  refused(await parent.post(path(incident, '/acknowledge')), 404);
  assert.deepEqual(ok(await parent.get('/incidents')), []);
  refused(await approve(teacher, incident), 403);

  const edited = ok(
    await manager.patch(path(incident), { description: 'Slipped.' }, versionOf(incident)),
  );
  assert.deepEqual([edited.status, edited.description], ['UNDER_REVIEW', 'Slipped.']);
  refused(await approve(manager, incident), 409, 'VERSION_CONFLICT');
  assert.equal(ok(await approve(manager, edited)).status, 'APPROVED');

  const [heard] = await notices(parent.user, 1);
  assert.deepEqual([heard.type, heard.category], ['IncidentApproved', 'INCIDENTS']);
  const seen = await reaches(parent, incident, 'NOTIFIED');
  assert.deepEqual([seen.description, seen.review], ['Slipped.', null]);
  assert.ok(seen.notified_at);
  assert.deepEqual(await kf.mail(email, 0), [], 'a minor one is not mailed');
  const now = ok(await manager.get(path(incident)));
  refused(
    await manager.patch(path(incident), { description: 'x' }, versionOf(now)),
    409,
    'STATE_TRANSITION_INVALID',
  );
  assert.deepEqual(await trail(id, incident), ['FILED', 'APPROVED', 'NOTIFIED']);
  assert.equal((await kf.auditRows(id, 'INCIDENT-UPDATED')).length, 1);
  const log = JSON.stringify(await kf.sql('SELECT diff FROM audit_log WHERE tenant_id = $1', [id]));
  assert.doesNotMatch(log, /Slipped|garden/, 'what happened stays out of the log');
});

test('COMM-007 AC1 — a guardian acknowledges with a time and a channel, once', async () => {
  const { id, teacher, manager, family } = await nursery();
  const { child, parent } = await family();
  const incident = await filed(teacher, [child]);
  ok(await approve(manager, incident));
  await reaches(parent, incident, 'NOTIFIED');
  const pending = async () =>
    ok(await manager.get('/incidents?filter[unacknowledged]=true')).map((it) => it.id);
  assert.deepEqual(await pending(), [incident.id]);

  refused(await manager.post(path(incident, '/acknowledge')), 403);
  const seen = ok(await parent.post(path(incident, '/acknowledge')));
  assert.equal(seen.status, 'ACKNOWLEDGED');
  assert.equal(seen.acknowledged_by_me, true);
  const [receipt] = seen.acknowledgments;
  assert.deepEqual([receipt.guardian_name, receipt.channel], ['Mona Ali', 'IN_APP']);
  assert.ok(Date.now() - Date.parse(receipt.acknowledged_at) < 60_000);
  assert.deepEqual(ok(await parent.post(path(incident, '/acknowledge'))), seen);
  assert.deepEqual(await pending(), []);
  assert.deepEqual(await trail(id, incident), ['FILED', 'APPROVED', 'NOTIFIED', 'ACKNOWLEDGED']);
  const rows = await notices(manager.user, 2);
  assert.ok(rows.some(({ type }) => type === 'IncidentAcknowledged'));
  assert.equal(ok(await manager.get(path(incident))).acknowledged_by_me, false);
});

test('COMM-006 AC2 — a serious one is mailed, and closed only after a call', async () => {
  const { id, teacher, manager, family } = await nursery();
  const { child, email, parent } = await family();
  // Nobody can switch this one off.
  await kf.sql(
    `INSERT INTO notification_preferences (tenant_id, user_id, category, channel, enabled)
     VALUES ($1, $2, 'INCIDENTS', 'IN_APP', false)`,
    [id, parent.user.id],
  );
  const incident = await filed(teacher, [child], { severity: 'SERIOUS' });
  assert.equal((await notices(manager.user, 1))[0].category, 'SAFETY');
  const [toManager] = await kf.mail(manager.user.email, 1);
  assert.match(toManager.Text, /قائمة المراجعة/);
  const early = await close(manager, incident);
  refused(early, 422, 'VALIDATION_FAILED');
  assert.equal(early.body.errors[0].code, 'contact_required');

  ok(await approve(manager, incident));
  assert.equal((await notices(parent.user, 1))[0].category, 'SAFETY');
  const [mail] = await kf.mail(email, 1);
  assert.match(mail.Subject, /تنبيه سلامة/);
  assert.doesNotMatch(mail.Text, /garden/, 'an email does not say what happened');
  const { review } = await reaches(manager, incident, 'NOTIFIED');

  refused(await call(teacher, incident, parent.guardianId), 403);
  refused(await call(manager, incident, randomUUID()), 422, 'VALIDATION_FAILED', '/guardian_id');
  const before = { contacted_at: minutesAgo(30) };
  refused(
    await call(manager, incident, parent.guardianId, before),
    422,
    undefined,
    '/contacted_at',
  );
  ok(await call(manager, incident, parent.guardianId, { outcome: 'MISSED' }), 201);
  refused(await close(manager, incident, review.version), 422);
  const { review: after } = ok(await call(manager, incident, parent.guardianId), 201);
  assert.deepEqual(
    after.contacts.map(({ outcome }) => outcome),
    ['MISSED', 'REACHED'],
  );
  const closed = ok(await close(manager, incident, after.version));
  assert.deepEqual([closed.status, closed.review.close_note], ['CLOSED', 'Talked to the mother']);
  refused(await call(manager, incident, parent.guardianId), 409, 'STATE_TRANSITION_INVALID');
  for (const [action, count] of [
    ['INCIDENT-CONTACT-RECORDED', 2],
    ['INCIDENT-CLOSED', 1],
  ])
    assert.equal((await kf.auditRows(id, action)).length, count, action);

  // The family can still say that it read it.
  const seen = ok(await parent.post(path(incident, '/acknowledge')));
  assert.deepEqual([seen.status, seen.acknowledged_by_me, seen.review], ['CLOSED', true, null]);
});

test('one that was closed without an approval never reaches the family', async () => {
  const { teacher, manager, family } = await nursery();
  const { child, parent } = await family();
  const incident = await filed(teacher, [child]);
  ok(await close(manager, incident));
  refused(await parent.get(path(incident)), 404);
  refused(await approve(manager, incident), 409, 'STATE_TRANSITION_INVALID');
  assert.equal((await told(parent.user)).length, 0);
});

test('who files and who reads: the teacher of the classroom, and nobody else’s', async () => {
  const { id, branch, teacher, manager, as, family } = await nursery();
  const { child } = await family();
  const incident = await filed(teacher, [child]);
  const room = await kf.classroom(id, branch);
  const otherTeacher = await as('TEACHER', { classroomId: room });
  refused(await file(otherTeacher, [child]), 404);
  refused(await otherTeacher.get(path(incident)), 404);
  assert.deepEqual(ok(await otherTeacher.get('/incidents')), []);
  const elsewhere = await as('BRANCH_MANAGER', { branchId: await kf.branch(id) });
  refused(await approve(elsewhere, incident), 404);
  ok(await (await as('OWNER')).get(path(incident)));

  // The other way round: a second family, whose parent tries to file and to read.
  const { parent } = await family(OMAR);
  refused(await file(parent, [child]), 403);
  refused(await parent.get(path(incident)), 404);
  refused(
    await file(teacher, [child], { occurred_at: new Date(Date.now() + 3_600_000).toISOString() }),
    422,
    'VALIDATION_FAILED',
    '/occurred_at',
  );
  const { id: later } = await filed(manager, [child], { type: 'BITE', severity: 'SERIOUS' });
  const list = async (query) => ok(await manager.get(`/incidents?${query}`)).map((it) => it.id);
  assert.deepEqual(await list(''), [later, incident.id]);
  assert.deepEqual(await list('filter[waiting]=true'), [incident.id, later], 'the oldest first');
  assert.deepEqual(await list('filter[severity]=SERIOUS'), [later]);
  assert.deepEqual(await list(`filter[branch_id]=${randomUUID()}`), []);
  const page = await manager.get('/incidents?filter[waiting]=true&limit=1');
  const next = encodeURIComponent(page.body.meta.next_cursor);
  assert.deepEqual(await list(`filter[waiting]=true&limit=1&cursor=${next}`), [later]);
  refused(await manager.get(`/incidents?limit=1&cursor=${next}`), 400);
});

test('photos: with consent, before the approval, and only what was approved is shown', async () => {
  const { teacher, manager, family } = await nursery();
  const agreed = await family(LAILA, { consents: [{ type: 'PHOTO_INTERNAL', granted: true }] });
  const silent = await family(OMAR);
  const upload = (person, incident) =>
    person.post(
      '/media/uploads',
      {
        filename: 'photo.jpg',
        mime: 'image/jpeg',
        size: 1000,
        owner_type: 'incident',
        owner_id: incident.id,
      },
      undefined,
      { 'idempotency-key': randomUUID() },
    );
  const settle = (id) =>
    kf.sql(
      `UPDATE media_assets SET status = 'READY', attached_at = now(), sha256 = repeat('0', 64)
        WHERE id = $1`,
      [id],
    );
  const [mine, theirs] = ok(await file(teacher, [agreed.child, silent.child]), 201);
  refused(await upload(teacher, theirs), 403, 'CONSENT_REQUIRED');
  const { id: photo } = ok(await upload(teacher, mine), 201);
  const { id: late } = ok(await upload(teacher, mine), 201);
  await settle(photo);
  refused(await agreed.parent.get(`/media/${photo}`), 404);
  const shown = async (person) => ok(await person.get(path(mine))).media.map(({ id }) => id);
  assert.deepEqual(await shown(teacher), [photo]);
  ok(await approve(manager, mine));
  await settle(late);
  assert.deepEqual(await shown(agreed.parent), [photo], 'the late one was not approved');
  ok(await agreed.parent.get(`/media/${photo}`));
  refused(await agreed.parent.get(`/media/${late}`), 404);
  refused(await silent.parent.get(`/media/${photo}`), 404);
  refused(await upload(teacher, mine), 409, 'STATE_TRANSITION_INVALID');
});
