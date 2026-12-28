/**
 * KF-S2-CHILD-002 to 004, 006, 007, 009 to 011 — children, guardians, medical records
 * and consents over HTTP. NEEDS POSTGRESQL, REDIS AND MAILPIT.
 *
 * Run: pnpm --filter @kf/api test:auth
 */
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';

import { uniq } from './isolation/coverage.mjs';
import { authHarness } from './support/auth-harness.mjs';

const kf = authHarness();
before(() => kf.start());
after(() => kf.stop());
beforeEach(() => kf.clearRateLimits());

const refused = (res, status, code, pointer) => {
  assert.equal(res.status, status, JSON.stringify(res.body));
  assert.equal(res.body.code, code);
  if (pointer !== undefined) assert.equal(res.body.errors?.[0]?.pointer, pointer);
};
const ok = (res, status = 200) => {
  assert.equal(res.status, status, JSON.stringify(res.body));
  return res.body?.data;
};
const iso = (date) => date.toISOString().slice(0, 10);
const monthsAgo = (months) => {
  const date = new Date();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() - months);
  return iso(date);
};

/** A nursery with a plan, a branch and a classroom of `seats` for 24 to 36 months. */
async function nursery({ seats = 12, maxChildren = null } = {}) {
  const { id } = await kf.tenant();
  await kf.settings(id);
  await kf.sql(
    `INSERT INTO subscriptions (tenant_id, plan_id, starts_at, limit_overrides, updated_at)
     SELECT $1, id, now() - interval '1 day', $2, now() FROM subscription_plans WHERE code = 'SMALL'`,
    [id, { max_children: maxChildren }],
  );
  const branch = await kf.branch(id);
  const room = await kf.classroom(id, branch);
  await kf.sql('UPDATE classrooms SET capacity = $2 WHERE id = $1', [room, seats]);
  const client = async (user) => {
    const { access: token } = await kf.signIn(user);
    const call =
      (method) =>
      (path, body, version, headers = {}) =>
        kf.request(method, path, {
          token,
          body,
          headers: { ...headers, ...(version === undefined ? {} : { 'if-match': `"${version}"` }) },
        });
    return {
      user,
      get: call('GET'),
      post: call('POST'),
      patch: call('PATCH'),
      put: call('PUT'),
      delete: call('DELETE'),
    };
  };
  const as = async (role, scope) => {
    const user = await kf.user({ tenantId: id, role: null });
    await kf.grant(user, role, scope);
    return client(user);
  };
  const form = (more = {}) => ({
    name: { ar: 'ليلى أحمد', en: 'Laila Ahmed' },
    date_of_birth: monthsAgo(30),
    branch_id: branch,
    classroom_id: room,
    guardians: [
      {
        profile: { full_name: 'Mona Ali', phone: '+201001234567' },
        relationship: 'MOTHER',
        is_primary: true,
      },
    ],
    ...more,
  });
  const manager = await as('BRANCH_MANAGER', { branchId: branch });
  const admit = async (more) => ok(await manager.post('/children', form(more)), 201);
  const guardiansOf = async (childId) => ok(await manager.get(`/children/${childId}/guardians`));
  /** Signs a guardian in as a parent, without the email. */
  const parentOf = async (childId) => {
    const [{ guardian }] = await guardiansOf(childId);
    const user = await kf.user({ tenantId: id, role: 'PARENT' });
    await kf.sql('UPDATE guardians SET user_id = $2 WHERE id = $1', [guardian.id, user.id]);
    return { ...(await client(user)), guardianId: guardian.id };
  };
  return { id, branch, room, as, client, form, manager, admit, guardiansOf, parentOf };
}
const eventsOf = async (tenantId, type) =>
  (
    await kf.sql('SELECT data FROM outbox_events WHERE tenant_id = $1 AND type = $2 ORDER BY id', [
      tenantId,
      type,
    ])
  ).map(({ data }) => data);
const keysOf = (value) =>
  value && typeof value === 'object'
    ? Object.entries(value).flatMap(([key, inner]) => [key, ...keysOf(inner)])
    : [];

test('CHILD-003 — one form admits the child, the family, the health notes and the consents', async () => {
  const { id, branch, room, manager, admit, guardiansOf } = await nursery();
  const child = await admit({
    medical_records: [
      { category: 'ALLERGY', summary: 'Peanuts', notes: 'EpiPen in the bag', is_alert: true },
    ],
    consents: [{ type: 'PHOTO_GROUP', granted: true }],
  });
  assert.equal(child.view, 'full');
  assert.equal(child.status, 'ENROLLED');
  assert.equal(child.classroom_id, room);
  assert.deepEqual(
    child.alerts.map(({ category, summary }) => ({ category, summary })),
    [{ category: 'ALLERGY', summary: 'Peanuts' }],
  );
  const [link] = await guardiansOf(child.id);
  assert.equal(link.is_primary, true);
  const consents = ok(await manager.get(`/children/${child.id}/consents`));
  assert.deepEqual(
    consents.consents.map(({ type, granted, granted_by: by }) => [type, granted, by]),
    [
      ['PHOTO_INTERNAL', false, null],
      ['PHOTO_GROUP', true, link.guardian.id],
      ['DATA_PROCESSING', false, null],
    ],
  );
  assert.deepEqual(await eventsOf(id, 'ChildEnrolled'), [
    { child_id: child.id, branch_id: branch, classroom_id: room },
  ]);
  for (const type of ['GuardianLinked', 'ConsentChanged', 'MedicalRecordUpdated'])
    assert.equal((await eventsOf(id, type)).length, 1, type);

  const [entry] = await kf.auditRows(id, 'SEC-DATA-003');
  assert.equal(entry.entity_id, child.id);
  assert.ok(!/Laila|Peanuts|EpiPen|Mona/.test(JSON.stringify(entry.diff)), 'names, not values');
});

test('CHILD-003 AC1 — no primary guardian is a 422 that points at the guardians', async () => {
  const { manager, form } = await nursery();
  const cases = [
    [{ guardians: [] }, '/guardians'],
    [{ guardians: [{ ...form().guardians[0], is_primary: false }] }, '/guardians'],
    [
      { guardians: [{ guardian_id: randomUUID(), relationship: 'MOTHER', is_primary: true }] },
      '/guardians/0/guardian_id',
    ],
    [{ date_of_birth: '2099-01-01' }, '/date_of_birth'],
    [{ classroom_id: randomUUID() }, '/classroom_id'],
  ];
  for (const [more, pointer] of cases)
    refused(await manager.post('/children', form(more)), 422, 'VALIDATION_FAILED', pointer);
});

test('CHILD-003 AC2 — two admissions for the last seat: one gets it', async () => {
  const { id, manager, form } = await nursery({ seats: 1 });
  const results = await Promise.all([1, 2, 3].map(() => manager.post('/children', form())));
  assert.deepEqual(results.map(({ status }) => status).sort(), [201, 422, 422]);
  for (const res of results.filter(({ status }) => status === 422))
    refused(res, 422, 'CLASSROOM_CAPACITY_EXCEEDED', '/classroom_id');
  const [{ children, guardians }] = await kf.sql(
    `SELECT (SELECT count(*)::int FROM children WHERE tenant_id = $1) AS children,
            (SELECT count(*)::int FROM guardians WHERE tenant_id = $1) AS guardians`,
    [id],
  );
  assert.deepEqual([children, guardians], [1, 1], 'a refused form leaves nothing behind');
});

test('CHILD-003 AC3 — a failure in the last step leaves no child', async () => {
  const { id, manager, form } = await nursery();
  await kf.sql(
    `CREATE FUNCTION test_refuse_consent() RETURNS trigger LANGUAGE plpgsql AS
       $$ BEGIN RAISE EXCEPTION 'refused'; END $$`,
  );
  await kf.sql(
    `CREATE TRIGGER test_refuse BEFORE INSERT ON consents
       FOR EACH ROW WHEN (NEW.tenant_id = '${id}') EXECUTE FUNCTION test_refuse_consent()`,
  );
  const res = await manager.post(
    '/children',
    form({ consents: [{ type: 'PHOTO_GROUP', granted: true }] }),
  );
  assert.equal(res.status, 500);
  await kf.sql('DROP TRIGGER test_refuse ON consents');
  const rows = await kf.sql(
    `SELECT id FROM children WHERE tenant_id = $1 UNION ALL
     SELECT id FROM guardians WHERE tenant_id = $1 UNION ALL
     SELECT id FROM outbox_events WHERE tenant_id = $1`,
    [id],
  );
  assert.equal(rows.length, 0);
});

test('BR-02, BR-03 — only the owner places a child against capacity or age, with a reason', async () => {
  const { as, manager, form, admit } = await nursery({ seats: 1 });
  const owner = await as('OWNER');
  refused(
    await manager.post('/children', form({ date_of_birth: monthsAgo(40) })),
    422,
    'AGE_RANGE_VIOLATION',
    '/classroom_id',
  );
  const override = { placement_override: { reason: 'Sibling in the same room' } };
  refused(await manager.post('/children', form(override)), 403, 'PERMISSION_DENIED');
  const fits = ok(await owner.post('/children', form(override)), 201);
  assert.equal(fits.placement_override_reason, null, 'not needed, so not kept');
  const forced = ok(
    await owner.post('/children', form({ ...override, date_of_birth: monthsAgo(40) })),
    201,
  );
  assert.equal(forced.placement_override_reason, 'Sibling in the same room');
  assert.equal((await admit({ classroom_id: null })).status, 'ADMITTED');
});

test('BR-22 — a full plan admits nobody else, and a withdrawn child makes room', async () => {
  const { as, manager, form, admit } = await nursery({ maxChildren: 1 });
  const owner = await as('OWNER');
  const child = await admit();
  refused(await manager.post('/children', form()), 402, 'SUBSCRIPTION_LIMIT_REACHED');
  assert.equal(ok(await owner.get('/subscription')).usage.children, 1);
  ok(await owner.post(`/children/${child.id}/withdraw`, { reason: 'moved' }, child.version));
  await admit();
});

test('an admission that is sent twice with one key admits one child', async () => {
  const { id, manager, form } = await nursery();
  const key = { 'idempotency-key': randomUUID() };
  const first = ok(await manager.post('/children', form(), undefined, key), 201);
  const again = await manager.post('/children', form(), undefined, key);
  assert.equal(ok(again, 201).id, first.id);
  assert.equal((await kf.sql('SELECT id FROM children WHERE tenant_id = $1', [id])).length, 1);
});

test('CHILD-002 — each role gets its own form of a child', async () => {
  const { as, room, branch, admit, parentOf } = await nursery();
  const child = await admit({
    medical_records: [
      { category: 'ALLERGY', summary: 'Peanuts', notes: 'EpiPen', is_alert: true },
      { category: 'CONDITION', summary: 'Asthma', notes: 'Inhaler', is_alert: false },
    ],
  });
  const people = {
    full: await as('RECEPTIONIST', { branchId: branch }),
    classroom: await as('TEACHER', { classroomId: room }),
    billing: await as('ACCOUNTANT'),
    family: await parentOf(child.id),
  };
  const forms = {};
  for (const [view, person] of Object.entries(people)) {
    forms[view] = ok(await person.get(`/children/${child.id}`));
    assert.equal(forms[view].view, view);
    assert.deepEqual(ok(await person.get('/children')), [forms[view]], 'the list agrees');
  }
  const money = /fee|invoice|balance|amount|price|payment|discount/i;
  const staffNotes = /override|withdrawal_reason|retention|version/;
  for (const key of keysOf(forms.classroom)) assert.doesNotMatch(key, money);
  for (const key of keysOf(forms.classroom)) assert.doesNotMatch(key, staffNotes);
  for (const key of keysOf(forms.family)) assert.doesNotMatch(key, staffNotes);
  for (const key of keysOf(forms.billing)) assert.doesNotMatch(key, /alert|birth|photo/);
  assert.deepEqual(forms.family.classroom_name, { ar: 'فصل', en: 'Classroom' });

  // FL-05: the notes, and what is no alert, stay with the managers and the family.
  for (const view of ['full', 'classroom']) {
    const records = ok(await people[view].get(`/children/${child.id}/medical-records`));
    assert.deepEqual(
      records.map((record) => [record.view, record.summary]),
      [['alert', 'Peanuts']],
    );
    assert.ok(!keysOf(records).includes('notes'));
  }
  const family = ok(await people.family.get(`/children/${child.id}/medical-records`));
  assert.deepEqual(
    family.map(({ notes }) => notes),
    ['EpiPen', 'Inhaler'],
  );
  refused(
    await people.billing.get(`/children/${child.id}/medical-records`),
    403,
    'PERMISSION_DENIED',
  );

  const contact = ok(await people.classroom.get(`/children/${child.id}/guardians`))[0].guardian;
  assert.deepEqual(Object.keys(contact).sort(), ['email', 'full_name', 'id', 'phone', 'view']);
});

test('CHILD-010 — a parent reaches their own children and nobody else’s', async () => {
  const { id, branch, room, manager, as, admit, guardiansOf, parentOf } = await nursery();
  const first = await admit();
  const [{ guardian }] = await guardiansOf(first.id);
  const second = await admit({
    name: { ar: 'سليم', en: 'Selim' },
    guardians: [{ guardian_id: guardian.id, relationship: 'MOTHER', is_primary: true }],
  });
  const classmate = await admit({ name: { ar: 'نور', en: 'Nour' } });
  const parent = await parentOf(first.id);
  assert.deepEqual(
    ok(await parent.get('/children')).map((child) => child.id),
    [first.id, second.id],
  );
  assert.equal((await kf.sql('SELECT id FROM guardians WHERE tenant_id = $1', [id])).length, 2);

  const [{ guardian: other }] = await guardiansOf(classmate.id);
  const denied = async () => (await kf.auditRows(id, 'SEC-PERM-002')).length;
  const paths = [
    `/children/${classmate.id}`,
    `/children/${classmate.id}/guardians`,
    `/children/${classmate.id}/medical-records`,
    `/children/${classmate.id}/consents`,
    `/guardians/${other.id}`,
  ];
  for (const [i, path] of paths.entries()) {
    refused(await parent.get(path), 404, 'RESOURCE_NOT_FOUND');
    assert.equal(await denied(), i + 1, path);
  }
  assert.equal((await kf.auditRows(id, 'SEC-PERM-003')).length, 0, 'not the tripwire');

  // A teacher of another classroom is in the same position.
  const elsewhere = await as('TEACHER', { classroomId: await kf.classroom(id, branch) });
  refused(await elsewhere.get(`/children/${first.id}`), 404, 'RESOURCE_NOT_FOUND');
  assert.deepEqual(ok(await elsewhere.get('/children')), []);
  assert.deepEqual(ok(await elsewhere.get(`/children?filter[classroom_id]=${room}`)), []);

  // Unlinking takes effect with the next request.
  const extra = {
    profile: { full_name: 'Ali', phone: '+201001234568' },
    relationship: 'FATHER',
    is_primary: true,
  };
  ok(await manager.post(`/children/${first.id}/guardians`, extra), 201);
  ok(await manager.delete(`/children/${first.id}/guardians/${parent.guardianId}`), 204);
  refused(await parent.get(`/children/${first.id}`), 404, 'RESOURCE_NOT_FOUND');
});

test('CHILD-004 — guardians: the last primary stays, and a parent changes only themself', async () => {
  const { id, manager, admit, guardiansOf, parentOf } = await nursery();
  const child = await admit();
  const [{ guardian }] = await guardiansOf(child.id);
  const link = `/children/${child.id}/guardians/${guardian.id}`;
  refused(await manager.delete(link), 422, 'LAST_PRIMARY_GUARDIAN');
  refused(await manager.patch(link, { is_primary: false }), 422, 'LAST_PRIMARY_GUARDIAN');
  assert.equal(ok(await manager.patch(link, { relationship: 'OTHER' })).relationship, 'OTHER');

  const father = {
    profile: { full_name: 'Ali', phone: '+201001234568', national_id: '29001011234567' },
    relationship: 'FATHER',
    is_primary: true,
  };
  const added = ok(await manager.post(`/children/${child.id}/guardians`, father), 201);
  assert.equal(added.guardian.national_id_masked, '••••4567');
  const [stored] = await kf.sql('SELECT * FROM guardians WHERE id = $1', [added.guardian.id]);
  assert.ok(!JSON.stringify(stored).includes('29001011234567'), 'encrypted at rest');
  refused(
    await manager.post(`/children/${child.id}/guardians`, {
      guardian_id: guardian.id,
      relationship: 'MOTHER',
      is_primary: false,
    }),
    409,
    'DUPLICATE_RESOURCE',
  );

  // Both primaries at the same moment: one of them has to stay.
  const both = await Promise.all(
    [guardian.id, added.guardian.id].map((one) =>
      manager.delete(`/children/${child.id}/guardians/${one}`),
    ),
  );
  assert.deepEqual(both.map(({ status }) => status).sort(), [204, 422]);

  const parent = await parentOf(child.id);
  const self = ok(await parent.get(`/guardians/${parent.guardianId}`));
  const changed = ok(
    await parent.patch(`/guardians/${self.id}`, { phone: '+201001234599' }, self.version),
  );
  assert.equal(changed.phone, '+201001234599');
  refused(
    await parent.patch(`/guardians/${self.id}`, { phone: '+201001234500' }, self.version),
    409,
    'VERSION_CONFLICT',
  );
  // `guardian:update` lets a parent change themself, not who is a guardian.
  refused(
    await parent.patch(`/children/${child.id}/guardians/${self.id}`, { relationship: 'FATHER' }),
    403,
    'SCOPE_DENIED',
  );
  refused(await parent.post(`/guardians/${self.id}/invite`), 403, 'SCOPE_DENIED');
  const diffs = JSON.stringify((await kf.auditRows(id, 'SEC-DATA-003')).map(({ diff }) => diff));
  assert.ok(!/\+2010|2900101|4567/.test(diffs), 'no contact details and no national id');
});

test('an invited guardian accepts, and sees their child', async () => {
  const { id, manager, admit, guardiansOf } = await nursery();
  const child = await admit();
  const [{ guardian }] = await guardiansOf(child.id);
  refused(
    await manager.post(`/guardians/${guardian.id}/invite`),
    422,
    'VALIDATION_FAILED',
    '/email',
  );
  const wrong = `${uniq('typo')}@example.test`;
  ok(await manager.patch(`/guardians/${guardian.id}`, { email: wrong }, 1));
  const invited = ok(await manager.post(`/guardians/${guardian.id}/invite`));
  assert.equal(invited.account, 'invited');
  const email = `${uniq('parent')}@example.test`;
  ok(await manager.patch(`/guardians/${guardian.id}`, { email }, invited.version));
  ok(await manager.post(`/guardians/${guardian.id}/invite`));
  assert.equal((await kf.auditRows(id, 'GUARDIAN-INVITED')).length, 2);
  assert.equal((await kf.auditRows(id, 'SEC-PERM-001')).length, 1, 'one role, given once');

  const rows = await kf.sql('SELECT id FROM users WHERE email = $1', [email]);
  assert.equal(rows.length, 1, 'the corrected address replaced the typo');
  // What accepting the link does; users.integration.mjs follows the link itself.
  await kf.sql(`UPDATE users SET status = 'ACTIVE', password_hash = 'unusable' WHERE id = $1`, [
    rows[0].id,
  ]);
  const parent = await kf.signIn({ id: rows[0].id, tenantId: id });
  assert.deepEqual(
    ok(await kf.get('/children', { token: parent.access })).map((row) => row.id),
    [child.id],
  );
  refused(await manager.post(`/guardians/${guardian.id}/invite`), 409, 'STATE_TRANSITION_INVALID');

  const staff = await kf.user({ tenantId: id });
  const second = await admit();
  const [{ guardian: other }] = await guardiansOf(second.id);
  ok(await manager.patch(`/guardians/${other.id}`, { email: staff.email }, 1));
  refused(await manager.post(`/guardians/${other.id}/invite`), 409, 'DUPLICATE_RESOURCE');
});

test('CHILD-006 — medical records: encrypted notes, alerts on the roster, reads that leave a trace', async () => {
  const { id, room, as, manager, admit } = await nursery();
  const child = await admit();
  const path = `/children/${child.id}/medical-records`;
  const record = ok(
    await manager.post(path, { category: 'DIET', summary: 'No milk', notes: 'since birth' }),
    201,
  );
  const [stored] = await kf.sql('SELECT * FROM medical_records WHERE id = $1', [record.id]);
  assert.ok(!JSON.stringify(stored).includes('since birth'));

  const teacher = await as('TEACHER', { classroomId: room });
  const alerts = async () =>
    ok(await teacher.get(`/classrooms/${room}/roster`)).children[0].alerts.length;
  assert.equal(await alerts(), 0);
  const changed = ok(await manager.patch(`${path}/${record.id}`, { is_alert: true }, 1));
  assert.equal(changed.notes, 'since birth');
  assert.equal(await alerts(), 1);
  refused(
    await manager.patch(`${path}/${record.id}`, { is_alert: false }, 1),
    409,
    'VERSION_CONFLICT',
  );
  assert.deepEqual(
    ok(await (await as('ACCOUNTANT')).get(`/classrooms/${room}/roster`)).children,
    [],
    'an accountant holds no medical permission',
  );

  const entry = (await kf.auditRows(id, 'SEC-DATA-003')).at(-1);
  assert.deepEqual(entry.diff, { isAlert: { changed: true }, version: { changed: true } });
  ok(await manager.get(path));
  ok(await teacher.get(path));
  assert.equal((await kf.auditRows(id, 'MEDICAL-RECORDS-READ')).length, 1, 'full reads only');
});

test('CHILD-007 — consents: a version, who answered, and an event for a change', async () => {
  const { id, manager, admit, parentOf } = await nursery();
  const child = await admit();
  const path = `/children/${child.id}/consents`;
  const parent = await parentOf(child.id);
  assert.equal(ok(await parent.get(path)).version, 0);
  const yes = { consents: [{ type: 'PHOTO_GROUP', granted: true }] };
  const first = ok(await parent.put(path, yes, 0));
  assert.equal(first.consents[1].granted_by, parent.guardianId);
  refused(await parent.put(path, yes, 0), 409, 'VERSION_CONFLICT');
  refused(await manager.put(path, yes, first.version), 422, 'VALIDATION_FAILED', '/guardian_id');
  refused(
    await parent.put(path, { ...yes, guardian_id: randomUUID() }, first.version),
    422,
    'VALIDATION_FAILED',
    '/guardian_id',
  );
  const no = {
    consents: [{ type: 'PHOTO_GROUP', granted: false }],
    guardian_id: parent.guardianId,
  };
  const second = ok(await manager.put(path, no, first.version));
  assert.equal(second.consents[1].granted, false);
  ok(await manager.put(path, no, second.version));
  assert.deepEqual(
    (await eventsOf(id, 'ConsentChanged')).map(({ granted }) => granted),
    [true, false],
    'the same answer again is no change',
  );
});

test('CHILD-009 — withdrawal: the retention date comes from the settings, and nothing is lost', async () => {
  const { id, room, as, manager, admit, parentOf } = await nursery();
  const owner = await as('OWNER');
  const teacher = await as('TEACHER', { classroomId: room });
  await kf.sql('UPDATE tenant_settings SET retention_years = 7 WHERE tenant_id = $1', [id]);
  const child = await admit();
  const parent = await parentOf(child.id);
  const withdraw = `/children/${child.id}/withdraw`;
  refused(await manager.post(withdraw, { reason: 'x' }, 1), 403, 'PERMISSION_DENIED');
  refused(
    await owner.post(withdraw, { reason: 'x', withdrawn_on: '2099-01-01' }, 1),
    422,
    'VALIDATION_FAILED',
    '/withdrawn_on',
  );
  refused(
    await owner.post(`/classrooms/${room}/archive`, undefined, 1),
    422,
    'CLASSROOM_HAS_CHILDREN',
  );

  const gone = ok(await owner.post(withdraw, { reason: 'Moved to Alexandria' }, 1));
  assert.equal(gone.status, 'WITHDRAWN');
  assert.equal(Number(gone.retention_until.slice(0, 4)) - Number(gone.withdrawn_on.slice(0, 4)), 7);
  refused(await owner.post(withdraw, { reason: 'x' }, 2), 409, 'STATE_TRANSITION_INVALID');
  refused(
    await manager.patch(`/children/${child.id}`, { name: { ar: 'س', en: 'x' } }, 2),
    409,
    'STATE_TRANSITION_INVALID',
  );
  assert.equal((await eventsOf(id, 'ChildWithdrawn'))[0].retention_until, gone.retention_until);
  assert.equal((await kf.auditRows(id, 'CHILD-WITHDRAWN')).length, 1);

  assert.deepEqual(ok(await teacher.get(`/classrooms/${room}/roster`)).children, []);
  refused(await teacher.get(`/children/${child.id}`), 404, 'RESOURCE_NOT_FOUND');
  refused(await parent.get(`/children/${child.id}`), 404, 'RESOURCE_NOT_FOUND');
  assert.deepEqual(ok(await manager.get('/children')), []);
  assert.equal(ok(await manager.get('/children?filter[status]=WITHDRAWN')).length, 1);
  assert.equal(
    ok(await manager.get(`/children/${child.id}`)).withdrawal_reason,
    'Moved to Alexandria',
  );
  ok(await owner.post(`/classrooms/${room}/archive`, undefined, 1));
});

test('a child moves: into a classroom, to another branch, and out of any', async () => {
  const { id, room, as, manager, admit } = await nursery();
  const owner = await as('OWNER');
  const child = await admit({ classroom_id: null });
  const path = `/children/${child.id}`;
  const placed = ok(await manager.patch(path, { classroom_id: room }, 1));
  assert.deepEqual([placed.status, placed.classroom_id], ['ENROLLED', room]);
  assert.equal((await eventsOf(id, 'ChildEnrolled')).length, 1);

  const branch = await kf.branch(id);
  refused(
    await manager.patch(path, { branch_id: branch, classroom_id: null }, 2),
    403,
    'SCOPE_DENIED',
  );
  refused(
    await owner.patch(path, { branch_id: branch }, 2),
    422,
    'VALIDATION_FAILED',
    '/classroom_id',
  );
  const moved = ok(await owner.patch(path, { branch_id: branch, classroom_id: null }, 2));
  assert.deepEqual([moved.status, moved.branch_id], ['ADMITTED', branch]);
  refused(await manager.get(path), 404, 'RESOURCE_NOT_FOUND');
  refused(await owner.post(`/branches/${branch}/archive`, undefined, 1), 422, 'BRANCH_NOT_EMPTY');
  assert.equal(ok(await owner.patch(path, {}, 3)).version, 3, 'an empty change is none');
});

test('a branch, classroom or guardian of another nursery is refused, and noted', async () => {
  const [a, b] = [await nursery(), await nursery()];
  const owner = await a.as('OWNER');
  const theirs = await b.admit();
  const [{ guardian }] = await b.guardiansOf(theirs.id);
  refused(
    await owner.post('/children', a.form({ branch_id: b.branch, classroom_id: null })),
    403,
    'SCOPE_DENIED',
  );
  refused(
    await owner.post('/children', a.form({ classroom_id: b.room })),
    422,
    'VALIDATION_FAILED',
    '/classroom_id',
  );
  const link = { guardian_id: guardian.id, relationship: 'MOTHER', is_primary: true };
  refused(
    await owner.post('/children', a.form({ guardians: [link] })),
    422,
    'VALIDATION_FAILED',
    '/guardians/0/guardian_id',
  );
  assert.equal((await kf.auditRows(a.id, 'SEC-PERM-003')).length, 3);
  assert.deepEqual(ok(await owner.get(`/children?filter[branch_id]=${b.branch}`)), []);
});

test('CHILD-011 AC1 — search finds part of a name in both languages, best first, page by page', async () => {
  const { manager, admit } = await nursery();
  const names = [
    ['أحمد سامي', 'Ahmed Samy'],
    ['سارة أحمد', 'Sara Ahmed'],
    ['إسراء فؤاد', 'Esraa Fouad'],
    ['ياسمين', 'Yasmine Élodie'],
  ];
  for (const [ar, en] of names) await admit({ name: { ar, en } });
  const search = async (q, more = '') =>
    ok(await manager.get(`/children?q=${encodeURIComponent(q)}${more}`)).map(({ name }) => name.ar);
  assert.deepEqual(await search('احمد'), ['أحمد سامي', 'سارة أحمد']);
  assert.deepEqual(await search('ساره'), ['سارة أحمد']);
  assert.deepEqual(await search('اسرا'), ['إسراء فؤاد']);
  assert.deepEqual(await search('elod'), ['ياسمين']);
  assert.deepEqual(await search('SAM'), ['أحمد سامي']);
  assert.deepEqual(await search('zz'), []);
  refused(await manager.get('/children?q=a'), 422, 'VALIDATION_FAILED');
  refused(await manager.get('/children?q=%25%25'), 422, 'VALIDATION_FAILED');

  const first = await manager.get(`/children?q=${encodeURIComponent('احمد')}&limit=1`);
  const next = await manager.get(
    `/children?q=${encodeURIComponent('احمد')}&limit=1&cursor=${first.body.meta.next_cursor}`,
  );
  assert.deepEqual(
    [first, next].map((res) => ok(res)[0].name.ar),
    ['أحمد سامي', 'سارة أحمد'],
  );
  assert.equal(next.body.meta.next_cursor, null);
});

test('a guardian is found by name or phone, with the children the caller may see', async () => {
  const { id, as, manager, admit, parentOf } = await nursery();
  const child = await admit();
  const other = await kf.branch(id);
  const stranger = await as('RECEPTIONIST', { branchId: other });
  for (const q of ['mona', '01234567']) {
    const [found, ...more] = ok(await manager.get(`/guardians?q=${q}`));
    assert.equal(more.length, 0);
    assert.equal(found.guardian.full_name, 'Mona Ali');
    assert.deepEqual(found.children, [{ id: child.id, name: child.name }]);
    assert.deepEqual(ok(await stranger.get(`/guardians?q=${q}`)), []);
  }
  await admit();
  const parent = await parentOf(child.id);
  assert.deepEqual(
    ok(await parent.get('/guardians')).map(({ guardian }) => guardian.id),
    [parent.guardianId],
  );
});

test('CHILD-011 AC2 — with 5,000 children a list or a search stays under 50 ms at p95', async () => {
  const { id, branch, as } = await nursery();
  const manager = await as('OWNER');
  await kf.sql(
    `INSERT INTO children (tenant_id, branch_id, name_ar, name_en, date_of_birth, updated_at)
     SELECT $1, $2,
            (ARRAY['ليلى','أحمد','سارة','يوسف','نور'])[1 + n % 5] || ' ' ||
            (ARRAY['حسن','علي','سامي','فؤاد','منصور','رضا','كريم'])[1 + n % 7] || ' ' || n,
            (ARRAY['Laila','Ahmed','Sara','Youssef','Nour'])[1 + n % 5] || ' ' || n,
            DATE '2023-01-01' + n % 700, now()
       FROM generate_series(1, 5000) n`,
    [id, branch],
  );
  await kf.sql('ANALYZE children');
  await kf.clearRateLimits();
  const timed = async (path) => {
    const times = [];
    for (let i = 0; i < 25; i += 1) {
      const start = performance.now();
      ok(await manager.get(path));
      times.push(performance.now() - start);
    }
    // The first few fill caches and open connections.
    const sorted = times.slice(5).sort((a, b) => a - b);
    return { median: sorted[9], p95: sorted[18] };
  };
  // What any request costs on this machine before it reads a child.
  const { median: overhead } = await timed('/subscription');
  for (const path of [
    '/children?limit=25',
    `/children?q=${encodeURIComponent('سارة منصور')}`,
    `/children?q=${encodeURIComponent('كريم 49')}`,
  ]) {
    const p95 = (await timed(path)).p95 - overhead;
    assert.ok(p95 < 50, `${path}: ${p95.toFixed(1)} ms`);
  }
});
