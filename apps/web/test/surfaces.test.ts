import { expect, test } from 'vitest';
import {
  ROLES,
  ROLE_ACCESS,
  accessFor,
  canOpen,
  homeFor,
  hrefFor,
  surfacesOf,
} from '@/lib/surfaces';

test('every role can open its home and every link it is shown', () => {
  for (const role of ROLES) {
    expect(canOpen([role], homeFor([role])), role).toBe(true);
    for (const entry of ROLE_ACCESS[role]) {
      for (const section of [...entry.primary, ...entry.secondary]) {
        expect(canOpen([role], hrefFor(entry, section)), `${role} ${section}`).toBe(true);
      }
    }
  }
});

test('nobody signed out can open any surface', () => {
  for (const surface of ['console', 'teacher', 'parent', 'gate', 'platform']) {
    expect(canOpen([], `/${surface}`)).toBe(false);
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
  ] as const) {
    expect(canOpen([role], path), `${role} ${path}`).toBe(false);
  }
});

test('paths outside the surfaces are not judged', () => {
  expect(canOpen([], '/')).toBe(null);
  expect(canOpen(['OWNER'], '/icons/a.png')).toBe(null);
});

test('two roles open the pages of both, and land on the wider one', () => {
  const roles = ['TEACHER', 'ACCOUNTANT', 'BRANCH_MANAGER'] as const;
  expect(surfacesOf(roles)).toEqual(['console', 'teacher']);
  expect(homeFor(roles)).toBe('/console');
  for (const path of ['/console/approvals', '/console/billing', '/teacher/log']) {
    expect(canOpen(roles, path), path).toBe(true);
  }
  expect(canOpen(roles, '/console/settings')).toBe(false);
  const { primary, secondary } = accessFor(roles, 'console')!;
  expect(new Set([...primary, ...secondary]).size).toBe(primary.length + secondary.length);
});
