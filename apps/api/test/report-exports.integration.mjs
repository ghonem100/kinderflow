/**
 * KF-S4-RPT-005 — published reports as a file (SEC-DATA-001, BR-13). NEEDS POSTGRESQL,
 * REDIS AND THE S3 STORAGE of the dev stack.
 *
 * Run: pnpm --filter @kf/api test:auth
 */
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import process from 'node:process';
import { setTimeout as delay } from 'node:timers/promises';

import { ExportWorker } from '../dist/modules/activities/application/export-worker.js';
import { csvOf } from '../dist/modules/activities/domain/report-csv.js';
import { ActivitiesWorkerModule } from '../dist/modules/activities/index.js';
import { CommunicationWorkerModule } from '../dist/modules/communication/index.js';
import { MediaWorker } from '../dist/modules/media/application/media-worker.js';
import { MediaWorkerModule } from '../dist/modules/media/index.js';
import { OutboxWorkerModule } from '../dist/shared-kernel/outbox/outbox.module.js';
import { authHarness } from './support/auth-harness.mjs';
import { nurseryKit, ok, refused } from './support/nursery.mjs';

const kf = authHarness();
const { nursery, eventsOf } = nurseryKit(kf);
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
    [ActivitiesWorkerModule, CommunicationWorkerModule, MediaWorkerModule, OutboxWorkerModule],
    { ...S3, KF_OUTBOX_EVERY_MS: '100' },
  ),
);
after(() => kf.stop());
beforeEach(() => kf.clearRateLimits());

const RANGE = { kind: 'daily_reports', from: '2026-09-01', to: '2026-09-30' };
const ask = (person, more = {}, key = randomUUID()) =>
  person.post('/analytics/exports', { ...RANGE, ...more }, undefined, { 'idempotency-key': key });
async function file(person, id) {
  for (let i = 0; i < 100; i++) {
    const it = ok(await person.get(`/media/${id}`));
    if (it.status === 'READY') return it;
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
  assert.equal(asked.status, 'PROCESSING');
  assert.equal(ok(await ask(owner, {}, key), 202).id, asked.id, 'the same request, one file');
  const made = await file(owner, asked.id);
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
    [audits[1].diff.report_count.after, audits[1].diff.requested_by.after],
    [2, owner.user.id],
  );
  assert.equal((await eventsOf(id, 'ReportsExported')).length, 1);
  for (const person of [owner, partner]) {
    let told = [];
    for (let i = 0; i < 100 && told.length === 0; i++) {
      told = ok(await person.get('/notifications')).filter(
        ({ type }) => type === 'ReportsExported',
      );
      if (told.length === 0) await delay(100);
    }
    assert.deepEqual([told.length, told[0].data.media_id], [1, asked.id]);
  }

  // The file is for the one who asked, also when another owner knows its id.
  refused(await partner.get(`/media/${asked.id}`), 404);
  refused(await place.manager.get(`/media/${asked.id}`), 403);

  // One branch of two.
  const elsewhere = await kf.branch(id);
  const empty = ok(await ask(owner, { branch_id: elsewhere }), 202);
  assert.equal((await textOf(await file(owner, empty.id))).text.trim().split('\r\n').length, 1);
  const here = ok(await ask(owner, { branch_id: branch }), 202);
  assert.equal((await textOf(await file(owner, here.id))).text.trim().split('\r\n').length, 3);

  // It does not stay.
  await kf.sql(`UPDATE media_assets SET created_at = now() - interval '25 hours' WHERE id = $1`, [
    asked.id,
  ]);
  await kf.app.get(MediaWorker).sweep();
  refused(await owner.get(`/media/${asked.id}`), 404);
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
    mediaId: id,
    requestedBy: owner.user.id,
    filter: { from: RANGE.from, to: RANGE.to, branch_id: null },
  });
  assert.equal((await kf.auditRows(place.id, 'SEC-DATA-001')).length, 2);
});

test('RPT-005 — a text cannot become a formula, or a second cell', () => {
  const lines = csvOf(['a'], [['=1+1'], ['-2'], ['@x'], ['a "b", c'], ['two\nlines'], [null]]);
  assert.equal(
    lines.toString(),
    `\uFEFFa\r\n'=1+1\r\n'-2\r\n'@x\r\n"a ""b"", c"\r\n"two\nlines"\r\n\r\n`,
  );
});
