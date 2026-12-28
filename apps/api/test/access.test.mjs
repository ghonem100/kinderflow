/** KF-S1-IAM-003 — what a set of scopes reaches. */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { Access } from '../dist/shared-kernel/auth/access.js';
import { scopesOf, sessionWindow } from '../dist/modules/iam/domain/session-policy.js';

const reach = (...grants) => {
  const access = new Access(
    scopesOf(grants.map((g) => ({ branchId: null, classroomId: null, ...g }))),
  );
  return {
    b1: access.coversBranch('b1'),
    b2: access.coversBranch('b2'),
    c1: access.coversClassroom({ id: 'c1', branchId: 'b1' }),
    c2: access.coversClassroom({ id: 'c2', branchId: 'b1' }),
  };
};
const ALL = { b1: true, b2: true, c1: true, c2: true };
const NONE = { b1: false, b2: false, c1: false, c2: false };

test('each role reaches what RBAC §2.3 says', () => {
  assert.deepEqual(reach({ role: 'OWNER' }), ALL);
  assert.deepEqual(reach({ role: 'ACCOUNTANT' }), ALL);
  assert.deepEqual(reach({ role: 'BRANCH_MANAGER', branchId: 'b1' }), { ...ALL, b2: false });
  assert.deepEqual(reach({ role: 'TEACHER', classroomId: 'c1' }), { ...NONE, c1: true });
});

test('AC2 — a parent reaches nothing until S2 replaces the stub', () => {
  assert.deepEqual(reach({ role: 'PARENT' }), NONE);
});

test('a grant without its branch or classroom, and an unknown role, reach nothing', () => {
  assert.deepEqual(reach({ role: 'BRANCH_MANAGER' }), NONE);
  assert.deepEqual(reach({ role: 'TEACHER', branchId: 'b1' }), NONE);
  assert.deepEqual(reach({ role: 'NOBODY' }), NONE);
  assert.deepEqual(reach(), NONE);
});

test('one admin role is enough for the 12-hour cap, and losing it does not lift the cap', () => {
  const now = new Date('2026-12-28T10:00:00Z');
  const at = (roles, absoluteExpiresAt) =>
    sessionWindow({ roles, startedAt: now, now, absoluteExpiresAt });
  const cap = new Date('2026-12-28T22:00:00Z');
  assert.deepEqual(at(['TEACHER', 'BRANCH_MANAGER']), { expiresAt: cap, absoluteExpiresAt: cap });
  assert.deepEqual(at(['TEACHER'], cap), { expiresAt: cap, absoluteExpiresAt: cap });
  assert.equal(at(['PARENT']).absoluteExpiresAt, null);
});
