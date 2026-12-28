/**
 * Config boot from `.env.example` — KF-S0-OPS-002a, closing KF-S0-OPS-002 AC3.
 *
 * `.env.example` is the file a new developer copies to `.env` (scripts/
 * dev-setup.sh does it for them). If it falls behind the config schema, the
 * first `pnpm dev` after a fresh clone dies with a ConfigError and the
 * onboarding promise is broken. So:
 *
 *   1. The config module boots from `.env.example` alone.
 *   2. Every variable the schema declares appears in `.env.example`, defaulted
 *      ones included, so the file documents every knob.
 *   3. Removing any variable the schema REQUIRES fails the boot and the error
 *      names that variable: proof the test above is not passing on defaults.
 *
 * No database: loadConfig only parses the environment.
 * Run: pnpm --filter @kf/api test   (after `build`; turbo does this)
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { parseEnv } from 'node:util';
import { fileURLToPath } from 'node:url';

import {
  ConfigError,
  configSchema,
  loadConfig,
} from '../dist/shared-kernel/config/config.schema.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const examplePath = path.resolve(here, '..', '..', '..', '.env.example');
const example = parseEnv(fs.readFileSync(examplePath, 'utf8'));

const declared = Object.keys(configSchema.shape);
/** A key is required when the schema rejects its absence. */
const required = declared.filter((key) => !configSchema.shape[key].safeParse(undefined).success);

test('the config module boots from .env.example alone', () => {
  const config = loadConfig({ ...example });
  assert.ok(config.database.url.startsWith('postgres'), 'database url parsed');
  assert.ok(config.redis.url.startsWith('redis'), 'redis url parsed');
});

test('every variable the config schema declares is documented in .env.example', () => {
  const missing = declared.filter((key) => key !== 'NODE_ENV' && !(key in example));
  assert.deepEqual(missing, [], `.env.example is missing: ${missing.join(', ')}`);
});

test('the schema has required variables, so the boot test is not passing on defaults', () => {
  assert.ok(required.length > 0, 'no required variables found');
  assert.ok(required.includes('KF_DATABASE_URL'));
});

for (const key of required) {
  test(`removing ${key} from .env.example fails the boot, naming it`, () => {
    const env = { ...example };
    delete env[key];
    assert.throws(
      () => loadConfig(env),
      (error) =>
        error instanceof ConfigError && error.problems.some((p) => p.startsWith(`${key}:`)),
    );
  });
}
