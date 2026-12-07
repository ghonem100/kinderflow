/**
 * Fixture suite for the module-boundary gate (KF-S0-CI-002).
 *
 * Each directory under `__fixtures__/` mirrors the repository layout. `clean/`
 * holds every allowed shape and must pass. Every other directory is named after
 * exactly one rule and holds violations of that rule only: the gate must fail
 * on it, name the rule, and name the offending file. Together they prove each
 * rule is live (red) and that the allowed shapes stay green.
 *
 * Run with `pnpm test:boundaries`. No build, no database.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const gateDir = path.resolve(here, '..');
const fixturesDir = path.join(gateDir, '__fixtures__');
const configPath = path.join(gateDir, 'config.mjs');

const { default: config } = await import(configPath);
// The package `exports` map hides package.json and bin/, so locate the CLI from
// the root install that `pnpm lint:boundaries` itself uses.
const repoRoot = path.resolve(gateDir, '..', '..');
const cliPath = path.join(
  repoRoot,
  'node_modules',
  'dependency-cruiser',
  'bin',
  'dependency-cruiser.mjs',
);

const RULES = config.forbidden.map((rule) => rule.name);

/** Runs the gate the way `pnpm lint:boundaries` does, from inside a fixture. */
const cruise = (fixture) => {
  const cwd = path.join(fixturesDir, fixture);
  const roots = ['apps', 'packages'].filter((root) => existsSync(path.join(cwd, root)));
  const result = spawnSync(process.execPath, [cliPath, '--config', configPath, ...roots], {
    cwd,
    encoding: 'utf8',
  });
  return { status: result.status, output: `${result.stdout}${result.stderr}` };
};

/** `error <rule>: <from> → <to>` lines, as the default `err` reporter prints them. */
const violations = (output) =>
  [...output.matchAll(/error ([\w-]+): (\S+) → (\S+)/g)].map(([, rule, from, to]) => ({
    rule,
    from,
    to,
  }));

test('there is a violating fixture for every rule, and no fixture without a rule', () => {
  const fixtures = readdirSync(fixturesDir).filter((name) => name !== 'clean');
  assert.deepEqual([...fixtures].sort(), [...RULES].sort());
});

test('clean fixture: every allowed shape passes', () => {
  const { status, output } = cruise('clean');
  assert.equal(status, 0, output);
  assert.deepEqual(violations(output), []);
  assert.match(output, /no dependency violations found/);
});

const EXPECTED = {
  'no-cross-module-deep-import': [
    [
      'apps/api/src/modules/attendance/application/check-out.ts',
      'apps/api/src/modules/billing/domain/invoice.ts',
    ],
  ],
  'no-framework-in-domain': [
    ['apps/api/src/modules/billing/domain/invoice.ts', '@nestjs/common'],
    ['apps/api/src/modules/children/domain/child.ts', '@prisma/client'],
  ],
  'no-packages-to-apps': [['packages/ui/src/version.ts', 'apps/api/src/index.ts']],
  'no-dependencies-in-shared': [
    ['packages/shared/src/hash.ts', 'crypto'],
    ['packages/shared/src/index.ts', '@nestjs/common'],
  ],
};

for (const rule of RULES) {
  test(`${rule}: the fixture fails the gate, naming the rule and the offending path`, () => {
    const { status, output } = cruise(rule);
    assert.notEqual(status, 0, `gate passed on the ${rule} fixture:\n${output}`);

    const found = violations(output);
    assert.ok(
      found.every((violation) => violation.rule === rule),
      `fixture for ${rule} tripped another rule:\n${output}`,
    );
    const pairs = found.map(({ from, to }) => [from, to]).sort();
    assert.deepEqual(pairs, [...EXPECTED[rule]].sort(), output);
  });
}
