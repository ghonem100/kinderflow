/**
 * How long a session lives, and what a role grant covers (RBAC §1.1, §2.3).
 */
import type { ScopeBinding, ScopeLevel } from '../../../shared-kernel/auth/scope.ts';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export const ACCESS_TOKEN_SECONDS = 15 * 60;
/** A second refresh this soon after a rotation is a race, not a theft. */
export const ROTATION_GRACE_MS = 10_000;

const ADMIN_SESSION_MS = 12 * HOUR;
const EVERYDAY_SESSION_MS = 30 * DAY;

export const ROLE_SCOPE: Readonly<Record<string, ScopeLevel>> = Object.freeze({
  OWNER: 'tenant',
  ACCOUNTANT: 'tenant',
  BRANCH_MANAGER: 'branch',
  RECEPTIONIST: 'branch',
  TEACHER: 'classroom',
  PARENT: 'own-children',
  SUPER_ADMIN: 'platform',
  SYSTEM: 'platform',
});

/** Teachers and parents keep the app open for weeks. Every other role is an admin role. */
const EVERYDAY_ROLES = new Set(['TEACHER', 'PARENT']);

/**
 * Platform staff reach every nursery, and an owner everything in theirs (RBAC §1.1). Another
 * role that is added here is asked for it at the next sign-in.
 */
const SECOND_FACTOR_ROLES = new Set(['SUPER_ADMIN', 'OWNER']);
export const needsSecondFactor = (grants: readonly RoleGrant[]): boolean =>
  grants.some(({ role }) => SECOND_FACTOR_ROLES.has(role));

export interface RoleGrant {
  readonly role: string;
  readonly branchId: string | null;
  readonly classroomId: string | null;
}

/**
 * The `scp` claim. A branch or classroom role granted without its branch or
 * classroom binds to nothing, so it reaches nothing.
 */
export function scopesOf(grants: readonly RoleGrant[]): ScopeBinding[] {
  const scopes = new Map<string, ScopeBinding>();
  for (const { role, branchId, classroomId } of grants) {
    const level = ROLE_SCOPE[role];
    if (!level) continue;
    if (level !== 'branch' && level !== 'classroom') {
      scopes.set(level, { level });
      continue;
    }
    const id = level === 'branch' ? branchId : classroomId;
    if (id) scopes.set(`${level}:${id}`, { level, id });
  }
  return [...scopes.values()];
}

export interface SessionWindow {
  readonly expiresAt: Date;
  /** Null for a session that slides for as long as it is used. */
  readonly absoluteExpiresAt: Date | null;
}

/**
 * Recomputed at every rotation. `absoluteExpiresAt` is the cap already stored: a
 * user who loses the admin role keeps it, and one who gains the role gets it,
 * counted from the sign-in.
 */
export function sessionWindow(input: {
  readonly roles: readonly string[];
  readonly startedAt: Date;
  readonly now: Date;
  readonly absoluteExpiresAt?: Date | null;
}): SessionWindow {
  const everyday = input.roles.every((role) => EVERYDAY_ROLES.has(role));
  const absoluteExpiresAt =
    input.absoluteExpiresAt ??
    (everyday ? null : new Date(input.startedAt.getTime() + ADMIN_SESSION_MS));
  return {
    expiresAt: absoluteExpiresAt ?? new Date(input.now.getTime() + EVERYDAY_SESSION_MS),
    absoluteExpiresAt,
  };
}

/**
 * Signing in stops with a suspension; it does not stop for a nursery that is behind on
 * payment, nor for a new one, whose owner has to sign in to add its first branch.
 */
const OPEN_TENANT = new Set(['PROVISIONING', 'ACTIVE', 'PAST_DUE']);
export const tenantIsOpen = (status: string): boolean => OPEN_TENANT.has(status);

export type Entry = 'open' | 'read_only' | 'closed';

/**
 * How somebody comes in now (KF-S7-PLAT-001). A suspension can leave guardians some time to
 * read; an account that is also staff has none of it.
 */
export function entryOf(
  account: {
    readonly tenant: { readonly status: string; readonly parentsReadUntil: Date | null } | null;
    readonly grants: readonly RoleGrant[];
  },
  now: Date,
): Entry {
  const { tenant, grants } = account;
  if (tenant === null || tenantIsOpen(tenant.status)) return 'open';
  const onlyParent = grants.length > 0 && grants.every(({ role }) => role === 'PARENT');
  const inTime = tenant.parentsReadUntil !== null && tenant.parentsReadUntil > now;
  return tenant.status === 'SUSPENDED' && onlyParent && inTime ? 'read_only' : 'closed';
}
