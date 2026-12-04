/**
 * The guard pipeline (KF-S0-API-001 requirement 8; RBAC §2.2; Blueprint §3;
 * `KF-S1-IAM-002` "auth → tenant context → permission → scope").
 *
 * ORDER IS THE POINT OF THIS FILE. Each guard assumes the ones before it ran:
 * tenant context needs a principal, permission needs both, scope needs a
 * permitted principal. `GUARD_PIPELINE` is the single ordered list the app
 * registers from, and the guard-order test proves the order by behaviour
 * (which error wins when several would fire), not by reading this array.
 *
 * DEVIATION FROM BLUEPRINT §3 NAMING, recorded rather than silently made:
 * the Blueprint names the second step `TenantContextInterceptor`. In NestJS
 * every guard runs before any interceptor, so an interceptor cannot sit between
 * two guards. The step is therefore `TenantContextGuard`, which keeps the
 * documented ORDER; an interceptor can still open the ADR-010 unit of work
 * later, after the whole pipeline has passed.
 *
 * Sprint 0 behaviour: the default `NoPrincipalResolver` authenticates nobody,
 * so every non-public route is 401. Real auth is `KF-S1-IAM-001/002`.
 */
import { Injectable, type CanActivate, type ExecutionContext, type Type } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { PinoLogger } from 'nestjs-pino';

import { AppError } from '../errors/app-error.ts';
import { API_CONTRACT_METADATA, type ApiContractSpec } from './api-contract.decorator.ts';
import { kfContext, PrincipalResolver, ScopeResolver } from './principal.ts';

function contractOf(reflector: Reflector, ctx: ExecutionContext): ApiContractSpec | undefined {
  return reflector.get<ApiContractSpec | undefined>(API_CONTRACT_METADATA, ctx.getHandler());
}

const isPublic = (spec: ApiContractSpec | undefined): boolean => spec?.permission === 'public';

/** 1 — who is calling? Placeholder until KF-S1-IAM-001 (JWT + jti check). */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly resolver: PrincipalResolver,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    if (isPublic(contractOf(this.reflector, ctx))) return true;
    const req = ctx.switchToHttp().getRequest<Request>();
    const principal = await this.resolver.resolve(req);
    if (!principal) throw new AppError('AUTH_REQUIRED');
    kfContext(req).principal = principal;
    return true;
  }
}

/**
 * 2 — which tenant? From the principal's `tid` claim ONLY — never from a
 * header, path or body (ADR-010: context is derived from server-side session
 * data). Binds `tenant_id` onto the request logger.
 */
@Injectable()
export class TenantContextGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly logger: PinoLogger,
  ) {}

  canActivate(ctx: ExecutionContext): boolean {
    if (isPublic(contractOf(this.reflector, ctx))) return true;
    const req = ctx.switchToHttp().getRequest<Request>();
    const context = kfContext(req);
    const tenantId = context.principal?.tenantId;
    // Sprint 0 has no platform-plane routes, so every authenticated route is a
    // tenant route and a principal without `tid` is a malformed session.
    // KF-S1-IAM-002 adds the platform-plane exemption with the first such route.
    if (!tenantId) throw new AppError('AUTH_TOKEN_INVALID');
    context.tenantId = tenantId;
    this.logger.assign({ tenant_id: tenantId });
    return true;
  }
}

/** 3 — may they do this? Exactly one code per route, from the contract. */
@Injectable()
export class PermissionGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(ctx: ExecutionContext): boolean {
    const spec = contractOf(this.reflector, ctx);
    // No declaration → deny. Boot already refuses such a route; this is the
    // second lock on the same door.
    if (!spec) throw new AppError('PERMISSION_DENIED');
    if (spec.permission === 'public' || spec.permission === 'authenticated') return true;
    const principal = kfContext(ctx.switchToHttp().getRequest<Request>()).principal;
    if (!principal?.permissions.has(spec.permission)) throw new AppError('PERMISSION_DENIED');
    return true;
  }
}

/** 4 — on THIS branch / classroom / child? Placeholder until KF-S1-IAM-002. */
@Injectable()
export class ScopeGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly scopes: ScopeResolver,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    if (isPublic(contractOf(this.reflector, ctx))) return true;
    const req = ctx.switchToHttp().getRequest<Request>();
    const principal = kfContext(req).principal;
    if (!principal || !(await this.scopes.allows(principal, req)))
      throw new AppError('SCOPE_DENIED');
    return true;
  }
}

/** Registration order = execution order. Do not reorder without RBAC §2.2. */
export const GUARD_PIPELINE: readonly Type<CanActivate>[] = [
  JwtAuthGuard,
  TenantContextGuard,
  PermissionGuard,
  ScopeGuard,
];
