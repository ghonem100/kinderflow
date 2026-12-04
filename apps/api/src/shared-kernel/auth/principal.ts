/**
 * The authenticated caller, as the guard pipeline sees it.
 *
 * Sprint 0 ships the SHAPE and the pipeline, not authentication: the only
 * resolver registered by default resolves nobody, so every non-public route
 * answers 401 until `KF-S1-IAM-001` provides the JWT resolver (jti Redis check,
 * `ver` claim — Blueprint §3). Tests register a fake resolver to prove the
 * order of the guards with a principal in hand (Sprint 0 Guide §4).
 */
import type { PermissionCode } from '@kf/contracts';
import type { Request } from 'express';

export interface Principal {
  readonly userId: string;
  /** The `tid` claim. Absent only for platform-plane users. */
  readonly tenantId?: string;
  /** Effective permission codes for this session. Typed against the contract map. */
  readonly permissions: ReadonlySet<PermissionCode>;
}

/**
 * Port: request → principal, or null when the request carries no valid
 * credentials. An abstract class rather than an interface so it can be a DI
 * token without a separate symbol.
 */
export abstract class PrincipalResolver {
  abstract resolve(req: Request): Promise<Principal | null> | Principal | null;
}

/** The Sprint 0 default: nobody is authenticated. Fails closed. */
export class NoPrincipalResolver extends PrincipalResolver {
  resolve(): null {
    return null;
  }
}

/**
 * Port: may this principal touch the resource the route addresses (branch,
 * classroom, own-children — RBAC §2.2)? Real resolvers are `KF-S1-IAM-002`.
 */
export abstract class ScopeResolver {
  abstract allows(principal: Principal, req: Request): Promise<boolean> | boolean;
}

/**
 * The Sprint 0 default allows. That is safe ONLY because no tenant data is
 * reachable yet: auth fails closed before scope is ever consulted. It must be
 * replaced before the first tenant endpoint ships (`KF-S1-IAM-002`).
 */
export class AllowAllScopeResolver extends ScopeResolver {
  allows(): boolean {
    return true;
  }
}

/** What the pipeline attaches to the request as it goes. */
export interface KfRequestContext {
  principal?: Principal;
  tenantId?: string;
}

export function kfContext(req: Request): KfRequestContext {
  const holder = req as Request & { kf?: KfRequestContext };
  holder.kf ??= {};
  return holder.kf;
}
