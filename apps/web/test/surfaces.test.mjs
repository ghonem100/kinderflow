import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ROLES, ROLE_ACCESS, canOpen, homeFor, hrefFor } from '../lib/surfaces.ts';

test('every role can open its home and every link it is shown', () => {
  for (const role of ROLES) {
    assert.equal(canOpen(role, homeFor(role)), true, role);
    for (const entry of ROLE_ACCESS[role]) {
      for (const section of [...entry.primary, ...entry.secondary]) {
        assert.equal(canOpen(role, hrefFor(entry, section)), true, `${role} ${section}`);
      }
    }
  }
});

test('nobody signed out can open any surface', () => {
  for (const surface of ['console', 'teacher', 'parent', 'gate', 'platform']) {
    assert.equal(canOpen(null, `/${surface}`), false);
  }
});

test('a role cannot open a surface or a section outside Design §06', () => {
  for (const [role, path] of [
    ['PARENT', '/console'],
    ['PARENT', '/teacher'],
    ['TEACHER', '/console/billing'],
    ['OWNER', '/platform'],
    ['SUPER_ADMIN', '/console'],
    ['BRANCH_MANAGER', '/console/billing'],
    ['BRANCH_MANAGER', '/console/settings'],
    ['ACCOUNTANT', '/console/staff'],
    ['RECEPTIONIST', '/console/invoices'],
    ['OWNER', '/console/nope'],
    ['OWNER', '/console/staff/extra'],
    ['TEACHER', '/teacher/today'],
  ]) {
    assert.equal(canOpen(role, path), false, `${role} ${path}`);
  }
});

test('paths outside the surfaces are not judged', () => {
  assert.equal(canOpen(null, '/'), null);
  assert.equal(canOpen('OWNER', '/icons/a.png'), null);
});
