/**
 * Who may manage whom (RBAC §2.1, §3 "staff below self"), and which place a role
 * needs (RBAC §2.3).
 */
import type { StaffRole } from '@kf/contracts';

import { ROLE_SCOPE } from './session-policy.ts';

/** What a branch manager may give and manage. An owner may do so with every staff role. */
const BELOW_BRANCH_MANAGER: ReadonlySet<string> = new Set(['RECEPTIONIST', 'TEACHER']);

/** `wholeTenant`: the caller manages through the OWNER role. */
export const mayAssign = (wholeTenant: boolean, role: string): boolean =>
  wholeTenant || BELOW_BRANCH_MANAGER.has(role);

export interface PlacedGrant {
  readonly role: string;
  /** The branch it is in: its own, or its classroom's. Null for the whole nursery. */
  readonly branchId: string | null;
}

export interface Reach {
  readonly tenant: boolean;
  readonly branchIds: readonly string[];
}

/** A branch manager sees everyone who works in one of their branches. */
export const reaches = (reach: Reach, grants: readonly PlacedGrant[]): boolean =>
  reach.tenant ||
  grants.some(({ branchId }) => branchId !== null && reach.branchIds.includes(branchId));

/** And manages those of them who have no role above receptionist or teacher. */
export const manages = (reach: Reach, grants: readonly PlacedGrant[]): boolean =>
  reaches(reach, grants) && grants.every(({ role }) => mayAssign(reach.tenant, role));

export interface PlaceProblem {
  readonly pointer: string;
  readonly code: string;
  readonly message: string;
}

/** A teacher has a classroom, a manager a branch, an owner neither. */
export function checkPlace(
  role: StaffRole,
  place: { readonly branch_id?: string | undefined; readonly classroom_id?: string | undefined },
): PlaceProblem[] {
  const level = ROLE_SCOPE[role];
  const needs = { branch_id: level === 'branch', classroom_id: level === 'classroom' };
  return (['branch_id', 'classroom_id'] as const).flatMap((field) => {
    if (needs[field] === (place[field] !== undefined)) return [];
    return [
      {
        pointer: `/${field}`,
        code: 'roleScope',
        message: `${role} ${needs[field] ? 'needs' : 'does not take'} a ${field}`,
      },
    ];
  });
}
