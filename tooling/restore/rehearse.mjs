#!/usr/bin/env node
/**
 * Rehearsal of a restore (KF-S7-QA-005; SAD §6.4). The runbook is
 * docs/09_Deployment/Restore_Runbook.md, and this does its steps on throwaway containers:
 *
 *   pnpm build --filter @kf/api && node tooling/restore/rehearse.mjs
 *
 * A PostgreSQL server with 25 nurseries archives its log to a store. It is killed while the app
 * writes, its disk is thrown away, and a new server is made from the store alone. Then the rows
 * are counted, the export of a nursery is compared, and the audit chains are walked. At the end
 * the nightly dump is restored as well. Needs the dev stack (Redis, storage, Mailpit) and Docker.
 */
import { spawnSync } from 'node:child_process';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { performance } from 'node:perf_hooks';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const PRIMARY = { name: 'kf-dr-primary', port: '5440' };
const RESTORED = { name: 'kf-dr-restored', port: '5441' };
const STORE = 'kf-dr-store';
/** The log goes to the store at least this often, so no more than this is lost. */
const ARCHIVE_SECONDS = 60;
process.env.KF_POSTGRES_PORT = PRIMARY.port;

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const from = (file) => import(path.join(root, 'apps/api', file));
const { scratchDatabase, withClient } = await from('test/isolation/db.mjs');
const { authHarness } = await from('test/support/auth-harness.mjs');
const { billingKit } = await from('test/support/billing.mjs');
const { runWithAuditContext } = await from('dist/shared-kernel/audit/audit-context.js');
const { AuditWriter } = await from('dist/shared-kernel/audit/audit-writer.js');
const { AuditWorkerModule } = await from('dist/shared-kernel/audit/audit.module.js');
const { ChainCheck } = await from('dist/shared-kernel/audit/chain-check.js');
const { PrismaService } = await from('dist/shared-kernel/database/prisma.service.js');
const { MailWorkerModule } = await from('dist/shared-kernel/mail/mail.module.js');
const { Bucket } = await from('dist/shared-kernel/storage/object-store.js');
const { ArchiveWorker } = await from('dist/modules/platform/application/archive-worker.js');
const { PlatformWorkerModule } = await from('dist/modules/platform/platform.module.js');
const { unzip } = await import(path.join(root, 'tooling/archive/open.mjs'));

const IMAGE = /image: (postgres:\S+)/.exec(
  readFileSync(path.join(root, 'infrastructure/compose/dev.yml'), 'utf8'),
)[1];
const env = (name, fallback) => process.env[name] ?? fallback;
const S3 = {
  endpoint: env('KF_S3_ENDPOINT', 'http://localhost:9000'),
  region: 'us-east-1',
  accessKeyId: env('KF_S3_ACCESS_KEY_ID', 'kf_dev_minio'),
  secretAccessKey: env('KF_S3_SECRET_ACCESS_KEY', 'dev_only_minio_password'),
  forcePathStyle: true,
};
const APP_ENV = Object.fromEntries(
  ['KF_S3', 'KF_ANCHOR_S3'].flatMap((prefix) => [
    [`${prefix}_ENDPOINT`, S3.endpoint],
    [`${prefix}_REGION`, S3.region],
    [`${prefix}_ACCESS_KEY_ID`, S3.accessKeyId],
    [`${prefix}_SECRET_ACCESS_KEY`, S3.secretAccessKey],
    [`${prefix}_FORCE_PATH_STYLE`, 'true'],
  ]),
);
APP_ENV.KF_ANCHOR_S3_BUCKET = 'kf-anchors';
APP_ENV.KF_ONCALL_EMAIL = `oncall-${randomUUID()}@example.test`;

const report = {};
const log = (text) => process.stderr.write(`${text}\n`);
async function timed(name, run) {
  const started = performance.now();
  const result = await run();
  report[name] = `${((performance.now() - started) / 1000).toFixed(1)} s`;
  log(`${name}: ${report[name]}`);
  return result;
}
function docker(...args) {
  const { status, stdout, stderr } = spawnSync('docker', args, {
    encoding: 'utf8',
    maxBuffer: 1 << 28,
  });
  if (status !== 0) throw new Error(`docker ${args.slice(0, 3).join(' ')}: ${stderr}`);
  return stdout.trim();
}
const inside = (server, script) =>
  docker('exec', '-u', 'postgres', server.name, 'bash', '-euo', 'pipefail', '-c', script);
const passwords = [
  'KF_POSTGRES_PASSWORD',
  'KF_DB_API_PASSWORD',
  'KF_DB_WORKER_PASSWORD',
  'KF_DB_MIGRATOR_PASSWORD',
  'KF_DB_AUDIT_WRITER_PASSWORD',
];
function run(server, settings) {
  docker(
    ...['run', '-d', '--name', server.name, '-p', `127.0.0.1:${server.port}:5432`],
    ...['-v', `${STORE}:/store`, '-v', `${server.name}-data:/var/lib/postgresql/data`],
    ...['-v', `${root}/infrastructure/compose/postgres/init:/docker-entrypoint-initdb.d:ro`],
    ...['-v', `${root}/infrastructure/postgres:/kf-bootstrap:ro`],
    ...passwords.flatMap((name) => ['-e', `${name}=${process.env[name]}`]),
    ...['-e', `POSTGRES_PASSWORD=${process.env.KF_POSTGRES_PASSWORD}`, '-e', 'POSTGRES_DB=kf_dev'],
    IMAGE,
    'postgres',
    ...['shared_preload_libraries=pg_stat_statements', ...settings].flatMap((it) => ['-c', it]),
  );
}
const superUrl = (server, database) =>
  `postgresql://postgres:${encodeURIComponent(process.env.KF_POSTGRES_PASSWORD)}@localhost:${server.port}/${database}`;
const ask = (server, database, text, values) =>
  withClient(superUrl(server, database), async (c) => (await c.query(text, values)).rows);
async function ready(server, database, isReady = 'SELECT true AS ok') {
  for (let i = 0; i < 6_000; i++) {
    const [row] = await ask(server, database, isReady).catch(() => []);
    if (row?.ok) return;
    await delay(100);
  }
  throw new Error(`${server.name} did not start:\n${docker('logs', '--tail', '40', server.name)}`);
}
function clean() {
  for (const { name } of [PRIMARY, RESTORED]) {
    spawnSync('docker', ['rm', '-f', '-v', name]);
    spawnSync('docker', ['volume', 'rm', '-f', `${name}-data`]);
  }
  spawnSync('docker', ['volume', 'rm', '-f', STORE]);
}

const counts = async (server, database) => {
  const tables = await ask(
    server,
    database,
    `SELECT c.oid::regclass::text AS name FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND NOT c.relispartition ORDER BY 1`,
  );
  const [row] = await ask(
    server,
    database,
    `SELECT ${tables.map(({ name }) => `(SELECT count(*)::int FROM ${name}) AS ${name}`).join(', ')}`,
  );
  return row;
};
/**
 * What the full export of a nursery holds: a checksum for each table. The rows have no order, so
 * another copy may divide a long table differently between its files.
 */
async function exported(kf, tenantId) {
  const worker = kf.app.get(ArchiveWorker);
  const zip = await kf.app.get(PrismaService).snapshot(tenantId, () => worker.pack(tenantId));
  const lines = {};
  for (const [name, bytes] of unzip(zip))
    if (name !== 'manifest.json')
      (lines[name.replace(/(\.\d+)?\.jsonl$/, '')] ??= []).push(...bytes.toString().split('\n'));
  return Object.fromEntries(
    Object.entries(lines).map(([name, rows]) => [
      name,
      createHash('sha256').update(rows.filter(Boolean).sort().join('\n')).digest('hex'),
    ]),
  );
}
const differences = (a, b) =>
  Object.keys(a)
    .filter((key) => a[key] !== b[key])
    .map((key) => `${key}: ${a[key]} → ${b[key]}`);

async function main() {
  clean();
  docker('volume', 'create', STORE);
  docker(
    'run',
    '--rm',
    '-v',
    `${STORE}:/store`,
    IMAGE,
    'sh',
    '-c',
    'mkdir /store/wal && chown -R postgres /store',
  );
  log('the server that will be lost');
  run(PRIMARY, [
    'archive_mode=on',
    `archive_timeout=${ARCHIVE_SECONDS}`,
    // Under another name until it is whole.
    'archive_command=test ! -f /store/wal/%f && cp %p /store/wal/%f.part && mv /store/wal/%f.part /store/wal/%f',
  ]);
  await ready(PRIMARY, 'kf_dev');
  await delay(3_000);
  await ready(PRIMARY, 'kf_dev');

  const db = scratchDatabase('kf_dr');
  await db.create();
  db.migrateAndSeed();
  const seed = readFileSync(path.join(root, 'tooling/load/seed.sql'), 'utf8');
  await ask(PRIMARY, db.name, seed.replaceAll(":'password_hash'", "'none'"));
  const modules = [PlatformWorkerModule, AuditWorkerModule, MailWorkerModule];
  const app = authHarness({ database: db });
  await new Bucket({ ...S3, bucket: 'kf-anchors' }).remove('chains/platform/latest.json');
  await app.start(modules, APP_ENV);
  const { family } = billingKit(app);
  const nursery = async () => {
    const place = await family();
    await place.invoice(150_000);
    await place.pay(50_000);
    await app.clearRateLimits();
    return place;
  };
  const sample = await nursery();
  const [big] = await ask(PRIMARY, db.name, "SELECT id FROM organizations WHERE slug = 'load-1'");

  await timed('base backup', () =>
    inside(PRIMARY, 'pg_basebackup -U postgres -D /store/base -Ft -z -X none -c fast'),
  );
  report['base backup size'] = inside(PRIMARY, 'du -h /store/base/base.tar.gz | cut -f1');

  log('the app goes on after the backup');
  await nursery();
  await app.app.get(ChainCheck).check();
  const before = {
    counts: await counts(PRIMARY, db.name),
    big: await exported(app, big.id),
  };
  const mark = () =>
    app.inTenant(sample.id, () =>
      runWithAuditContext({ actorId: null, traceId: 'rehearsal', ip: null }, () =>
        app.app.get(AuditWriter).write({ action: 'SEC-DATA-003', after: { step: marks } }),
      ),
    );
  let marks = 0;
  const until = Date.now() + (ARCHIVE_SECONDS * 2 + 30) * 1000;
  while (Date.now() < until) {
    await mark();
    marks += 1;
    await delay(1_000);
  }
  const lost = new Date();
  log('the server and its disk are gone');
  docker('kill', '-s', 'KILL', PRIMARY.name);
  docker('rm', '-f', '-v', PRIMARY.name);
  docker('volume', 'rm', `${PRIMARY.name}-data`);
  await app.app.close().catch(() => undefined);

  const urls = Object.fromEntries(
    Object.entries(db.urls).map(([name, url]) => [
      name,
      typeof url === 'string'
        ? url.replace(`:${PRIMARY.port}/`, `:${RESTORED.port}/`)
        : (database = db.name) => superUrl(RESTORED, database),
    ]),
  );
  const again = authHarness({ database: { ...db, urls } });
  await timed('restore in all', async () => {
    await timed('unpacking the base backup', () =>
      docker(
        ...['run', '--rm', '-u', 'root', '-v', `${STORE}:/store:ro`],
        ...['-v', `${RESTORED.name}-data:/data`, IMAGE, 'sh', '-euc'],
        'tar -xzf /store/base/base.tar.gz -C /data && touch /data/recovery.signal && chown -R postgres /data && chmod 700 /data',
      ),
    );
    await timed('replaying the log', async () => {
      run(RESTORED, [
        'restore_command=cp /store/wal/%f %p',
        'recovery_target_timeline=latest',
        'archive_mode=off',
      ]);
      await ready(RESTORED, db.name, 'SELECT NOT pg_is_in_recovery() AS ok');
    });
    await timed('starting the app', () => again.start(modules, APP_ENV));
  });

  const [last] = await ask(
    RESTORED,
    db.name,
    `SELECT count(*)::int AS marks, max(occurred_at) AS at
       FROM audit_log WHERE trace_id = 'rehearsal'`,
  );
  report['lost by the crash'] =
    `${((lost.getTime() - last.at.getTime()) / 1000).toFixed(0)} s, ${marks - last.marks} of ${marks} writes`;
  const after = await counts(RESTORED, db.name);
  report['rows compared'] = Object.values(after).reduce((sum, n) => sum + n, 0);
  report['tables with another count'] = differences(before.counts, {
    ...after,
    audit_log: after.audit_log - last.marks,
  });
  const files = await exported(again, big.id);
  report['export of a nursery of 200 children'] =
    `${Object.keys(files).length} tables, different: ${differences(before.big, files).length}`;
  report['tables of the export that differ'] = differences(before.big, files);
  report['audit chains against the anchors'] = await again.app
    .get(ChainCheck)
    .check()
    .then(() => 'intact', String);

  log('the nightly dump, into an empty database');
  await timed('dump', () =>
    inside(RESTORED, `pg_dump -U postgres -Fc -f /store/nightly.dump ${db.name}`),
  );
  report['dump size'] = inside(RESTORED, 'du -h /store/nightly.dump | cut -f1');
  const copy = `kf_dr_${randomBytes(4).toString('hex')}`;
  await timed('restore of the dump', () =>
    inside(
      RESTORED,
      `createdb -U postgres ${copy}
       pg_restore -U postgres -d ${copy} -j 4 --exit-on-error /store/nightly.dump`,
    ),
  );
  report['dump: tables with another count'] = differences(
    await counts(RESTORED, db.name),
    await counts(RESTORED, copy),
  );
  const guards = `SELECT (SELECT count(*)::int FROM pg_policy) AS policies,
      (SELECT count(*)::int FROM pg_trigger WHERE NOT tgisinternal) AS triggers,
      (SELECT count(*)::int FROM pg_class WHERE relforcerowsecurity) AS forced,
      (SELECT count(*)::int FROM information_schema.role_table_grants
        WHERE grantee LIKE 'kf_%' AND table_schema = 'public') AS grants`;
  const [[here], [there]] = [
    await ask(RESTORED, db.name, guards),
    await ask(RESTORED, copy, guards),
  ];
  report['policies, triggers and grants'] = here;
  report['dump: the same'] = differences(here, there).length === 0 || differences(here, there);
  await again.stop();
  await app.stop().catch(() => undefined);
}

try {
  await main();
} catch (error) {
  log(error.stack);
  process.exitCode = 1;
} finally {
  if (!process.argv.includes('--keep')) clean();
}
process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
process.exit();
