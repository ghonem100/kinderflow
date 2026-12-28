/** KF-S1-IAM-003 — what a set of scopes reaches. */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { Access } from '../dist/shared-kernel/auth/access.js';
import { scopesOf, sessionWindow } from '../dist/modules/iam/domain/session-policy.js';

const reach = (...grants) => {
  const access = new Access(
    grants.flatMap((g) =>
      scopesOf([{ branchId: null, classroomId: null, ...g }]).map((s) => ({ ...s, role: g.role })),
    ),
    'user',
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

test('a parent reaches no branch and no classroom', () => {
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

test('the roles at a place are those whose scope covers it', () => {
  const access = new Access(
    [
      { level: 'branch', id: 'b1', role: 'BRANCH_MANAGER' },
      { level: 'classroom', id: 'c9', role: 'TEACHER' },
      { level: 'own-children', role: 'PARENT' },
    ],
    'user',
  );
  assert.deepEqual([...access.rolesAt({ branchId: 'b1', classroomId: 'c1' })], ['BRANCH_MANAGER']);
  assert.deepEqual([...access.rolesAt({ branchId: 'b9', classroomId: 'c9' })], ['TEACHER']);
  assert.deepEqual([...access.rolesAt({ branchId: 'b9', classroomId: null })], []);
  assert.equal(access.parentUserId, 'user');
});
