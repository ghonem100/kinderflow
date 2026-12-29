/**
 * KF-S7-ANLY-002 AC3 — PERMANENT. Analytics reads the domain and never writes to it: a
 * dashboard that could change what it shows would be a source of truth.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const MODULES = join(import.meta.dirname, '../src/modules');
/** What Analytics owns. */
const OWN = ['dataExport', 'kpiDailySnapshot'];
const filesOf = (dir) =>
  readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((it) => it.isFile() && it.name.endsWith('.ts'))
    .map((it) => join(it.parentPath, it.name));
const WRITES = /\.(\w+)\s*\.\s*(?:create|update|upsert|delete)(?:Many|ManyAndReturn)?\(/g;
const SQL_WRITES =
  /\b(?:INSERT\s+INTO|UPDATE\s+"?\w+"?\s+SET|DELETE\s+FROM|TRUNCATE|MERGE\s+INTO)\b/i;

test('analytics writes to its own tables and to no other', () => {
  const files = filesOf(join(MODULES, 'analytics'));
  assert.ok(files.length > 3);
  const written = files.flatMap((file) =>
    [...readFileSync(file, 'utf8').matchAll(WRITES)].map(([, model]) => model),
  );
  assert.deepEqual([...new Set(written)].sort(), OWN);
  for (const file of files) assert.doesNotMatch(readFileSync(file, 'utf8'), SQL_WRITES, file);
});

test('and no other module writes to them', () => {
  const others = filesOf(MODULES).filter((file) => !file.includes('/analytics/'));
  for (const file of others)
    assert.doesNotMatch(
      readFileSync(file, 'utf8'),
      new RegExp(OWN.join('|')),
      `${file} reaches for a daily figure`,
    );
});

test('what it asks the other modules for only reads', () => {
  const facts = filesOf(MODULES).filter((file) => file.endsWith('-facts.ts'));
  assert.equal(facts.length, 6);
  for (const file of facts) {
    const text = readFileSync(file, 'utf8');
    assert.doesNotMatch(text, SQL_WRITES, file);
    assert.deepEqual([...text.matchAll(WRITES)], [], file);
  }
});
