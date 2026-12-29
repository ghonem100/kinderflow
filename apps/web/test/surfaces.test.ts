import { expect, test } from 'vitest';
import {
  ROLES,
  ROLE_ACCESS,
  accessFor,
  canOpen,
  rolesOn,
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
    ['RECEPTIONIST', '/console/audit'],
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

test('a record has a page only in a section that has records', () => {
  const id = '0198f2c4-7d1e-7abc-8def-0000000000aa';
  for (const [role, path, open] of [
    ['OWNER', `/console/children/${id}`, true],
    // The list is the receptionist's console home, and a child still has the same address.
    ['RECEPTIONIST', `/console/children/${id}`, true],
    ['TEACHER', `/teacher/children/${id}`, true],
    ['OWNER', '/console/children/new', false],
    ['OWNER', `/console/children/${id}/extra`, false],
    ['OWNER', `/console/staff/${id}`, true],
    ['BRANCH_MANAGER', `/console/staff/${id}`, true],
    ['OWNER', `/console/branches/${id}`, true],
    ['BRANCH_MANAGER', `/console/branches/${id}`, false],
    ['OWNER', `/console/classrooms/${id}`, true],
    ['BRANCH_MANAGER', `/console/classrooms/${id}`, true],
    ['ACCOUNTANT', `/console/classrooms/${id}`, false],
    ['ACCOUNTANT', `/console/children/${id}`, false],
    ['PARENT', `/console/children/${id}`, false],
    ['PARENT', `/parent/children/${id}`, true],
    ['PARENT', '/parent/children', true],
    ['ACCOUNTANT', `/console/invoices/${id}`, true],
    ['ACCOUNTANT', '/console/cycle', true],
    ['ACCOUNTANT', '/console/attendance', false],
    ['OWNER', '/console/cycle', false],
    ['OWNER', '/console/record-payment', false],
    ['RECEPTIONIST', '/console/record-payment', true],
    ['RECEPTIONIST', `/console/payments/${id}`, true],
    ['PARENT', `/parent/invoices/${id}`, true],
    ['TEACHER', `/teacher/invoices/${id}`, false],
  ] as const) {
    expect(canOpen([role], path), `${role} ${path}`).toBe(open);
  }
});

test('whoever may admit a child can open the form, in the navigation or not', () => {
  for (const role of ROLES) {
    const may = ['OWNER', 'BRANCH_MANAGER', 'RECEPTIONIST'].includes(role);
    expect(canOpen([role], '/console/admissions'), role).toBe(may);
  }
  expect(accessFor(['OWNER'], 'console')?.actions).toContain('admissions');
  // A receptionist who is also the manager sees it once, in the navigation.
  expect(accessFor(['BRANCH_MANAGER', 'RECEPTIONIST'], 'console')?.actions).not.toContain(
    'admissions',
  );
});

test('a manager who is also a parent is one or the other, by surface', () => {
  const roles = ['BRANCH_MANAGER', 'PARENT'] as const;
  expect(rolesOn(roles, 'parent')).toEqual(['PARENT']);
  expect(rolesOn(roles, 'console')).toEqual(['BRANCH_MANAGER']);
});

test('everyone who gets notifications can open them, and the platform has none', () => {
  for (const role of ROLES) {
    const open = surfacesOf([role]).some((surface) => canOpen([role], `/${surface}/inbox`));
    expect(open, role).toBe(role !== 'SUPER_ADMIN');
  }
});
