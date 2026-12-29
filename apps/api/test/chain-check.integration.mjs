/**
 * KF-S7-PLAT-006 — the nightly check of the audit log and its anchors. NEEDS POSTGRESQL,
 * REDIS, MAILPIT AND THE S3 STORAGE of the dev stack.
 *
 * Tampering is done as the superuser: no role of the application can.
 *
 * Run: pnpm --filter @kf/api test:auth
 */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import process from 'node:process';
import { setTimeout as delay } from 'node:timers/promises';

import { runWithAuditContext } from '../dist/shared-kernel/audit/audit-context.js';
import { AuditWriter } from '../dist/shared-kernel/audit/audit-writer.js';
import { AuditWorkerModule } from '../dist/shared-kernel/audit/audit.module.js';
import { AUDIT_CHAIN_QUEUE, ChainCheck } from '../dist/shared-kernel/audit/chain-check.js';
import { ConfigError, loadConfig } from '../dist/shared-kernel/config/config.schema.js';
import { MailWorkerModule } from '../dist/shared-kernel/mail/mail.module.js';
import { QueueRegistry } from '../dist/shared-kernel/queue/queue.registry.js';
import { Bucket } from '../dist/shared-kernel/storage/object-store.js';
import { OFFLINE_ENV } from './support/app-harness.mjs';
import { authHarness } from './support/auth-harness.mjs';

const ONCALL = `oncall-${randomUUID()}@example.test`;
const S3 = {
  endpoint: process.env.KF_S3_ENDPOINT ?? 'http://localhost:9000',
  region: 'us-east-1',
  accessKeyId: process.env.KF_S3_ACCESS_KEY_ID ?? 'kf_dev_minio',
  secretAccessKey: process.env.KF_S3_SECRET_ACCESS_KEY ?? 'dev_only_minio_password',
  forcePathStyle: true,
};
const ANCHORS = {
  KF_ANCHOR_S3_ENDPOINT: S3.endpoint,
  KF_ANCHOR_S3_REGION: S3.region,
  KF_ANCHOR_S3_ACCESS_KEY_ID: S3.accessKeyId,
  KF_ANCHOR_S3_SECRET_ACCESS_KEY: S3.secretAccessKey,
  KF_ANCHOR_S3_BUCKET: 'kf-anchors',
  KF_ANCHOR_S3_FORCE_PATH_STYLE: 'true',
};
const bucket = (name) => new Bucket({ ...S3, bucket: name });
const anchorOf = async (chain) => {
  const bytes = await bucket('kf-anchors').read(`chains/${chain}/latest.json`);
  return bytes && JSON.parse(bytes.toString());
};
const kf = authHarness();
// The platform's chain of an earlier run is not that of this database.
before(async () => {
  await bucket('kf-anchors').remove('chains/platform/latest.json');
  await kf.start([AuditWorkerModule, MailWorkerModule], { ...ANCHORS, KF_ONCALL_EMAIL: ONCALL });
});
after(() => kf.stop());

const write = (tenantId, times = 3) =>
  kf.inTenant(tenantId, async () => {
    for (let i = 0; i < times; i++)
      await runWithAuditContext({ actorId: null, traceId: 'test', ip: null }, () =>
        kf.app.get(AuditWriter).write({ action: 'SEC-DATA-003', after: { step: i } }),
      );
  });
const check = () => kf.app.get(ChainCheck).check();
const alerts = () =>
  kf.sql(
    `SELECT diff->'chain'->>'after' AS chain, diff->'reason'->>'after' AS reason
       FROM audit_log WHERE action = 'SEC-PLAT-003' AND tenant_id IS NULL ORDER BY chain_seq`,
  );
const broken = { code: 'JOB_NON_RETRYABLE' };

test('AC2 — a log that is intact gets an anchor, away from the media and the backups', async () => {
  const { id } = await kf.tenant();
  await write(id);
  await check();
  const [head] = await kf.sql(
    `SELECT chain_seq::int AS seq, row_hash AS hash FROM audit_log
      WHERE tenant_id = $1 ORDER BY chain_seq DESC LIMIT 1`,
    [id],
  );
  const anchor = await anchorOf(id);
  assert.deepEqual([anchor.chain, anchor.seq, anchor.hash], [id, head.seq, head.hash]);
  const key = `chains/${id}/${new Date().toISOString().slice(0, 10)}.json`;
  assert.ok(await bucket('kf-anchors').read(key), 'one for the day, which stays');
  for (const other of ['kf-media', 'kf-backups']) assert.equal(await bucket(other).read(key), null);

  // It grows, and the next check goes on from there.
  await write(id, 2);
  await check();
  assert.equal((await anchorOf(id)).seq, head.seq + 2);
  assert.deepEqual(await alerts(), []);
});

test('AC1 — a changed row fails the job and calls whoever is on duty', async () => {
  const [{ id }, { id: fine }] = [await kf.tenant(), await kf.tenant()];
  await write(id);
  await write(fine);
  await check();
  const before = await anchorOf(id);
  await write(id, 1);
  await write(fine, 1);
  await kf.sql(
    `UPDATE audit_log SET diff = '{"step":{"before":null,"after":9}}'
      WHERE tenant_id = $1 AND chain_seq = 2`,
    [id],
  );
  // As the worker runs it.
  const queues = kf.app.get(QueueRegistry);
  await queues.queue(AUDIT_CHAIN_QUEUE).add('check', {});
  let dead = [];
  for (let i = 0; i < 100 && dead.length === 0; i++) {
    await delay(100);
    dead = await queues.deadLetterQueue(AUDIT_CHAIN_QUEUE).getJobs();
  }
  assert.equal(dead.length, 1, 'tried once, and left for a person');
  assert.deepEqual(await alerts(), [{ chain: id, reason: 'ROW_HASH_MISMATCH' }]);
  const line = kf.logs.lines.find((l) => l.security_event === 'SEC-PLAT-003');
  assert.deepEqual([line.level, line.chain, line.chain_seq], ['error', id, 2]);
  const [mail] = await kf.mail(ONCALL);
  assert.match(mail.Text, new RegExp(id));
  assert.deepEqual(await anchorOf(id), before, 'a broken chain gets no new anchor');
  assert.equal((await anchorOf(fine)).seq, 4, 'the others are checked all the same');

  await kf.sql('DELETE FROM audit_log WHERE tenant_id = $1 AND chain_seq >= 2', [id]);
  await assert.rejects(check(), broken);
  assert.equal((await alerts()).at(-1).reason, 'HEAD_MISMATCH', 'the end was cut off');
  await kf.sql('DELETE FROM audit_log WHERE tenant_id = $1', [id]);
  await assert.rejects(check(), broken);
  assert.equal((await alerts()).at(-1).reason, 'HEAD_MISMATCH', 'all of it is gone');
});

test('AC2 — the anchors cannot be beside the media or the backups', () => {
  const load = (more) => loadConfig({ ...OFFLINE_ENV, ...ANCHORS, ...more });
  assert.equal(load({}).anchors.bucket, 'kf-anchors');
  assert.equal(loadConfig(OFFLINE_ENV).anchors, null);
  for (const more of [
    { KF_ANCHOR_S3_BUCKET: OFFLINE_ENV.KF_S3_BUCKET_MEDIA },
    { KF_ANCHOR_S3_BUCKET: 'b', KF_S3_BUCKET_BACKUPS: 'b' },
    { KF_ANCHOR_S3_REGION: '' },
  ])
    assert.throws(() => load(more), ConfigError, JSON.stringify(more));
  try {
    loadConfig({ ...OFFLINE_ENV, NODE_ENV: 'production' });
    assert.fail('it started');
  } catch (error) {
    for (const name of ['KF_ANCHOR_S3_ENDPOINT', 'KF_ONCALL_EMAIL'])
      assert.match(error.message, new RegExp(name));
  }
});
