/**
 * What each role may do with a child's record (RBAC §3), so that a screen shows
 * only the tabs and buttons that will work. Like `surfaces.ts` it is a
 * rendering rule: the API checks every call on its own. A test compares it with
 * the table that the API seeds.
 */
import type { PermissionCode } from '@kf/contracts';
import type { Role } from './surfaces';

/** The resources this table covers. */
export const COVERED = [
  'branch',
  'child',
  'guardian',
  'pickup',
  'medical',
  'consent',
  'document',
] as const;
type Covered = Extract<PermissionCode, `${(typeof COVERED)[number]}:${string}`>;

const GRANTS: Readonly<Record<Role, readonly Covered[]>> = {
  OWNER: [
    'branch:create',
    'branch:read',
    'branch:update',
    'branch:archive',
    'child:create',
    'child:read',
    'child:update',
    'child:archive',
    'guardian:create',
    'guardian:read',
    'guardian:update',
    'pickup:read',
    'pickup:approve',
    'medical:read',
    'consent:read',
    'document:create',
    'document:read',
    'document:update',
    'document:delete',
    'document:export',
  ],
  BRANCH_MANAGER: [
    'branch:read',
    'branch:update',
    'child:create',
    'child:read',
    'child:update',
    'guardian:create',
    'guardian:read',
    'guardian:update',
    'pickup:create',
    'pickup:read',
    'pickup:update',
    'pickup:delete',
    'pickup:approve',
    'medical:create',
    'medical:read',
    'medical:update',
    'consent:read',
    'consent:update',
    'document:create',
    'document:read',
    'document:update',
    'document:delete',
  ],
  RECEPTIONIST: [
    'branch:read',
    'child:create',
    'child:read',
    'child:update',
    'guardian:create',
    'guardian:read',
    'guardian:update',
    'pickup:read',
    'medical:read',
    'consent:read',
    'consent:update',
    'document:create',
    'document:read',
    'document:update',
  ],
  TEACHER: ['child:read', 'guardian:read', 'pickup:read', 'medical:read', 'consent:read'],
  ACCOUNTANT: ['branch:read', 'child:read', 'guardian:read'],
  PARENT: [
    'child:read',
    'guardian:read',
    'guardian:update',
    'pickup:create',
    'pickup:read',
    'pickup:update',
    'pickup:delete',
    'medical:create',
    'medical:read',
    'medical:update',
    'consent:read',
    'consent:update',
    'document:create',
    'document:read',
  ],
  SUPER_ADMIN: [],
};

export const may = (roles: readonly Role[], code: Covered): boolean =>
  roles.some((role) => GRANTS[role].includes(code));
