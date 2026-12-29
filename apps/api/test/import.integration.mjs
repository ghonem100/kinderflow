/**
 * KF-S8-PLAT-001 and -002 — bringing families in from a workbook, over HTTP. NEEDS
 * POSTGRESQL AND REDIS.
 *
 * Run: pnpm --filter @kf/api test:auth
 */
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';

import { authHarness } from './support/auth-harness.mjs';
import { monthsAgo, nurseryKit, ok, refused } from './support/nursery.mjs';
import { importFile } from './support/workbook.mjs';

const kf = authHarness();
const { nursery } = nurseryKit(kf);
let staff;
before(async () => {
  await kf.start();
  const user = await kf.user({ tenantId: null, role: 'SUPER_ADMIN' });
  const { access: token } = await kf.signIn(user);
  staff = {
    get: (path) => kf.get(`/platform/tenants${path}`, { token }),
    post: (path, body) => kf.post(`/platform/tenants${path}`, { token, body }),
  };
});
after(() => kf.stop());
beforeEach(() => kf.clearRateLimits());

const phone = (i) => `010${String(10_000_000 + i)}`;
/** Child `i`. Two in a row are siblings. */
const child = (i, more = {}) => ({
  child_name_ar: `طفل رقم ${i}`,
  date_of_birth: monthsAgo(30),
  guardian1_name: `أم رقم ${i >> 1}`,
  guardian1_relationship: 'الأم',
  guardian1_phone: phone(i >> 1),
  ...more,
});
const PLAN = {
  plan_name_ar: 'الباقة الشهرية',
  item_name_ar: 'مصروفات',
  item_type: 'مصروفات',
  item_amount: 2500,
  item_period: 'شهري',
};
const FEE = { fee_plan: 'الباقة الشهرية', fee_starts_on: '01/02/2027' };
const range = (count, more) => Array.from({ length: count }, (_, i) => child(i, more));
const body = (contents, confirm) => ({
  file: importFile(contents).toString('base64'),
  ...(confirm && { confirm }),
});
async function setUp(more) {
  const kit = await nursery(more);
  // No limit of the package, unless a test sets one.
  if (more?.maxChildren === undefined)
    await kf.sql(
      `UPDATE subscriptions SET limit_overrides = '{"max_children": 5000}' WHERE tenant_id = $1`,
      [kit.id],
    );
  await kf.sql(`UPDATE classrooms SET name_ar = 'النجوم' WHERE id = $1`, [kit.room]);
  const owner = await kit.as('OWNER');
  const send = async (contents, confirm) =>
    ok(await owner.post('/children/import', body(contents, confirm)));
  /** Until all of it is there, as the screen does. */
  const bringIn = async (contents) => {
    for (let calls = 1; ; calls += 1) {
      await kf.clearRateLimits();
      const result = await send(contents, true);
      if (result.remaining === 0 || result.problems.some((it) => it.level === 'error'))
        return { ...result, calls };
    }
  };
  const count = async (table) =>
    (await kf.sql(`SELECT count(*)::int AS n FROM ${table} WHERE tenant_id = $1`, [kit.id]))[0].n;
  return { ...kit, owner, send, bringIn, count };
}
const codes = ({ problems }) => problems.map((it) => `${it.row} ${it.column} ${it.code}`);

test('AC1 — 200 children with siblings, health and fees: looked at, written, and written once', async () => {
  const kit = await setUp({ seats: 100 });
  const children = range(200, FEE).map((it, i) => ({
    ...it,
    ...(i < 100 && { classroom: 'النجوم' }),
    ...(i % 10 === 0 && { allergies: 'فول سوداني' }),
  }));
  const contents = { children, plans: [PLAN] };

  const look = await kit.send(contents);
  assert.deepEqual(look, {
    children: { new: 200, existing: 0 },
    guardians: { new: 100, existing: 0 },
    fee_plans: { new: 1, existing: 0 },
    assignments: 200,
    problems: [],
    problem_count: 0,
    written: { children: 0, fee_plans: 0, assignments: 0 },
    remaining: 401,
  });
  assert.equal(await kit.count('children'), 0);
  assert.equal(await kit.count('fee_plans'), 0);

  await kit.bringIn(contents);
  const counts = async () => ({
    children: await kit.count('children'),
    guardians: await kit.count('guardians'),
    links: await kit.count('child_guardians'),
    medical: await kit.count('medical_records'),
    plans: await kit.count('fee_plans'),
    assignments: await kit.count('fee_assignments'),
  });
  const all = {
    children: 200,
    guardians: 100,
    links: 200,
    medical: 20,
    plans: 1,
    assignments: 200,
  };
  assert.deepEqual(await counts(), all);

  const again = await kit.bringIn(contents);
  assert.deepEqual(
    [again.children, again.written.children, again.remaining, codes(again)],
    [{ new: 0, existing: 200 }, 0, 0, ['2 plan_name_ar plan_exists']],
  );
  assert.deepEqual(await counts(), all);

  // Each family as if somebody had typed it, and one entry for the file.
  assert.equal((await kf.auditRows(kit.id, 'SEC-DATA-003')).length, 200);
  const files = await kf.auditRows(kit.id, 'DATA-IMPORTED');
  assert.ok(files.length >= 1);
  assert.ok(!JSON.stringify(files).includes('طفل'));
});

test('one mistake anywhere keeps all of it out, and says which cell', async () => {
  const kit = await setUp({ seats: 1 });
  const children = [
    child(0, FEE),
    child(2, { guardian1_phone: '123' }),
    child(4, { classroom: 'القمر' }),
    child(6, { classroom: 'النجوم' }),
    child(8, { classroom: 'النجوم' }),
    child(10, { classroom: 'النجوم', date_of_birth: monthsAgo(5) }),
  ];
  const result = await kit.send({ children }, true);
  assert.deepEqual(codes(result), [
    '2 fee_plan unknown_plan',
    '3 guardian1_phone bad_phone',
    '4 classroom unknown_classroom',
    '6 classroom classroom_full',
    '7 classroom age_outside',
  ]);
  assert.equal(result.written.children, 0);
  assert.equal(await kit.count('children'), 0);
  assert.equal(await kit.count('guardians'), 0);
});

test('people who are there already are found, whoever wrote them down', async () => {
  const kit = await setUp();
  // Mona Ali with a child, from the admission form.
  const known = await kit.admit();
  const mona = {
    guardian1_name: 'mona ali',
    guardian1_phone: '01001234567',
  };
  const same = child(0, {
    ...mona,
    child_name_ar: known.name.ar,
    date_of_birth: known.date_of_birth,
    ...FEE,
  });
  const sibling = child(1, mona);
  const contents = { children: [same, sibling], plans: [PLAN] };
  const look = await kit.send(contents);
  assert.deepEqual(
    [look.children, look.guardians, look.assignments],
    [{ new: 1, existing: 1 }, { new: 0, existing: 1 }, 1],
  );
  await kit.bringIn(contents);
  assert.equal(await kit.count('guardians'), 1);
  assert.equal(await kit.count('children'), 2);
  const fees = await kf.sql('SELECT child_id FROM fee_assignments WHERE tenant_id = $1', [kit.id]);
  assert.deepEqual(fees, [{ child_id: known.id }]);

  // Corrected in the application, and then the old file again.
  await kf.sql(`UPDATE children SET name_ar = 'اسم آخر' WHERE tenant_id = $1 AND name_ar = $2`, [
    kit.id,
    sibling.child_name_ar,
  ]);
  assert.equal((await kit.bringIn(contents)).written.children, 0);
  assert.equal(await kit.count('children'), 2);

  // The phone of somebody else.
  const other = child(20, { guardian1_phone: '01001234567' });
  assert.deepEqual(codes(await kit.send({ children: [other] }, true)), [
    '2 guardian1_phone phone_of_another',
  ]);
});

test('two at once write each child once, and the nursery next door sees none', async () => {
  const kit = await setUp();
  const next = await setUp();
  const contents = { children: range(12, FEE), plans: [PLAN] };
  await Promise.all([kit.bringIn(contents), kit.bringIn(contents)]);
  assert.deepEqual(
    [await kit.count('children'), await kit.count('guardians'), await kit.count('fee_plans')],
    [12, 6, 1],
  );
  assert.equal(await next.count('children'), 0);
  // The same file there is another set of children.
  await next.bringIn(contents);
  assert.equal(await next.count('children'), 12);
});

test('the package has a limit', async () => {
  const kit = await setUp({ maxChildren: 3 });
  assert.deepEqual(codes(await kit.send({ children: range(4) }, true)), [
    'null null over_plan_limit',
  ]);
  assert.equal((await kit.bringIn({ children: range(3) })).remaining, 0);
  assert.equal(await kit.count('children'), 3);
});

test('a family is there whole or not at all', async () => {
  const kit = await setUp();
  const contents = { children: [child(0), child(2, FEE), child(4)], plans: [PLAN] };
  // The last step of the second family fails.
  const name = `kf_test_${kit.id.replaceAll('-', '')}`;
  await kf.sql(`CREATE FUNCTION ${name}() RETURNS trigger LANGUAGE plpgsql AS
    $$ BEGIN RAISE EXCEPTION 'the test says no'; END $$`);
  await kf.sql(`CREATE TRIGGER ${name} BEFORE INSERT ON fee_assignments FOR EACH ROW
    WHEN (NEW.tenant_id = '${kit.id}') EXECUTE FUNCTION ${name}()`);
  try {
    const res = await kit.owner.post('/children/import', body(contents, true));
    refused(res, 500);
  } finally {
    await kf.sql(`DROP FUNCTION ${name} CASCADE`);
  }
  assert.deepEqual(
    [await kit.count('children'), await kit.count('guardians'), await kit.count('child_guardians')],
    [1, 1, 1],
  );
  // And the same file goes on from there.
  assert.equal((await kit.bringIn(contents)).written.children, 2);
  assert.equal(await kit.count('children'), 3);
  assert.equal(await kit.count('fee_assignments'), 1);
});

test('a file that is none, or too large, is refused', async () => {
  const kit = await setUp();
  const post = (file) =>
    kit.owner.post('/children/import', { file: Buffer.from(file).toString('base64') });
  for (const [file, code] of [
    ['name,phone', 'notAWorkbook'],
    [Buffer.alloc(2_000_001), 'fileTooLarge'],
  ]) {
    const res = await post(file);
    refused(res, 422, 'VALIDATION_FAILED', '/file');
    assert.equal(res.body.errors[0].code, code);
  }
  refused(await kit.owner.post('/children/import', { file: 'A'.repeat(4_000_000) }), 400);
  // Every other route keeps its small limit.
  refused(await kit.owner.post('/fee-plans', { name: 'A'.repeat(2_000_000) }), 400);
});

test('only somebody of the whole nursery brings data in', async () => {
  const kit = await setUp();
  const contents = body({ children: [child(0)] });
  const desk = await kit.as('RECEPTIONIST', { branchId: kit.branch });
  for (const person of [kit.manager, desk])
    refused(await person.post('/children/import', contents), 403, 'SCOPE_DENIED');
  const teacher = await kit.as('TEACHER', { classroomId: kit.room });
  refused(await teacher.post('/children/import', contents), 403);
});

test('BR-17 — platform staff check the file, and learn nothing about the families', async () => {
  const kit = await setUp({ seats: 1 });
  const known = await kit.admit();
  const contents = {
    children: [
      child(0, { classroom: 'النجوم', child_name_ar: known.name.ar }),
      child(2, { classroom: 'القمر' }),
      child(4, { guardian1_name: 'x', guardian1_phone: '01001234567' }),
    ],
  };
  const report = ok(await staff.post(`/${kit.id}/import-check`, body(contents)));
  // Not that the classroom is full, nor whose phone it is.
  assert.deepEqual(codes(report), ['3 classroom unknown_classroom']);
  assert.deepEqual([report.children, report.guardians, report.fee_plans], [3, 3, 0]);
  assert.equal(await kit.count('children'), 1);
  refused(await kit.owner.post(`/platform/tenants/${kit.id}/import-check`, body(contents)), 403);
  refused(
    await staff.post('/018f0000-0000-7000-8000-000000000000/import-check', body(contents)),
    404,
  );
});

test('PLAT-002 — the steps of setting a nursery up follow what is there', async () => {
  const kit = await nursery();
  const steps = async () =>
    Object.fromEntries(
      ok(await staff.get(`/${kit.id}/setup`)).steps.map((it) => [
        it.step,
        [it.done, it.count, it.total],
      ]),
    );
  const before = await steps();
  assert.deepEqual(before, {
    owner: [false, 0, null],
    branches: [true, 1, null],
    classrooms: [true, 1, null],
    staff: [true, 1, null],
    children: [false, 0, null],
    fee_plans: [false, 0, null],
    assignments: [false, 0, 0],
    first_invoice: [false, 0, null],
  });
  const owner = await kit.as('OWNER');
  ok(
    await owner.post(
      '/children/import',
      body({ children: [child(0, FEE), child(2)], plans: [PLAN] }, true),
    ),
  );
  const now = await steps();
  assert.deepEqual(
    [now.owner, now.children, now.fee_plans, now.assignments],
    [
      [true, 1, null],
      [true, 2, null],
      [true, 1, null],
      [false, 1, 2],
    ],
  );
});

test('a thousand children, the most that a file may have: one call ends in time', async (t) => {
  const kit = await setUp();
  const contents = { children: range(1000, FEE), plans: [PLAN] };
  let started = Date.now();
  await kit.send(contents);
  const look = Date.now() - started;
  started = Date.now();
  const { written, remaining } = await kit.send(contents, true);
  const write = Date.now() - started;
  t.diagnostic(`looked in ${look} ms, wrote ${written.children} in ${write} ms`);
  assert.ok(look < 5_000, `${look} ms`);
  assert.ok(write < 20_000, `${write} ms`);
  assert.ok(written.children > 0 && written.children <= 200);
  assert.equal(remaining, 2001 - 1 - 2 * written.children);
  assert.equal(await kit.count('children'), written.children);
});
