/**
 * The authenticated caller, as the guard pipeline sees it.
 *
 * The kernel owns the shape and the ports; `modules/iam` provides the resolver
 * that reads the access token. The default resolver authenticates nobody, so an
 * app wired without IAM answers 401 everywhere.
 */
import type { PermissionCode } from '@kf/contracts';
import type { Request } from 'express';

import type { Access } from './access.ts';
import type { RoleScope, ScopeBinding } from './scope.ts';

export interface Principal {
  readonly userId: string;
  /** The `tid` claim. Absent only for platform-plane users. */
  readonly tenantId?: string;
  /** The `jti` claim: this session, and its refresh-token family. */
  readonly sessionId: string;
  /** The `ver` claim, checked against the user's row. */
  readonly permissionsVersion: number;
  readonly roles: readonly string[];
  readonly scopes: readonly ScopeBinding[];
  /** Effective permission codes for this session. Typed against the contract map. */
  readonly permissions: ReadonlySet<PermissionCode>;
  /** The nursery is suspended and lets its guardians read for a while. */
  readonly readOnly?: boolean;
  /** Platform staff inside a nursery, under this grant (`break-glass.ts`). */
  readonly breakGlassId?: string;
}

/**
 * Port: request → principal, or null when the request carries no valid
 * credentials. Credentials that are present and bad throw the matching `AppError`.
 * An abstract class rather than an interface so it can be a DI
 * token without a separate symbol.
 */
export abstract class PrincipalResolver {
  abstract resolve(req: Request): Promise<Principal | null> | Principal | null;
}

/** Nobody is authenticated. Fails closed. */
export class NoPrincipalResolver extends PrincipalResolver {
  resolve(): null {
    return null;
  }
}

/**
 * Port: which scopes does this principal hold THROUGH THE ROLES THAT GRANT this
 * permission (RBAC §2.3)? Read from `user_roles`, not from the token.
 */
export abstract class ScopeResolver {
  abstract scopes(
    principal: Principal,
    permission: PermissionCode,
  ): Promise<readonly RoleScope[]> | readonly RoleScope[];
}

/** Nobody holds any scope. Fails closed. */
export class NoScopeResolver extends ScopeResolver {
  scopes(): readonly RoleScope[] {
    return [];
  }
}

/** What the pipeline attaches to the request as it goes. */
export interface KfRequestContext {
  principal?: Principal;
  tenantId?: string;
  /** What the caller may reach with this route's permission. Set by `ScopeGuard`. */
  access?: Access;
}

export function kfContext(req: Request): KfRequestContext {
  const holder = req as Request & { kf?: KfRequestContext };
  holder.kf ??= {};
  return holder.kf;
}

/** After the pipeline, on any route that is not public. */
export function principalOf(req: Request): Principal {
  const { principal } = kfContext(req);
  if (!principal) throw new Error('principalOf() on a public route');
  return principal;
}

/** After the pipeline, on any route that declares a permission code. */
export function accessOf(req: Request): Access {
  const { access } = kfContext(req);
  if (!access) throw new Error('accessOf() on a route without a permission code');
  return access;
}

/** After the pipeline, on any route of the tenant plane. */
export function tenantOf(req: Request): string {
  const { tenantId } = kfContext(req);
  if (!tenantId) throw new Error('tenantOf() on a route without a tenant');
  return tenantId;
}
