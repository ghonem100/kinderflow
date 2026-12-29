/**
 * KF-S4-RPT-001, BR-13 — PERMANENT. No code publishes a report but the approval by a
 * person. Never delete this file. When it fails, somebody opened another way to the
 * family: close it, or change the lists here knowing what they mean.
 *
 * The trigger `daily_report_guard` is the second lock (activity-schema.integration.mjs).
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

import { ReportStore } from '../dist/modules/activities/application/report-store.js';
import { NEXT, requireStep } from '../dist/modules/activities/domain/report-state.js';

const SRC = join(import.meta.dirname, '../src');
const files = readdirSync(SRC, { recursive: true, withFileTypes: true })
  .filter((it) => it.isFile() && it.name.endsWith('.ts') && !it.parentPath.includes('generated'))
  .map((it) => {
    const path = join(it.parentPath, it.name);
    return { name: relative(SRC, path), text: readFileSync(path, 'utf8') };
  });
const thatHave = (pattern) =>
  files.filter(({ text }) => pattern.test(text)).map(({ name }) => name);

describe('BR-13: a report reaches the family through an approval, or not at all', () => {
  test('two files write to the table: one opens a day, one moves a report', () => {
    assert.deepEqual(thatHave(/dailyReport\s*\.\s*(create|update|upsert|delete)/).sort(), [
      'modules/activities/application/report-days.ts',
      'modules/activities/application/report-store.ts',
    ]);
    const { text } = files.find(({ name }) => name.endsWith('report-days.ts'));
    assert.match(text, /data: \[\{ tenantId, childId, branchId, classroomId, date \}\]/);
  });
  test('no raw SQL touches it, in code', () => {
    assert.deepEqual(thatHave(/(UPDATE|INTO|FROM)\s+"?daily_reports/i), []);
  });
  test('one method publishes, it is private, and only `approve` calls it', () => {
    const methods = Object.getOwnPropertyNames(ReportStore.prototype).filter(
      (name) => name !== 'constructor',
    );
    // Every method of the store. A new one is a new question to this test.
    assert.deepEqual(methods.sort(), [
      'approve',
      'draft',
      'edit',
      'get',
      'open',
      'publish',
      'reject',
      'step',
      'update',
      'write',
    ]);
    const thatDo = (pattern) =>
      methods.filter((name) => pattern.test(ReportStore.prototype[name].toString()));
    assert.deepEqual(thatDo(/publishedAt|'PUBLISHED'/), ['publish']);
    assert.deepEqual(thatDo(/\.publish\(/), ['approve']);
    assert.deepEqual(thatDo(/'APPROVED'/), ['approve']);
    assert.match(ReportStore.prototype.approve.toString(), /approvedBy: approver\.userId/);
    const { text } = files.find(({ name }) => name.endsWith('report-store.ts'));
    assert.match(text, /private publish\(/);
  });
  test('one use case approves', () => {
    assert.deepEqual(thatHave(/\bstore\s*\.\s*approve\(/), [
      'modules/activities/application/reports.service.ts',
    ]);
  });
  test('the steps are these, and every other one is refused', () => {
    const states = Object.keys(NEXT);
    const allowed = new Set([
      'EMPTY DRAFTING',
      'DRAFTING PENDING_REVIEW',
      'PENDING_REVIEW APPROVED',
      'PENDING_REVIEW DRAFTING',
      'APPROVED PUBLISHED',
    ]);
    for (const from of states)
      for (const to of states)
        if (allowed.has(`${from} ${to}`)) requireStep(from, to);
        else assert.throws(() => requireStep(from, to), { code: 'STATE_TRANSITION_INVALID' });
  });
});
