/** KF-S7-PLAT-001, -003 and -004 — the rules that need no database. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { URL } from 'node:url';

import { entryOf } from '../dist/modules/iam/domain/session-policy.js';
import { resolveFlags } from '../dist/modules/tenancy/domain/flags.js';
import { QUEUE_NAMES } from '../dist/shared-kernel/queue/queue-names.js';

test('who comes into a nursery that is closed', () => {
  const now = new Date('2026-06-10T00:00:00Z');
  const entry = (status, roles, until = null) =>
    entryOf(
      {
        tenant: { status, parentsReadUntil: until && new Date(until) },
        grants: roles.map((role) => ({ role, branchId: null, classroomId: null })),
      },
      now,
    );
  assert.equal(entryOf({ tenant: null, grants: [] }, now), 'open');
  for (const status of ['PROVISIONING', 'ACTIVE', 'PAST_DUE'])
    assert.equal(entry(status, ['OWNER']), 'open');
  assert.equal(entry('SUSPENDED', ['PARENT']), 'closed');
  assert.equal(entry('SUSPENDED', ['PARENT'], '2026-06-11'), 'read_only');
  assert.equal(entry('SUSPENDED', ['PARENT'], '2026-06-10'), 'closed');
  assert.equal(entry('SUSPENDED', ['PARENT', 'TEACHER'], '2026-06-11'), 'closed');
  assert.equal(entry('SUSPENDED', [], '2026-06-11'), 'closed');
  assert.equal(entry('PENDING_DELETION', ['PARENT'], '2026-06-11'), 'closed');
});

test('a tenant’s own value wins, but not over a kill switch that is off', () => {
  const row = (key, tenantId, isEnabled) => ({ key, tenantId, isEnabled });
  const value = (key, ...rows) => resolveFlags(rows)[key];
  assert.equal(value('ai_drafting'), true);
  assert.equal(value('ai_drafting', row('ai_drafting', 'a', false)), false);
  assert.equal(
    value('ai_drafting', row('ai_drafting', null, false), row('ai_drafting', 'a', true)),
    false,
  );
  assert.equal(value('later', row('later', null, false), row('later', 'a', true)), true);
  assert.equal(value('later', row('later', 'a', true)), true);
});

test('the health page knows every queue', () => {
  const root = new URL('../src/', import.meta.url);
  const found = readdirSync(root, { recursive: true })
    .filter((path) => path.endsWith('.ts') && !path.includes('generated'))
    .flatMap((path) => [
      ...readFileSync(new URL(path, root), 'utf8').matchAll(/_QUEUE = '([a-z-]+)'/g),
    ])
    .map(([, name]) => name);
  assert.deepEqual([...QUEUE_NAMES].sort(), found.sort());
});
