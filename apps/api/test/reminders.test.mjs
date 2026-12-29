/** KF-S6-BILL-009 — which reminder is due. */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { reminderFor } from '../dist/modules/billing/domain/reminders.js';

test('a reminder is due on its day, and for two more if the worker was away', () => {
  const due = (sequence) => Array.from({ length: 18 }, (_, days) => reminderFor(days, sequence));
  assert.deepEqual(due([14, 3, 7]), [
    ...[null, null, null],
    ...[3, 3, 3, null],
    ...[7, 7, 7, null, null, null, null],
    ...[14, 14, 14, null],
  ]);
  assert.deepEqual(due([3, 4]).slice(3, 8), [3, 4, 4, 4, null]);
  assert.ok(due([]).every((day) => day === null));
});
