#!/usr/bin/env node
/**
 * Load test of the morning (KF-S7-QA-001) and what the database did meanwhile (KF-S7-QA-002).
 *
 *   pnpm build --filter @kf/api && node tooling/load/run.mjs [--burst] [--rate=20] [--keep]
 *
 * Makes a scratch database, starts the API and the worker as they run in production, drives
 * them with k6 in Docker, and writes a report to tooling/load/report.json. Needs the dev
 * stack. Everything it starts and makes is gone afterwards.
 */
import { Buffer } from 'node:buffer';
import { spawn } from 'node:child_process';
import { generateKeyPairSync } from 'node:crypto';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

import { apiRoot, scratchDatabase, withClient } from '../../apps/api/test/isolation/db.mjs';

const require = createRequire(path.join(apiRoot, 'package.json'));
const { Redis } = require('ioredis');
const { hash } = require('@node-rs/argon2');

const here = path.dirname(fileURLToPath(import.meta.url));
const K6 = 'grafana/k6:2.4.0';
const args = new Map(process.argv.slice(2).map((it) => it.replace(/^--/, '').split('=')));
const PORT = 3999;
const BASE = `http://127.0.0.1:${PORT}/api/v1`;
const REDIS_URL = `redis://localhost:${process.env.KF_REDIS_PORT ?? '6379'}/14`;
const PASSWORD = 'load-test-only-2026';
const PREFIX = 'kf:load';

const db = scratchDatabase('kf_load');
const redis = new Redis(REDIS_URL, { lazyConnect: true });
const folder = mkdtempSync(path.join(tmpdir(), 'kf-load-'));
chmodSync(folder, 0o777);
const started = [];
const log = (text) => process.stderr.write(`${text}\n`);

const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const env = {
  ...process.env,
  NODE_ENV: 'test',
  KF_LOG_LEVEL: 'error',
  KF_API_PORT: String(PORT),
  KF_DATABASE_URL: db.urls.api,
  KF_REDIS_URL: REDIS_URL,
  KF_QUEUE_PREFIX: PREFIX,
  KF_TRUSTED_PROXY_HOPS: '1',
  KF_JWT_PRIVATE_KEY: Buffer.from(privateKey.export({ type: 'pkcs8', format: 'pem' })).toString(
    'base64',
  ),
};
const start = (file) => {
  const child = spawn(process.execPath, [`dist/${file}`], {
    cwd: apiRoot,
    env,
    stdio: ['ignore', 'inherit', 'inherit'],
  });
  started.push(child);
};

async function request(route, { body, address = '127.0.0.1' } = {}) {
  const res = await globalThis.fetch(`${BASE}${route}`, {
    method: body ? 'POST' : 'GET',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': address },
    ...(body && { body: JSON.stringify(body) }),
  });
  if (!res.ok) throw new Error(`${route}: ${res.status} ${await res.text()}`);
  return res.json();
}
let logins = 0;
/** Each from another address, as sign-ins are limited by address. */
async function tokenOf(login) {
  logins += 1;
  const address = `10.0.${logins >> 8}.${logins & 255}`;
  const body = { email: `${login}@load.example.test`, password: PASSWORD };
  const { data } = await request('/auth/login', { body, address });
  return data.access_token ?? enroll(data.mfa_token, address);
}
/** An owner sets up an authenticator app at the first sign-in (DISC-051). */
async function enroll(mfa_token, address) {
  const { codeAt } = await import('../../apps/api/dist/modules/iam/domain/totp.js');
  const { secret } = (await request('/auth/mfa/enroll', { body: { mfa_token }, address })).data;
  const code = codeAt(secret, Math.floor(Date.now() / 30_000));
  const body = { mfa_token, code };
  return (await request('/auth/mfa/verify', { body, address })).data.access_token;
}

const sql = (text) => withClient(db.urls.super(), async (c) => (await c.query(text)).rows);

async function people() {
  const rows = await sql(`
    SELECT c.id AS child, c.branch_id AS branch, u.email AS parent, o.slug, b.name_en,
           row_number() OVER (PARTITION BY c.branch_id ORDER BY c.id)::int AS place
      FROM children c JOIN organizations o ON o.id = c.tenant_id
      JOIN branches b ON b.id = c.branch_id
      JOIN child_guardians cg ON cg.child_id = c.id
      JOIN guardians g ON g.id = cg.guardian_id JOIN users u ON u.id = g.user_id
     ORDER BY md5(c.id::text)`);
  const tokens = {};
  const deskOf = ({ slug, name_en: name, place }) =>
    `desk-${slug.slice(5)}-${name.slice(7)}-${1 + (place % 2)}`;
  const parents = [];
  for (const row of rows) {
    const desk = deskOf(row);
    tokens[desk] ??= await tokenOf(desk);
    if (parents.length < 200)
      parents.push({ child: row.child, token: await tokenOf(row.parent.split('@')[0]) });
  }
  const owners = [];
  for (let n = 1; n <= 25; n++) owners.push(await tokenOf(`owner-${n}`));
  const gates = new Map(rows.map((row) => [row.branch, tokens[deskOf(row)]]));
  return {
    tokens,
    arrivals: rows.map((row) => ({ child: row.child, token: deskOf(row) })),
    parents,
    owners,
    gates: [...gates].map(([branch, token]) => ({ branch, token })),
  };
}

/** Jobs that wait, in all queues, and events that were not sent yet. */
async function waiting() {
  let jobs = 0;
  for (const kind of ['wait', 'prioritized', 'active'])
    for (const key of await redis.keys(`${PREFIX}:*:${kind}`)) {
      // A person looks at the first. The second drains as fast as the mail provider allows,
      // and the reminders of thousands of overdue invoices take minutes at 10 a second.
      if (key.includes('-dlq:') || key.includes('notifications-email')) continue;
      const type = await redis.type(key);
      jobs += type === 'list' ? await redis.llen(key) : await redis.zcard(key);
    }
  return jobs;
}
const deadLetters = () => redis.keys(`${PREFIX}:*-dlq:wait`);
const samples = [];
async function sample(c) {
  const { rows } = await c.query(`
    SELECT (SELECT count(*)::int FROM pg_stat_activity WHERE datname = current_database()
              AND usename = 'kf_api') AS connections,
           (SELECT count(*)::int FROM pg_stat_activity WHERE datname = current_database()
              AND usename = 'kf_api' AND state <> 'idle') AS busy,
           (SELECT count(*)::int FROM outbox_events WHERE processed_at IS NULL) AS outbox`);
  samples.push({ at: Date.now(), jobs: await waiting(), ...rows[0] });
}

const TOP = `
  SELECT calls::int, round(total_exec_time::numeric, 1)::float8 AS total_ms,
         round(mean_exec_time::numeric, 2)::float8 AS mean_ms,
         round(stddev_exec_time::numeric, 2)::float8 AS stddev_ms,
         round(max_exec_time::numeric, 1)::float8 AS max_ms, rows::int,
         regexp_replace(query, '\\s+', ' ', 'g') AS query
    FROM pg_stat_statements s JOIN pg_database d ON d.oid = s.dbid
    JOIN pg_roles r ON r.oid = s.userid
   WHERE d.datname = current_database() AND r.rolname = 'kf_api'
   ORDER BY total_exec_time DESC LIMIT 40`;
const INDEXES = `
  SELECT relname AS table, indexrelname AS index, idx_scan::int AS scans,
         pg_relation_size(indexrelid)::int AS bytes
    FROM pg_stat_user_indexes ORDER BY relname, indexrelname`;
const SCANS = `
  SELECT relname AS table, seq_scan::int, seq_tup_read::int8::float8, idx_scan::int, n_live_tup::int
    FROM pg_stat_user_tables WHERE seq_scan > 0 AND n_live_tup > 1000
   ORDER BY seq_tup_read DESC LIMIT 15`;

async function main() {
  await redis.connect();
  await redis.flushdb();
  log('making the database');
  await db.create();
  db.migrateAndSeed();
  const passwordHash = await hash(PASSWORD, {
    algorithm: 2,
    memoryCost: 19_456,
    timeCost: 2,
    parallelism: 1,
  });
  const seed = readFileSync(path.join(here, 'seed.sql'), 'utf8');
  await sql(seed.replaceAll(":'password_hash'", `'${passwordHash}'`));
  await sql('VACUUM ANALYZE');

  log('starting the API and the worker');
  start('main.js');
  start('worker.js');
  for (let i = 0; ; i++) {
    const ready = await request('/health/ready').catch((error) => error);
    if (!(ready instanceof Error)) break;
    if (i > 100) throw ready;
    await delay(200);
  }
  writeFileSync(path.join(folder, 'people.json'), JSON.stringify(await people()));
  // What the worker does for a new installation is not part of the morning.
  await delay(15_000);
  log(`dead letters before: ${await deadLetters()}`);
  await sql('SELECT pg_stat_statements_reset(); SELECT pg_stat_reset()');

  log('the morning');
  const k6 = spawn(
    'docker',
    [
      ...['run', '--rm', '--network', 'host', '-v', `${folder}:/load`, '-v', `${here}:/code:ro`],
      ...['-e', `BASE=${BASE}`, '-e', `RATE=${args.get('rate') ?? 20}`],
      ...['-e', `BURST=${args.has('burst') ? 1 : 0}`],
      ...[K6, 'run', '--quiet', '/code/morning.js'],
    ],
    { stdio: ['ignore', 'inherit', 'inherit'] },
  );
  let code;
  k6.once('exit', (value) => (code = value ?? 1));
  await withClient(db.urls.super(), async (c) => {
    while (code === undefined) {
      await sample(c);
      await delay(1_000);
    }
    const ended = Date.now();
    do {
      await sample(c);
      await delay(500);
    } while (
      (samples.at(-1).jobs > 0 || samples.at(-1).outbox > 0) &&
      Date.now() - ended < 300_000
    );
    log(
      `the queues were empty ${((Date.now() - ended) / 1000).toFixed(0)} s after the last request`,
    );
  });

  if (code !== 0 && !existsSync(path.join(folder, 'summary.json')))
    throw new Error(`k6 ended with ${code} and no summary`);
  const { metrics, state } = JSON.parse(readFileSync(path.join(folder, 'summary.json'), 'utf8'));
  const latencies = Object.fromEntries(
    Object.entries(metrics)
      .filter(([name]) => name.startsWith('http_req_duration'))
      .map(([name, { values }]) => [name.replace(/^http_req_duration/, '') || 'all', values]),
  );
  const report = {
    at: new Date().toISOString(),
    k6_exit: code,
    checks: Object.fromEntries(
      Object.entries(metrics)
        .filter(([name]) => name.startsWith('checks'))
        .map(([name, { values }]) => [name.replace(/^checks/, '') || 'all', values]),
    ),
    seconds: Math.round(state.testRunDurationMs / 1000),
    dropped: metrics.dropped_iterations?.values.count ?? 0,
    requests_per_second: metrics.http_reqs.values.rate,
    latencies,
    dead_letters: await deadLetters(),
    connections: Math.max(...samples.map((it) => it.connections)),
    busy: Math.max(...samples.map((it) => it.busy)),
    waiting: samples.map(({ at, jobs, outbox }) => [
      Math.round((at - samples[0].at) / 1000),
      jobs,
      outbox,
    ]),
    top: await sql(TOP),
    scans: await sql(SCANS),
    indexes: await sql(INDEXES),
  };
  writeFileSync(path.join(here, 'report.json'), JSON.stringify(report, null, 1));
  const long = new Set(['top', 'scans', 'indexes', 'waiting']);
  const short = Object.entries(report).filter(([name]) => !long.has(name));
  process.stdout.write(`${JSON.stringify(Object.fromEntries(short), null, 1)}\n`);
  return code;
}

try {
  process.exitCode = await main();
} catch (error) {
  log(error.stack);
  process.exitCode = 1;
} finally {
  for (const child of started) child.kill('SIGTERM');
  await Promise.all(
    started.map((child) =>
      child.exitCode === null ? new Promise((resolve) => child.once('exit', resolve)) : null,
    ),
  );
  await redis.flushdb().catch(() => undefined);
  redis.disconnect();
  if (!args.has('keep')) await db.drop();
  else log(`kept ${db.name}`);
  rmSync(folder, { recursive: true, force: true });
}
