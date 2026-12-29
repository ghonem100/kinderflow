/**
 * KF-S2-MEDIA-001 to -005 and KF-S2-CHILD-008 — files, from the upload link to the freed
 * storage. NEEDS POSTGRESQL, REDIS AND THE S3 STORAGE of the dev stack.
 *
 * Run: pnpm --filter @kf/api test:auth
 */
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { randomUUID } from 'node:crypto';
import process from 'node:process';
import { setTimeout as delay } from 'node:timers/promises';
import { URL } from 'node:url';

import sharp from 'sharp';

import { ChildrenWorkerModule } from '../dist/modules/children/index.js';
import { MediaWorker } from '../dist/modules/media/application/media-worker.js';
import { MediaWorkerModule } from '../dist/modules/media/index.js';
import { OutboxWorkerModule } from '../dist/shared-kernel/outbox/outbox.module.js';
import { ObjectStore } from '../dist/shared-kernel/storage/object-store.js';
import { authHarness } from './support/auth-harness.mjs';
import { nurseryKit, ok, others, refused } from './support/nursery.mjs';
import { HTML, jpegWithGps, pdf } from './support/sample-files.mjs';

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
  kf.start([OutboxWorkerModule, MediaWorkerModule, ChildrenWorkerModule], {
    ...S3,
    KF_OUTBOX_EVERY_MS: '100',
  }),
);
after(() => kf.stop());
beforeEach(() => kf.clearRateLimits());

const GB = 1024 ** 3;
const store = () => kf.app.get(ObjectStore);
const keyed = (key = randomUUID()) => ({ 'idempotency-key': key });
const withConsent = (...types) => ({ consents: types.map((type) => ({ type, granted: true })) });

const photoOf = (child, bytes, more = {}) => ({
  filename: 'photo.jpg',
  mime: 'image/jpeg',
  size: bytes.length,
  owner_type: 'child_photo',
  owner_id: child.id,
  ...more,
});
const send = ({ url, method, headers }, body) => globalThis.fetch(url, { method, headers, body });

/** Asks for a link and uploads, without the confirmation. */
async function sent(caller, request, bytes) {
  const { id, upload } = ok(await caller.post('/media/uploads', request, undefined, keyed()), 201);
  assert.equal((await send(upload, bytes)).status, 200);
  return { id, upload };
}
async function settled(caller, id) {
  for (let tries = 0; tries < 100; tries += 1) {
    const file = ok(await caller.get(`/media/${id}`));
    if (file.status !== 'PROCESSING') return file;
    await delay(50);
  }
  return assert.fail('the file is still being processed');
}
async function uploaded(caller, request, bytes) {
  const { id } = await sent(caller, request, bytes);
  assert.equal(ok(await caller.post(`/media/uploads/${id}/complete`)).status, 'PROCESSING');
  return settled(caller, id);
}
const status = async (id) =>
  (await kf.sql('SELECT status FROM media_assets WHERE id = $1', [id]))[0].status;

test('a photo goes up, is cleaned, and shows on the child', async () => {
  const { id, manager, as, admit } = await nursery();
  const owner = await as('OWNER');
  const child = await admit(withConsent('PHOTO_INTERNAL'));
  const bytes = await jpegWithGps(3000, 2000);
  const { id: mediaId, upload } = await sent(manager, photoOf(child, bytes), bytes);
  assert.ok(new URL(upload.url).pathname.includes(`/tenants/${id}/media/${mediaId}/`), 'AC1');

  const waiting = { photo_media_id: mediaId };
  refused(
    await manager.patch(`/children/${child.id}`, waiting, child.version),
    422,
    'VALIDATION_FAILED',
    '/photo_media_id',
  );
  ok(await manager.post(`/media/uploads/${mediaId}/complete`));
  const file = await settled(manager, mediaId);
  assert.equal(file.status, 'READY');

  const shown = await globalThis.fetch(file.links.url);
  assert.equal(shown.headers.get('content-type'), 'image/jpeg');
  const stored = Buffer.from(await shown.arrayBuffer());
  const meta = await sharp(stored).metadata();
  assert.deepEqual([meta.width, meta.exif], [2048, undefined], 'MEDIA-003 AC1');
  const thumb = await (await globalThis.fetch(file.links.thumb_url)).arrayBuffer();
  assert.equal(file.size_bytes, stored.length + thumb.byteLength, 'MEDIA-003 AC3');
  assert.ok(new Date(file.links.expires_at) - Date.now() <= 300_000);
  assert.equal(await store().size(`tenants/${id}/media/${mediaId}/upload`), null);

  // MEDIA-004 AC2: without its signature the link opens nothing.
  assert.equal((await globalThis.fetch(file.links.url.split('?')[0])).status, 403);

  const saved = ok(await manager.patch(`/children/${child.id}`, waiting, child.version));
  assert.equal(saved.photo_media_id, mediaId);
  assert.equal((await globalThis.fetch(saved.photo_thumb_url)).status, 200);
  const [listed] = ok(await manager.get('/children'));
  assert.ok(listed.photo_thumb_url);
  const roster = ok(await manager.get(`/classrooms/${child.classroom_id}/roster`));
  assert.ok(roster.children[0].photo_thumb_url);
  assert.equal(ok(await owner.get('/subscription')).usage.storage_bytes, file.size_bytes);
});

test('MEDIA-003 AC2 — a file of another type is quarantined and never served', async () => {
  const { id, manager, as, admit } = await nursery();
  const owner = await as('OWNER');
  const child = await admit(withConsent('PHOTO_INTERNAL'));
  const file = await uploaded(manager, photoOf(child, HTML), HTML);
  assert.equal(file.status, 'QUARANTINED');
  assert.equal(file.links, null);
  for (const name of ['upload', 'file', 'thumb'])
    assert.equal(await store().size(`tenants/${id}/media/${file.id}/${name}`), null, name);
  refused(
    await manager.patch(`/children/${child.id}`, { photo_media_id: file.id }, child.version),
    422,
    'VALIDATION_FAILED',
    '/photo_media_id',
  );
  assert.deepEqual(await eventsOf(id, 'MediaQuarantined'), [{ media_id: file.id }]);
  assert.equal((await kf.auditRows(id, 'MEDIA-QUARANTINED')).length, 1);
  assert.equal(ok(await owner.get('/subscription')).usage.storage_bytes, 0);
});

test('storage itself refuses another type or length than the link was made for', async () => {
  const { manager, admit } = await nursery();
  const child = await admit(withConsent('PHOTO_INTERNAL'));
  const bytes = await jpegWithGps();
  const request = photoOf(child, bytes);
  const { id, upload } = ok(await manager.post('/media/uploads', request, undefined, keyed()), 201);
  assert.equal((await send(upload, Buffer.concat([bytes, bytes]))).status, 403);
  const asHtml = { ...upload, headers: { 'content-type': 'text/html' } };
  assert.equal((await send(asHtml, bytes)).status, 403);
  refused(await manager.post(`/media/uploads/${id}/complete`), 409, 'STATE_TRANSITION_INVALID');
});

test('types, sizes and child_ids are checked before a link is given out', async () => {
  const { manager, admit, room } = await nursery();
  const child = await admit(withConsent('PHOTO_INTERNAL'));
  const ask = (more) =>
    manager.post('/media/uploads', photoOf(child, { length: 1000 }, more), undefined, keyed());
  for (const mime of ['image/svg+xml', 'text/html', 'image/gif', 'application/pdf'])
    refused(await ask({ mime }), 422, 'MEDIA_TYPE_UNSUPPORTED');
  refused(await ask({ size: 10 * 1024 ** 2 + 1 }), 422, 'MEDIA_TOO_LARGE');
  const document = { owner_type: 'child_document', mime: 'application/pdf' };
  ok(await ask({ ...document, size: 20 * 1024 ** 2 }), 201);
  await kf.clearRateLimits();
  refused(await ask({ ...document, size: 20 * 1024 ** 2 + 1 }), 422, 'MEDIA_TOO_LARGE');
  refused(await ask({ child_ids: [child.id] }), 422, 'VALIDATION_FAILED', '/child_ids');
  refused(await ask({ owner_id: randomUUID() }), 404, 'RESOURCE_NOT_FOUND');
  refused(
    await manager.post('/media/uploads', photoOf(child, { length: 1 })),
    400,
    'REQUEST_MALFORMED',
  );
  // Only teachers and receptionists take classroom photos.
  refused(
    await ask({ owner_type: 'classroom_photo', owner_id: room, child_ids: [child.id] }),
    403,
    'PERMISSION_DENIED',
  );
});

test('MEDIA-002 AC2 — a repeated request gets the same file, also when Redis forgot it', async () => {
  const { id, manager, admit } = await nursery();
  const child = await admit(withConsent('PHOTO_INTERNAL'));
  const request = photoOf(child, { length: 1000 });
  const key = keyed();
  const first = ok(await manager.post('/media/uploads', request, undefined, key), 201);
  assert.deepEqual(ok(await manager.post('/media/uploads', request, undefined, key), 201), first);
  const replies = await kf.redis.keys('kf:*idempotency:*');
  await kf.redis.del(replies);
  assert.equal(ok(await manager.post('/media/uploads', request, undefined, key), 201).id, first.id);
  refused(
    await manager.post('/media/uploads', { ...request, size: 5 }, undefined, key),
    409,
    'DUPLICATE_RESOURCE',
  );
  const rows = await kf.sql('SELECT id FROM media_assets WHERE tenant_id = $1', [id]);
  assert.equal(rows.length, 1);
});

test('BR-21 — a full plan gives out no link, and 90 % warns once', async () => {
  const { id, manager, as, admit } = await nursery();
  const owner = await as('OWNER');
  const child = await admit(withConsent('PHOTO_INTERNAL'));
  const limit = (gb) =>
    kf.sql('UPDATE subscriptions SET limit_overrides = $2 WHERE tenant_id = $1', [
      id,
      { max_children: null, storage_gb: gb },
    ]);
  /** A file that is there already, `share` of one GB. */
  const holding = async (share) => {
    const file = randomUUID();
    await kf.sql(
      `INSERT INTO media_assets (id, tenant_id, owner_type, owner_id, status, storage_key, filename,
                                 mime, size_bytes, sha256, request_key, attached_at)
       VALUES ($1, $2, 'child_document', $3, 'READY', $4, 'x', 'application/pdf', $5, 'x', $6, now())`,
      [file, id, child.id, `tenants/${id}/media/${file}`, Math.floor(share * GB), file],
    );
    return file;
  };
  const bytes = await jpegWithGps();
  await limit(1);
  const big = await holding(0.9 - 1000 / GB);
  await uploaded(manager, photoOf(child, bytes), bytes);
  await uploaded(manager, photoOf(child, bytes), bytes);
  const warnings = await eventsOf(id, 'StorageQuotaWarning');
  assert.equal(warnings.length, 1, 'MEDIA-005 AC1');
  assert.equal(warnings[0].limit_bytes, GB);

  const rest = await holding(0.1);
  const ask = () => manager.post('/media/uploads', photoOf(child, bytes), undefined, keyed());
  const full = await ask();
  refused(full, 422, 'STORAGE_QUOTA_EXCEEDED');
  assert.match(full.body.detail, /larger plan/);
  assert.equal(full.body.data, undefined);

  // MEDIA-005 AC2: a deleted file counts until its storage is freed.
  const used = async () => ok(await owner.get('/subscription')).usage.storage_bytes;
  const before = await used();
  await kf.sql(`UPDATE media_assets SET deleted_at = now() - interval '31 days' WHERE id = $1`, [
    big,
  ]);
  await kf.sql(`UPDATE media_assets SET deleted_at = now() - interval '29 days' WHERE id = $1`, [
    rest,
  ]);
  assert.equal(await used(), before);
  await kf.app.get(MediaWorker).sweep();
  assert.equal(await status(big), 'PURGED');
  assert.equal(await status(rest), 'READY');
  assert.ok((await used()) < before - 0.8 * GB);
  ok(await ask(), 201);
});

test('BR-19 — a classroom photo, for staff and for families', async () => {
  const { id, manager, room, as, admit, parentOf } = await nursery();
  const both = withConsent('PHOTO_INTERNAL', 'PHOTO_GROUP');
  const [one, two, shy] = [
    await admit(both),
    await admit(both),
    await admit(withConsent('DATA_PROCESSING')),
  ];
  const outsider = await admit(both);
  const teacher = await as('TEACHER', { classroomId: room });
  const [mother, stranger] = [await parentOf(one.id), await parentOf(outsider.id)];
  const bytes = await jpegWithGps();
  const request = (children) =>
    photoOf(one, bytes, {
      owner_type: 'classroom_photo',
      owner_id: room,
      child_ids: children.map((child) => child.id),
    });
  const ask = (children) => teacher.post('/media/uploads', request(children), undefined, keyed());
  refused(await ask([one, shy]), 403, 'CONSENT_REQUIRED');
  refused(await ask([one, { id: randomUUID() }]), 422, 'VALIDATION_FAILED', '/child_ids/1');

  const photo = await uploaded(teacher, request([one, two]), bytes);
  assert.deepEqual(new Set(photo.child_ids), new Set([one.id, two.id]));
  const seen = ok(await mother.get(`/media/${photo.id}`));
  assert.deepEqual(seen.child_ids, [one.id], 'not who else is in it');
  assert.equal((await globalThis.fetch(seen.links.url)).status, 200);
  refused(await stranger.get(`/media/${photo.id}`), 404, 'RESOURCE_NOT_FOUND');

  // MEDIA-004 AC1: another family takes its consent back.
  const consents = ok(await manager.get(`/children/${two.id}/consents`));
  const answer = (
    await kf.sql('SELECT guardian_id FROM child_guardians WHERE child_id = $1', [two.id])
  )[0];
  ok(
    await manager.put(
      `/children/${two.id}/consents`,
      { guardian_id: answer.guardian_id, consents: [{ type: 'PHOTO_GROUP', granted: false }] },
      consents.version,
    ),
  );
  refused(await mother.get(`/media/${photo.id}`), 403, 'CONSENT_REQUIRED');
  ok(await teacher.get(`/media/${photo.id}`));

  refused(await teacher.delete(`/media/${photo.id}`), 403, 'PERMISSION_DENIED');
  assert.equal((await manager.delete(`/media/${photo.id}`)).status, 204);
  refused(await teacher.get(`/media/${photo.id}`), 404, 'RESOURCE_NOT_FOUND');
  assert.equal((await kf.auditRows(id, 'MEDIA-REMOVED')).length, 1);
});

test('a profile photo needs the consent, and disappears without it', async () => {
  const { manager, admit, guardiansOf, parentOf } = await nursery();
  const bytes = await jpegWithGps();
  const silent = await admit();
  refused(
    await manager.post('/media/uploads', photoOf(silent, bytes), undefined, keyed()),
    403,
    'CONSENT_REQUIRED',
  );
  const child = await admit(withConsent('PHOTO_INTERNAL'));
  const parent = await parentOf(child.id);
  const photo = await uploaded(manager, photoOf(child, bytes), bytes);
  const path = `/children/${child.id}`;
  const saved = ok(await manager.patch(path, { photo_media_id: photo.id }, child.version));
  assert.ok(ok(await parent.get(path)).photo_thumb_url);
  ok(await parent.get(`/media/${photo.id}`));

  const [{ guardian }] = await guardiansOf(child.id);
  ok(
    await manager.put(
      `${path}/consents`,
      { guardian_id: guardian.id, consents: [{ type: 'PHOTO_INTERNAL', granted: false }] },
      1,
    ),
  );
  for (const caller of [manager, parent]) {
    assert.equal(ok(await caller.get(path)).photo_thumb_url, null);
    refused(await caller.get(`/media/${photo.id}`), 403, 'CONSENT_REQUIRED');
  }
  // Taking the photo off the profile gives the file up.
  const bare = ok(await manager.patch(path, { photo_media_id: null }, saved.version));
  assert.equal(bare.photo_media_id, null);
  refused(await manager.get(`/media/${photo.id}`), 404, 'RESOURCE_NOT_FOUND');
});

test('a pickup photo: from the parent, on one entry, and gone from it when deleted', async () => {
  const { as, room, manager, admit, parentOf } = await nursery();
  const child = await admit();
  const parent = await parentOf(child.id);
  const bytes = await jpegWithGps();
  const photo = await uploaded(
    parent,
    photoOf(child, bytes, { owner_type: 'pickup_photo' }),
    bytes,
  );
  const list = `/children/${child.id}/authorized-pickups`;
  const person = {
    full_name: 'Samir',
    relationship: 'Uncle',
    phone: '+201009876543',
    photo_media_id: photo.id,
  };
  const added = ok(await parent.post(list, person), 201);
  assert.ok(added.photo_thumb_url);
  refused(await parent.post(list, person), 422, 'VALIDATION_FAILED', '/photo_media_id');
  const [queued] = ok(await manager.get('/authorized-pickups?filter[status]=pending_approval'));
  assert.ok(queued.pickup.photo_thumb_url);
  const teacher = await as('TEACHER', { classroomId: room });
  assert.ok(others(ok(await teacher.get(list)))[0].photo_thumb_url);

  assert.equal((await manager.delete(`/media/${photo.id}`)).status, 204);
  const [bare] = others(ok(await parent.get(list)));
  assert.deepEqual([bare.photo_media_id, bare.photo_thumb_url], [null, null]);
});

test('CHILD-008 — documents: filed once, downloaded, soft-deleted', async () => {
  const { id, as, room, manager, admit, parentOf } = await nursery();
  const [child, other] = [await admit(), await admit()];
  const parent = await parentOf(child.id);
  const bytes = pdf();
  const request = photoOf(child, bytes, {
    owner_type: 'child_document',
    filename: 'شهادة.pdf',
    mime: 'application/pdf',
  });
  const list = `/children/${child.id}/documents`;
  const { id: mediaId } = await sent(parent, request, bytes);
  const form = { type: 'BIRTH_CERTIFICATE', title: 'Birth', media_id: mediaId };
  refused(await parent.post(list, form), 409, 'STATE_TRANSITION_INVALID');
  // Nobody else confirms it, and it is not that child's.
  refused(await manager.post(`/media/uploads/${mediaId}/complete`), 404, 'RESOURCE_NOT_FOUND');
  ok(await parent.post(`/media/uploads/${mediaId}/complete`));
  const file = await settled(parent, mediaId);
  refused(
    await manager.post(`/children/${other.id}/documents`, form),
    422,
    'VALIDATION_FAILED',
    '/media_id',
  );
  const filed = ok(await parent.post(list, { ...form, expires_on: '2030-01-31' }), 201);
  assert.deepEqual([filed.media.status, filed.expires_on], ['READY', '2030-01-31']);
  refused(await parent.post(list, form), 409, 'DUPLICATE_RESOURCE');

  const opened = await globalThis.fetch(file.links.url);
  assert.match(opened.headers.get('content-disposition'), /^attachment/);
  assert.deepEqual(Buffer.from(await opened.arrayBuffer()), bytes);
  assert.equal(file.links.thumb_url, null);

  const teacher = await as('TEACHER', { classroomId: room });
  refused(await teacher.get(list), 403, 'PERMISSION_DENIED');
  refused(await teacher.get(`/media/${mediaId}`), 403, 'PERMISSION_DENIED');
  refused(await parent.delete(`${list}/${filed.id}`), 403, 'PERMISSION_DENIED');
  assert.equal((await manager.delete(`${list}/${filed.id}`)).status, 204);
  assert.deepEqual(ok(await manager.get(list)), []);
  refused(await manager.get(`/media/${mediaId}`), 404, 'RESOURCE_NOT_FOUND');
  assert.ok(await store().size(`tenants/${id}/media/${mediaId}/file`), 'not deleted at once');
  await kf.app.get(MediaWorker).sweep(new Date(Date.now() + 31 * 86_400_000));
  assert.equal(await store().size(`tenants/${id}/media/${mediaId}/file`), null);
});

test('an upload that nothing uses is swept after a day, and one in use is not', async () => {
  const { id, manager, admit } = await nursery();
  const child = await admit(withConsent('PHOTO_INTERNAL'));
  const bytes = await jpegWithGps();
  const kept = await uploaded(manager, photoOf(child, bytes), bytes);
  ok(await manager.patch(`/children/${child.id}`, { photo_media_id: kept.id }, child.version));
  const forgotten = await uploaded(manager, photoOf(child, bytes), bytes);
  await kf.app.get(MediaWorker).sweep();
  assert.equal(await status(forgotten.id), 'READY');
  await kf.app.get(MediaWorker).sweep(new Date(Date.now() + 25 * 3_600_000));
  assert.deepEqual([await status(forgotten.id), await status(kept.id)], ['PURGED', 'READY']);
  assert.equal(await store().size(`tenants/${id}/media/${forgotten.id}/file`), null);
});

test('files of another nursery are missing, and the attempt is noted', async () => {
  const [mine, theirs] = [await nursery(), await nursery()];
  const child = await theirs.admit(withConsent('PHOTO_INTERNAL'));
  const bytes = await jpegWithGps();
  const { id: mediaId } = await sent(theirs.manager, photoOf(child, bytes), bytes);
  const own = await mine.admit(withConsent('PHOTO_INTERNAL'));
  refused(await mine.manager.post(`/media/uploads/${mediaId}/complete`), 404, 'RESOURCE_NOT_FOUND');
  refused(
    await mine.manager.post('/media/uploads', photoOf(child, bytes), undefined, keyed()),
    404,
    'RESOURCE_NOT_FOUND',
  );
  refused(
    await mine.manager.patch(`/children/${own.id}`, { photo_media_id: mediaId }, own.version),
    422,
    'VALIDATION_FAILED',
    '/photo_media_id',
  );
  assert.equal((await kf.auditRows(mine.id, 'SEC-PERM-003')).length, 2);
});
