/**
 * KF-S0-RLS-003 — scratch-database plumbing for the isolation suites.
 *
 * Same discipline as `migration-seed.integration.mjs`: every run owns a fresh
 * `kf_iso_<random>` database, bootstraps it with the real M-000 file, and drops
 * it afterwards. A harness that ran against `kf_dev` would be measuring
 * whatever a developer last left there.
 *
 * The superuser is used for exactly two things: CREATE/DROP DATABASE and
 * running `bootstrap.sql` (both provisioning, both impossible for any runtime
 * role). Everything the harness ASSERTS runs as `kf_api`; fixture rows are
 * written as `kf_migrator` through ADR-010 §7 path (i). No probe ever holds an
 * elevated privilege.
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import pg from 'pg';

const here = path.dirname(fileURLToPath(import.meta.url));
export const apiRoot = path.resolve(here, '..', '..');
export const repoRoot = path.resolve(apiRoot, '..', '..');

const envFile = path.join(repoRoot, '.env');
if (fs.existsSync(envFile)) process.loadEnvFile(envFile);

const HOST = process.env.KF_POSTGRES_HOST ?? 'localhost';
const PORT = process.env.KF_POSTGRES_PORT ?? '5432';
const SUPER_USER = process.env.KF_POSTGRES_USER ?? 'postgres';

const PASSWORDS = {
  super: process.env.KF_POSTGRES_PASSWORD,
  kf_migrator: process.env.KF_DB_MIGRATOR_PASSWORD,
  kf_api: process.env.KF_DB_API_PASSWORD,
  kf_audit_writer: process.env.KF_DB_AUDIT_WRITER_PASSWORD,
};

const url = (user, password, database) =>
  `postgresql://${user}:${encodeURIComponent(password)}@${HOST}:${PORT}/${database}`;

export async function withClient(connectionString, fn) {
  const client = new pg.Client({ connectionString });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

/** Creates, bootstraps and later drops one scratch database. */
export function scratchDatabase(prefix = 'kf_iso') {
  const name = `${prefix}_${crypto.randomBytes(6).toString('hex')}`;
  const urls = {
    super: (db = name) => url(SUPER_USER, PASSWORDS.super, db),
    migrator: url('kf_migrator', PASSWORDS.kf_migrator, name),
    api: url('kf_api', PASSWORDS.kf_api, name),
    auditWriter: url('kf_audit_writer', PASSWORDS.kf_audit_writer, name),
  };

  async function create() {
    for (const [key, value] of Object.entries(PASSWORDS)) {
      assert.ok(value, `password for ${key} is not set — copy .env.example to .env`);
    }
    try {
      await withClient(urls.super('postgres'), (c) => c.query(`CREATE DATABASE "${name}"`));
    } catch (error) {
      assert.fail(
        `could not reach PostgreSQL at ${HOST}:${PORT} as ${SUPER_USER}.\n` +
          '  Start it:  docker compose --env-file .env -f infrastructure/compose/dev.yml up -d --wait postgres\n' +
          `  Underlying error: ${error.message}`,
      );
    }
    const bootstrap = fs.readFileSync(
      path.join(repoRoot, 'infrastructure', 'postgres', 'bootstrap.sql'),
      'utf8',
    );
    await withClient(urls.super(), (c) => c.query(bootstrap));
  }

  async function drop() {
    await withClient(urls.super('postgres'), (c) =>
      c.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`),
    );
  }

  /** `prisma migrate deploy` + seed, as kf_migrator, exactly as CI and prod do. */
  function migrateAndSeed() {
    for (const [command, args, label] of [
      ['npx', ['prisma', 'migrate', 'deploy'], 'migrate deploy'],
      [process.execPath, ['prisma/seed.mjs'], 'seed'],
    ]) {
      const result = spawnSync(command, args, {
        cwd: apiRoot,
        encoding: 'utf8',
        shell: process.platform === 'win32',
        env: {
          ...process.env,
          KF_DATABASE_MIGRATION_URL: `${urls.migrator}?schema=public`,
          KF_DATABASE_SHADOW_URL: '',
        },
      });
      assert.equal(result.status, 0, `${label} failed:\n${result.stdout}\n${result.stderr}`);
    }
  }

  return { name, urls, create, drop, migrateAndSeed };
}
