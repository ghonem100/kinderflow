/**
 * KF-S7-ANLY-005 and KF-S4-RPT-005 — records and the audit log as a file (SEC-DATA-001, BR-13).
 * NEEDS POSTGRESQL, REDIS AND THE S3 STORAGE of the dev stack.
 *
 * Run: pnpm --filter @kf/api test:auth
 */
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { randomUUID } from 'node:crypto';
import process from 'node:process';
import { setTimeout as delay } from 'node:timers/promises';

import { ExportWorker } from '../dist/modules/analytics/application/export-worker.js';
import { ExportsService } from '../dist/modules/analytics/application/exports.service.js';
import { AnalyticsWorkerModule } from '../dist/modules/analytics/index.js';
import { CommunicationWorkerModule } from '../dist/modules/communication/index.js';
import { MediaWorker } from '../dist/modules/media/application/media-worker.js';
import { MediaWorkerModule } from '../dist/modules/media/index.js';
import { OutboxWorkerModule } from '../dist/shared-kernel/outbox/outbox.module.js';
import { runWithAuditContext } from '../dist/shared-kernel/audit/audit-context.js';
import { Access } from '../dist/shared-kernel/auth/access.js';
import { csvOf, xlsxOf } from '../dist/shared-kernel/files/table.js';
import { authHarness } from './support/auth-harness.mjs';
import { billingKit } from './support/billing.mjs';
import { nurseryKit, ok, refused } from './support/nursery.mjs';
import { unzip } from './support/unzip.mjs';

const kf = authHarness();
const { nursery, eventsOf } = nurseryKit(kf);
const { family } = billingKit(kf);
const S3 = Object.fromEntries(
  Object.entries({
    KF_S3_ENDPOINT: 'http://localhost:9000',
    KF_S3_ACCESS_KEY_ID: 'kf_dev_minio',
    KF_S3_SECRET_ACCESS_KEY: 'dev_only_minio_password',
    KF_S3_FORCE_PATH_STYLE: 'true',
  }).map(([name, value]) => [name, process.env[name] ?? value]),
);
// With the worker in the same process.
before(() =>
  kf.start(
    [AnalyticsWorkerModule, CommunicationWorkerModule, MediaWorkerModule, OutboxWorkerModule],
    { ...S3, KF_OUTBOX_EVERY_MS: '100' },
  ),
);
after(() => kf.stop());
beforeEach(() => kf.clearRateLimits());

const RANGE = { kind: 'daily_reports', from: '2026-09-01', to: '2026-09-30' };
const ask = (person, more = {}, key = randomUUID()) =>
  person.post('/analytics/exports', { ...RANGE, ...more }, undefined, { 'idempotency-key': key });
const listed = async (person, id) =>
  ok(await person.get('/analytics/exports')).find((row) => row.id === id);
async function file(person, id) {
  for (let i = 0; i < 100; i++) {
    const done = await listed(person, id);
    if (done.status === 'ready')
      return { done, made: ok(await person.get(`/media/${done.media_id}`)) };
    await delay(100);
  }
  return assert.fail('the file did not come');
}
const textOf = async ({ links }) => {
  const res = await globalThis.fetch(links.url);
  assert.equal(res.status, 200);
  return { text: await res.text(), headers: res.headers };
};

/** One report in a state, with a text that says which. */
async function report(place, child, date, status, branch = place.branch, room = place.room) {
  const text = `REPORT-${status}-${date}`;
  const [{ id }] = await kf.sql(
    `INSERT INTO daily_reports (tenant_id, child_id, branch_id, classroom_id, date)
     VALUES ($1, $2, $3, $4, $5) RETURNING id`,
    [place.id, child.id, branch, room, date],
  );
  const steps = [
    ['DRAFTING', ''],
    [
      'PENDING_REVIEW',
      `, content_ar = 'يوم جميل', content_en = '${text}', content_source = 'EDITED'`,
    ],
    ['APPROVED', `, approved_at = now(), approved_by = '${place.manager.user.id}'`],
    ['PUBLISHED', ', published_at = now()'],
  ];
  for (const [step, set] of steps) {
    await kf.sql(`UPDATE daily_reports SET status = '${step}'${set} WHERE id = $1`, [id]);
    if (step === status) break;
  }
  return text;
}

test('RPT-005 — an owner takes the published reports along, and nothing else', async () => {
  const place = await nursery();
  const { id, as, admit, branch } = place;
  const [owner, partner] = [await as('OWNER'), await as('OWNER')];
  const child = await admit();
  const [first, last] = [
    await report(place, child, '2026-09-30', 'PUBLISHED'),
    await report(place, child, '2026-09-01', 'PUBLISHED'),
  ];
  const outside = [
    await report(place, child, '2026-08-31', 'PUBLISHED'),
    await report(place, child, '2026-10-01', 'PUBLISHED'),
    await report(place, child, '2026-09-02', 'DRAFTING'),
    await report(place, child, '2026-09-03', 'PENDING_REVIEW'),
    await report(place, child, '2026-09-04', 'APPROVED'),
  ];

  const key = randomUUID();
  const asked = ok(await ask(owner, {}, key), 202);
  assert.deepEqual([asked.status, asked.rows, asked.media_id], ['pending', null, null]);
  assert.equal(ok(await ask(owner, {}, key), 202).id, asked.id, 'the same request, one file');
  const { made, done } = await file(owner, asked.id);
  assert.equal(done.rows, 2);
  assert.deepEqual(
    [made.owner_type, made.filename, made.mime],
    ['report_export', 'daily-reports_2026-09-01_2026-09-30.csv', 'text/csv'],
  );
  const { text, headers } = await textOf(made);
  assert.match(headers.get('content-disposition'), /attachment/);
  const lines = text.replace('\uFEFF', '').trim().split('\r\n');
  assert.equal(lines.length, 3);
  assert.match(lines[0], /^date,child_ar,child_en,/);
  assert.ok(lines[1].startsWith('2026-09-01,') && lines[1].includes(last), 'oldest first');
  assert.ok(lines[2].startsWith('2026-09-30,') && lines[2].includes(first));
  assert.match(lines[1], /ليلى أحمد,Laila Ahmed,.*يوم جميل/);
  for (const other of outside) assert.equal(text.includes(other), false, other);

  // Each export is in the audit log, asked for and done, and the owners are told.
  const audits = await kf.auditRows(id, 'SEC-DATA-001');
  assert.deepEqual(
    audits.map((row) => [row.diff.state.after, row.actor_id, row.entity_id]),
    [
      ['requested', owner.user.id, asked.id],
      ['completed', null, asked.id],
    ],
  );
  assert.deepEqual(
    [audits[1].diff.row_count.after, audits[1].diff.requested_by.after],
    [2, owner.user.id],
  );
  assert.equal((await eventsOf(id, 'DataExported')).length, 1);
  for (const person of [owner, partner]) {
    let told = [];
    for (let i = 0; i < 100 && told.length === 0; i++) {
      told = ok(await person.get('/notifications')).filter(({ type }) => type === 'DataExported');
      if (told.length === 0) await delay(100);
    }
    assert.deepEqual([told.length, told[0].data.export_id], [1, asked.id]);
  }

  // The file is for the one who asked, also when another owner knows its id.
  refused(await partner.get(`/media/${made.id}`), 404);
  refused(await place.manager.get(`/media/${made.id}`), 403);
  const seen = await listed(partner, asked.id);
  assert.deepEqual([seen.status, seen.media_id], ['ready', null]);
  assert.equal(seen.requested_by.id, owner.user.id);

  // One branch of two.
  const elsewhere = await kf.branch(id);
  const empty = ok(await ask(owner, { branch_id: elsewhere }), 202);
  assert.equal(
    (await textOf((await file(owner, empty.id)).made)).text.trim().split('\r\n').length,
    1,
  );
  const here = ok(await ask(owner, { branch_id: branch }), 202);
  assert.equal(
    (await textOf((await file(owner, here.id)).made)).text.trim().split('\r\n').length,
    3,
  );

  // It does not stay.
  await kf.sql(`UPDATE media_assets SET created_at = now() - interval '25 hours' WHERE id = $1`, [
    made.id,
  ]);
  await kf.sql(`UPDATE data_exports SET created_at = now() - interval '25 hours' WHERE id = $1`, [
    asked.id,
  ]);
  await kf.app.get(MediaWorker).sweep();
  refused(await owner.get(`/media/${made.id}`), 404);
  const gone = await listed(owner, asked.id);
  assert.deepEqual([gone.status, gone.rows, gone.media_id], ['expired', 2, null]);
  assert.equal((await globalThis.fetch(made.links.url)).ok, false);
});

test('RPT-005 — who may not, and what is refused', async () => {
  const place = await nursery();
  const { as, manager, room, branch, admit, parentOf } = place;
  const owner = await as('OWNER');
  for (const person of [
    manager,
    await as('TEACHER', { classroomId: room }),
    await as('RECEPTIONIST', { branchId: branch }),
    await as('ACCOUNTANT'),
    await parentOf((await admit()).id),
  ])
    refused(await ask(person), 403, 'PERMISSION_DENIED');
  refused(await ask(owner, { to: '2026-08-31' }), 422, 'VALIDATION_FAILED', '/to');
  refused(await ask(owner, { to: '2026-12-02' }), 422, 'VALIDATION_FAILED', '/to');
  assert.equal((await ask(owner, { to: '2026-12-01' })).status, 202, '92 days');
  refused(await ask(owner, { branch_id: randomUUID() }), 404);
  const upload = {
    filename: 'x.jpg',
    mime: 'image/jpeg',
    size: 10,
    owner_type: 'report_export',
    owner_id: owner.user.id,
  };
  refused(
    await owner.post('/media/uploads', upload, undefined, { 'idempotency-key': randomUUID() }),
    422,
    'VALIDATION_FAILED',
    '/owner_type',
  );
});

test('RPT-005 — a second run of the same job changes nothing', async () => {
  const place = await nursery();
  const owner = await place.as('OWNER');
  await report(place, await place.admit(), '2026-09-05', 'PUBLISHED');
  const { id } = ok(await ask(owner), 202);
  await file(owner, id);
  await kf.app.get(ExportWorker).make({
    tenantId: place.id,
    exportId: id,
  });
  assert.equal((await kf.auditRows(place.id, 'SEC-DATA-001')).length, 2);
});

const today = new Date().toISOString().slice(0, 10);
const daysAgo = (days) => new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
const RECENT = { from: daysAgo(60), to: daysAgo(-1) };
const figures = (tenantId, branch, date, [enrolled, capacity, collected]) =>
  kf.sql(
    `INSERT INTO kpi_daily_snapshots (tenant_id, branch_id, date, enrolled, capacity, present,
       reports_published, reports_opened, incidents, issued_minor, credited_minor,
       collected_minor, cycle_billed_minor, cycle_paid_minor, previous_billed_minor,
       previous_paid_minor, not_due_minor, days_1_30_minor, days_31_60_minor, days_61_90_minor,
       days_over_90_minor, not_due_count, days_1_30_count, days_31_60_count, days_61_90_count,
       days_over_90_count, computed_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, 0, 0, 0, 0, 0, 0, $6, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
       now(), now())`,
    [tenantId, branch, date, enrolled, capacity, collected],
  );
/** The rows of the CSV of an export, as objects. The texts here have no commas. */
async function rowsOf(person, id) {
  const { text } = await textOf((await file(person, id)).made);
  const [head, ...lines] = text
    .replace('\uFEFF', '')
    .trim()
    .split('\r\n')
    .map((line) => line.split(','));
  return lines.map((line) => Object.fromEntries(head.map((name, i) => [name, line[i]])));
}

test('ANLY-005 — every kind has the records of the period, of the branches asked for', async () => {
  const place = await family();
  const { id, owner, branch, child, room } = place;
  const elsewhere = await kf.branch(id);
  const [day] = await kf.sql(
    `INSERT INTO attendance_days (tenant_id, child_id, branch_id, classroom_id, date, updated_at)
     VALUES ($1, $2, $3, $4, $5, now()) RETURNING id`,
    [id, child.id, branch, room, today],
  );
  await kf.sql(
    `INSERT INTO attendance_events (tenant_id, attendance_day_id, child_id, branch_id, direction,
       occurred_at, device_recorded_at, client_event_id,
       sync_status, recorded_by, updated_at)
     SELECT $1, $2, $3, $4, 'CHECK_IN', ($5::date + time '08:05') AT TIME ZONE timezone, now(), $6, 'APPLIED', $7, now()
       FROM branches WHERE id = $4`,
    [id, day.id, child.id, branch, today, randomUUID(), owner.user.id],
  );
  await place.invoice(150_050);
  ok(await place.pay(100_000), 201);
  // The worker keeps the newest days up to date itself, so an old one.
  await figures(id, branch, daysAgo(50), [1, 12, 100_000]);
  await figures(id, elsewhere, daysAgo(50), [0, 0, 0]);

  const expected = {
    attendance: { date: today, child_en: 'Laila Ahmed', first_check_in: '08:05' },
    children: { child_ar: 'ليلى أحمد', status: 'ENROLLED' },
    invoices: { number: 'INV-1', total: '1500.5', paid: '1000', balance: '500.5' },
    payments: { guardian: 'Mona Ali', method: 'CASH', amount: '1000', currency: 'EGP' },
    kpis: { date: daysAgo(50), enrolled: '1', capacity: '12', collected: '1000' },
  };
  for (const [kind, want] of Object.entries(expected)) {
    await kf.clearRateLimits();
    const range = kind === 'kpis' ? { ...RECENT, to: daysAgo(40) } : RECENT;
    const asked = ok(await ask(owner, { kind, ...range, branch_id: branch }), 202);
    const rows = await rowsOf(owner, asked.id);
    assert.equal(rows.length, 1, kind);
    assert.deepEqual(
      Object.fromEntries(Object.keys(want).map((name) => [name, rows[0][name]])),
      want,
      kind,
    );
    const other = ok(await ask(owner, { kind, ...range, branch_id: elsewhere }), 202);
    assert.equal((await rowsOf(owner, other.id)).length, kind === 'kpis' ? 1 : 0, kind);
    const before = { from: daysAgo(500), to: daysAgo(450) };
    const none = ok(await ask(owner, { kind, ...before }), 202);
    assert.equal((await rowsOf(owner, none.id)).length, 0, `${kind} of another time`);
  }
  await kf.clearRateLimits();
  const res = await owner.get('/analytics/exports?limit=2');
  assert.equal(ok(res).length, 2);
  assert.ok(res.body.meta.next_cursor);
  assert.deepEqual(
    [...res.body.meta.allowed_kinds].sort(),
    [...Object.keys(expected), 'audit_log', 'daily_reports'].sort(),
  );

  const xlsx = ok(await ask(owner, { kind: 'payments', ...RECENT, format: 'xlsx' }), 202);
  const { made } = await file(owner, xlsx.id);
  assert.match(made.filename, /^payments_.*\.xlsx$/);
  const bytes = Buffer.from(await (await globalThis.fetch(made.links.url)).arrayBuffer());
  const sheet = unzip(bytes)['xl/worksheets/sheet1.xml'];
  assert.match(sheet, /<v>1000<\/v>/);
  assert.match(sheet, /Mona Ali/);
});

test('ANLY-005 AC2 — a role gets its own kinds, of its own branches', async () => {
  // The matrix lets the OWNER in alone (DISC-049), so the others are let in here by hand.
  const place = await nursery();
  const { id, branch, manager } = place;
  const elsewhere = await kf.branch(id);
  const accountant = await place.as('ACCOUNTANT');
  const access = ({ user }, role, level, at = null) =>
    new Access([{ role, level, id: at }], user.id);
  const ofBranch = access(manager, 'BRANCH_MANAGER', 'branch', branch);
  const ofMoney = access(accountant, 'ACCOUNTANT', 'tenant');
  const exports = kf.app.get(ExportsService);
  const request = (who, more) =>
    runWithAuditContext({ actorId: who.userId, traceId: 'test', ip: null }, () =>
      exports.request(id, who, { ...RANGE, kind: 'kpis', format: 'csv', ...more }, randomUUID()),
    );
  const denied = (more, who = ofBranch) =>
    assert.rejects(request(who, more), { code: 'SCOPE_DENIED' }, JSON.stringify(more));

  for (const kind of ['daily_reports', 'attendance', 'children', 'kpis']) {
    const row = await request(ofBranch, { kind });
    assert.deepEqual([row.branchIds, row.withMoney], [[branch], false], kind);
    await denied({ kind }, ofMoney);
  }
  for (const kind of ['invoices', 'payments']) {
    const row = await request(ofMoney, { kind });
    assert.deepEqual([row.branchIds, row.withMoney], [[], true], kind);
    await denied({ kind });
  }
  await assert.rejects(request(ofBranch, { branchId: elsewhere }), {
    code: 'RESOURCE_NOT_FOUND',
  });

  // What is in the file.
  await figures(id, branch, '2026-09-05', [1, 12, 777_700]);
  await figures(id, elsewhere, '2026-09-05', [5, 9, 888_800]);
  const { id: exportId, mediaId } = await request(ofBranch, {});
  const owner = await place.as('OWNER');
  for (let i = 0; i < 100 && (await listed(owner, exportId)).status !== 'ready'; i++)
    await delay(100);
  const done = await listed(owner, exportId);
  assert.deepEqual([done.status, done.rows], ['ready', 1], 'the row of the other branch is out');
  // Their own file, but without the permission.
  refused(await manager.get(`/media/${mediaId}`), 403);
  // Whoever asked hears it is ready, the owner that data left.
  const told = await kf.sql(
    `SELECT DISTINCT category::text, user_id FROM notifications
      WHERE type = 'DataExported' AND channel = 'IN_APP' AND data->>'export_id' = $1`,
    [exportId],
  );
  assert.ok(
    told.every(({ category, user_id: to }) =>
      to === manager.user.id ? category === 'REPORTS' : category === 'SECURITY',
    ),
  );
});

test('PLAT-007 AC3 — the audit log as a file, by the filters it is read with', async () => {
  const place = await nursery();
  const owner = await place.as('OWNER');
  await place.admit();
  const range = { from: daysAgo(1), to: daysAgo(-1) };
  const askLog = (person, more = {}) =>
    person.post('/audit-log/exports', { ...range, ...more }, undefined, {
      'idempotency-key': randomUUID(),
    });
  const all = ok(await askLog(owner, { format: 'xlsx' }), 202);
  assert.deepEqual([all.kind, all.branch_id], ['audit_log', null]);
  const total = (await file(owner, all.id)).done.rows;
  const own = ok(await askLog(owner, { actor_id: place.manager.user.id }), 202);
  const rows = await rowsOf(owner, own.id);
  assert.ok(rows.length > 0 && rows.length < total);
  assert.ok(rows.every((row) => row.actor_id === place.manager.user.id));
  const typed = ok(await askLog(owner, { entity_type: 'data_exports' }), 202);
  assert.ok((await rowsOf(owner, typed.id)).every((row) => row.entity_type === 'data_exports'));
  const foreign = (await nursery()).manager.user.id;
  const none = ok(await askLog(owner, { actor_id: foreign }), 202);
  assert.equal((await file(owner, none.id)).done.rows, 0);
  refused(await askLog(place.manager), 403, 'PERMISSION_DENIED');
});

test('ANLY-005 — a text cannot become a formula, or a second cell', () => {
  const texts = ['=1+1', '-2', '@x', 'a "b", c', 'two\nlines', null];
  const table = { head: ['a'], rows: [...texts, -2].map((text) => [text]) };
  assert.equal(
    csvOf(table).toString(),
    `\uFEFFa\r\n'=1+1\r\n'-2\r\n'@x\r\n"a ""b"", c"\r\n"two\nlines"\r\n\r\n-2\r\n`,
  );
  const odd = [['=1+1'], ['<b> & \u0000\uD800'], ['ليلى 🎈'], ['x'.repeat(40_000)], [1.5], [true]];
  const sheet = unzip(xlsxOf({ head: ['a'], rows: odd }))['xl/worksheets/sheet1.xml'];
  assert.doesNotMatch(sheet, /<f>/);
  for (const part of ['>=1+1<', '>&lt;b&gt; &amp; <', '>ليلى 🎈<', `>${'x'.repeat(32_767)}<`])
    assert.ok(sheet.includes(part), part.slice(0, 20));
  assert.match(sheet, /<v>1.5<\/v>.*<c t="b"><v>1<\/v>/);
});
