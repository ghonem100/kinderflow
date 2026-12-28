/** KF-S1-TENANT-006 — a broken limit is an error, never "unlimited". */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { resolveLimits } from '../dist/modules/tenancy/domain/plan-limits.js';

const PLAN = { max_children: 50, storage_gb: null, ai_tokens_daily: 0 };

test('overrides win key by key, and unknown keys are dropped', () => {
  assert.deepEqual(resolveLimits({ ...PLAN, _todo: 'F1' }, { storage_gb: 5 }), {
    max_children: 50,
    storage_gb: 5,
    ai_tokens_daily: 0,
  });
  assert.deepEqual(resolveLimits(PLAN, null), PLAN);
});

test('a missing or malformed limit throws', () => {
  for (const plan of [null, [], {}, { ...PLAN, max_children: '50' }, { ...PLAN, storage_gb: -1 }])
    assert.throws(() => resolveLimits(plan, null));
  assert.throws(() => resolveLimits(PLAN, { max_children: 1.5 }));
});
