/**
 * Mutation testing of the code that calculates money (KF-S6-QA-001 AC2). It changes the
 * built files one small thing at a time, and counts how many changes the tests notice.
 *
 * Run: pnpm build && pnpm test:mutation [money|billing]
 * How to read it, and the changes that no test can notice: tooling/mutation/README.md.
 */
import { fileURLToPath, URL } from 'node:url';
import { availableParallelism } from 'node:os';
import process from 'node:process';

import { Stryker } from '@stryker-mutator/core';

const billing = 'dist/modules/billing/domain';
const TARGETS = {
  money: {
    folder: 'packages/shared',
    mutate: ['dist/money.js'],
    tests: ['money'],
  },
  billing: {
    folder: 'apps/api',
    mutate: ['discounts', 'invoice', 'settle', 'siblings', 'reminders'].map(
      (name) => `${billing}/${name}.js`,
    ),
    tests: ['discounts', 'invoice-rules', 'settle', 'reminders'],
  },
};
/** Below this the run fails. */
const THRESHOLD = 90;

const root = fileURLToPath(new URL('../../', import.meta.url));
const wanted = process.argv[2];
if (wanted !== undefined && !(wanted in TARGETS)) throw new Error(`no such target: ${wanted}`);

for (const [name, { folder, mutate, tests }] of Object.entries(TARGETS)) {
  if (wanted !== undefined && wanted !== name) continue;
  process.chdir(`${root}${folder}`);
  await new Stryker({
    mutate,
    testRunner: 'command',
    commandRunner: {
      command: `node --test ${tests.map((file) => `test/${file}.test.mjs`).join(' ')}`,
    },
    // Only what these tests need is copied.
    ignorePatterns: ['**', '!package.json', '!dist/**', '!test/*.test.mjs'],
    concurrency: Math.max(1, availableParallelism() - 1),
    timeoutMS: 20_000,
    reporters: ['clear-text', 'json'],
    clearTextReporter: { allowColor: false, reportTests: false, logTests: false },
    jsonReporter: { fileName: `${root}reports/mutation-${name}.json` },
    tempDirName: `${root}node_modules/.stryker-${name}`,
    thresholds: { high: 95, low: THRESHOLD, break: THRESHOLD },
    allowEmpty: false,
  }).runMutationTest();
}
