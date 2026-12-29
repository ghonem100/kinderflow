/**
 * Which form of a record a role gets (RBAC §4). Someone with several roles at the
 * child's place gets the fullest.
 */
type Roles = ReadonlySet<string>;

const anyOf =
  (...codes: string[]) =>
  (roles: Roles): boolean =>
    codes.some((code) => roles.has(code));

/** Platform staff get here only under a break-glass grant (KF-S7-PLAT-002). */
const PLATFORM = 'SUPER_ADMIN';

const office = anyOf('OWNER', 'BRANCH_MANAGER', 'RECEPTIONIST', PLATFORM);
const manager = anyOf('OWNER', 'BRANCH_MANAGER');

export type ChildView = 'full' | 'family' | 'classroom' | 'billing';

/** `own`: the caller is a guardian of this child. */
export function childViewFor(roles: Roles, own: boolean): ChildView {
  if (office(roles)) return 'full';
  if (own) return 'family';
  return roles.has('TEACHER') ? 'classroom' : 'billing';
}

/** Teachers and accountants get the contact details only (RBAC §3). */
export const guardianViewFor = (roles: Roles, self: boolean): 'full' | 'contact' =>
  self || office(roles) ? 'full' : 'contact';

/** FL-05: the notes are for the owner, the branch manager and the family. */
export const medicalViewFor = (roles: Roles, own: boolean): 'full' | 'alert' =>
  own || manager(roles) || roles.has(PLATFORM) ? 'full' : 'alert';

/** FL-06: who may read a national id in full, to check a person's papers. */
export const mayReadNationalId = manager;

/** BR-01: an entry from anyone else waits for the branch manager. */
export const mayApprovePickup = manager;
