/**
 * What part of the tenant a caller may reach with ONE permission (RBAC §2.3).
 *
 * Built from the role grants that hold the permission, not from all of the user's
 * roles: a branch manager who also teaches a class at another branch may not manage
 * that other branch.
 *
 * Use cases filter lists with it and check single records against it. A record
 * outside it is answered like one that does not exist.
 */
import { AppError } from '../errors/app-error.ts';
import type { RoleScope, ScopeBinding } from './scope.ts';

/** Where a record is. */
export interface Location {
  readonly branchId: string;
  readonly classroomId?: string | null;
}

export class Access {
  /** The whole tenant. */
  readonly tenant: boolean;
  readonly branchIds: readonly string[];
  readonly classroomIds: readonly string[];
  /**
   * A parent: the account whose own children the permission covers. Null for everyone
   * else. Only routes declared `child` or `self` let a caller in who has just this.
   */
  readonly parentUserId: string | null;
  readonly platform: boolean;

  constructor(
    private readonly scopes: readonly RoleScope[],
    readonly userId: string,
  ) {
    const ids = (level: ScopeBinding['level']): string[] =>
      scopes.flatMap((scope) => (scope.level === level && scope.id ? [scope.id] : []));
    const has = (level: ScopeBinding['level']): boolean =>
      scopes.some((scope) => scope.level === level);
    this.tenant = has('tenant');
    this.branchIds = ids('branch');
    this.classroomIds = ids('classroom');
    this.parentUserId = has('own-children') ? userId : null;
    this.platform = has('platform');
  }

  coversBranch(branchId: string): boolean {
    return this.tenant || this.branchIds.includes(branchId);
  }

  coversClassroom(classroom: { readonly id: string; readonly branchId: string }): boolean {
    return this.coversBranch(classroom.branchId) || this.classroomIds.includes(classroom.id);
  }

  /** The staff roles that reach this place, for answers that differ by role. */
  rolesAt({ branchId, classroomId }: Location): ReadonlySet<string> {
    const reaches = ({ level, id }: ScopeBinding): boolean =>
      level === 'tenant' ||
      (level === 'branch' && id === branchId) ||
      (level === 'classroom' && id === classroomId);
    return new Set(this.scopes.filter(reaches).map(({ role }) => role));
  }

  /**
   * For a branch named in a request BODY, where there is no record to hide. A branch
   * of another tenant is refused the same way.
   */
  requireBranch(branchId: string): void {
    if (!this.coversBranch(branchId)) throw new AppError('SCOPE_DENIED');
  }

  requireTenant(): void {
    if (!this.tenant) throw new AppError('SCOPE_DENIED');
  }
}

/**
 * What a route promises about scope. Every route with a permission code declares one
 * (`fromContract(..., { scope })`) or the app does not start, so that "I forgot to
 * filter by branch" cannot pass unnoticed.
 *
 *   tenant     one record or a list that everyone holding the permission sees whole
 *   branch     the use case filters by `Access` at branch level
 *   classroom  the use case filters by `Access` at classroom level
 *   child      staff at classroom level, and parents: the use case filters with
 *              `ChildAccess`, which also knows the caller's own children
 *   self       the use case decides from who is asking (own account, own sessions)
 *   platform   the platform plane
 */
export type RouteScope = 'tenant' | 'branch' | 'classroom' | 'child' | 'self' | 'platform';
