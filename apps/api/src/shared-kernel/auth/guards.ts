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
 * `RateLimitGuard` is not one of RBAC §2.2's steps. It sits after authentication
 * because most tiers count per user, and before anything that costs a query.
 */
import { Injectable, type CanActivate, type ExecutionContext, type Type } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request, Response } from 'express';
import { PinoLogger } from 'nestjs-pino';

import { auditContextOf } from '../audit/audit-context.interceptor.ts';
import { runWithAuditContext } from '../audit/audit-context.ts';
import { AuditWriter } from '../audit/audit-writer.ts';
import { PrismaService } from '../database/prisma.service.ts';
import { AppError } from '../errors/app-error.ts';
import { RATE_LIMIT_TIERS, RateLimiter, type RateLimitTier } from '../http/rate-limiter.ts';
import { TenantTraffic } from '../http/tenant-traffic.ts';
import { API_CONTRACT_METADATA, type ApiContractSpec } from './api-contract.decorator.ts';
import { Access, type RouteScope } from './access.ts';
import { BreakGlass } from './break-glass.ts';
import { kfContext, PrincipalResolver, ScopeResolver } from './principal.ts';

function contractOf(reflector: Reflector, ctx: ExecutionContext): ApiContractSpec | undefined {
  return reflector.get<ApiContractSpec | undefined>(API_CONTRACT_METADATA, ctx.getHandler());
}

const isPlatformPermission = (permission: string | undefined): boolean =>
  permission !== undefined && /^(platform|breakglass):/.test(permission);

const isRead = ({ method }: Request): boolean => method === 'GET' || method === 'HEAD';

const canRead = (req: Request, spec: ApiContractSpec | undefined): boolean =>
  isRead(req) || spec?.operationId === 'authLogout';

const isPublic = (spec: ApiContractSpec | undefined): boolean => spec?.permission === 'public';

/** 1 — who is calling? Signature, session and permissions version (RBAC §2.2). */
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

/** Sliding-window limits by tier (API Contract §1). */
@Injectable()
export class RateLimitGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly limiter: RateLimiter,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const spec = contractOf(this.reflector, ctx);
    const tier = spec && RATE_LIMIT_TIERS[spec.rateLimitTier];
    if (!tier) return true;

    const http = ctx.switchToHttp();
    const req = http.getRequest<Request>();
    const res = http.getResponse<Response>();
    const principal = kfContext(req).principal;
    // An auth endpoint counts by address, and on its own: a nursery is one address,
    // so its staff refreshing sessions must not use up its sign-in attempts.
    const subject =
      tier.per === 'user' && principal
        ? [spec.rateLimitTier, principal.userId]
        : [spec.rateLimitTier, spec.operationId, (req.ip ?? 'unknown').replaceAll(':', '_')];
    await this.count(res, subject, tier);
    // After the person's own limit, so that one who is over it does not use up the others'.
    // The headers stay those of the person until the nursery as a whole is over.
    const total = RATE_LIMIT_TIERS['RL-T']!;
    if (principal?.tenantId) await this.count(res, ['RL-T', principal.tenantId], total, false);
    return true;
  }

  private async count(
    res: Response,
    subject: readonly string[],
    tier: RateLimitTier,
    announce = true,
  ): Promise<void> {
    const result = await this.limiter.hit(subject, tier);
    if (!result || (result.allowed && !announce)) return;
    res.setHeader('RateLimit-Limit', tier.limit);
    res.setHeader('RateLimit-Remaining', result.remaining);
    res.setHeader('RateLimit-Reset', result.resetSeconds);
    if (result.allowed) return;
    res.setHeader('Retry-After', result.resetSeconds);
    throw new AppError('RATE_LIMITED');
  }
}

/** Records a refusal (RBAC §7 SEC-PERM-002). The guards run before the interceptor that opens the audit context. */
@Injectable()
export class DenialRecorder {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditWriter,
    private readonly logger: PinoLogger,
  ) {}

  async denied(
    req: Request,
    spec: Pick<ApiContractSpec, 'operationId'> | undefined,
    code: 'PERMISSION_DENIED' | 'SCOPE_DENIED',
  ): Promise<AppError> {
    await runWithAuditContext(auditContextOf(req), () =>
      this.prisma.unitOfWork(kfContext(req).tenantId ?? null, () =>
        this.audit.write({
          action: 'SEC-PERM-002',
          after: { operation: spec?.operationId ?? null, reason: code },
          recordValues: ['operation', 'reason'],
        }),
      ),
    ).catch((err: unknown) =>
      // The caller is refused either way; a failing log must not turn that into a 500.
      this.logger.error({ err, code }, 'could not record a refusal'),
    );
    return new AppError(code);
  }
}

/**
 * 2 — which tenant? From the principal's `tid` claim ONLY — never from a
 * header, path or body (ADR-010: context is derived from server-side session
 * data). Binds `tenant_id` onto the request logger.
 *
 * Platform staff have no tenant. They reach one with an open grant of their own, whose row
 * names the tenant; the header only says which grant. Without one the answer is that of a
 * record that does not exist (KF-S7-PLAT-002 AC1).
 */
@Injectable()
export class TenantContextGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly traffic: TenantTraffic,
    private readonly breakGlass: BreakGlass,
    private readonly denials: DenialRecorder,
    private readonly logger: PinoLogger,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const spec = contractOf(this.reflector, ctx);
    if (isPublic(spec)) return true;
    const req = ctx.switchToHttp().getRequest<Request>();
    const context = kfContext(req);
    if (!context.principal) throw new AppError('AUTH_REQUIRED');
    let { tenantId } = context.principal;
    if (!tenantId) {
      // They may use the platform plane, and the routes that act on the caller alone.
      if (spec?.permission === 'authenticated' || isPlatformPermission(spec?.permission))
        return true;
      const reader = await this.breakGlass.open(req, context.principal);
      if (!reader) throw new AppError('RESOURCE_NOT_FOUND');
      context.principal = reader;
      context.tenantId = tenantId = reader.tenantId;
      if (!isRead(req)) throw await this.denials.denied(req, spec, 'PERMISSION_DENIED');
      this.logger.assign({ break_glass_id: reader.breakGlassId });
    }
    if (context.principal.readOnly && !canRead(req, spec)) throw new AppError('TENANT_SUSPENDED');
    context.tenantId = tenantId;
    this.traffic.watch(tenantId, ctx.switchToHttp().getResponse<Response>());
    this.logger.assign({ tenant_id: tenantId });
    return true;
  }
}

/** 3 — may they do this? Exactly one code per route, from the contract. */
@Injectable()
export class PermissionGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly denials: DenialRecorder,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const spec = contractOf(this.reflector, ctx);
    if (spec?.permission === 'public' || spec?.permission === 'authenticated') return true;
    const req = ctx.switchToHttp().getRequest<Request>();
    // No declaration → deny. Boot already refuses such a route; this is the
    // second lock on the same door.
    if (!spec || !kfContext(req).principal?.permissions.has(spec.permission))
      throw await this.denials.denied(req, spec, 'PERMISSION_DENIED');
    return true;
  }
}

/**
 * 4 — on WHICH branches, classrooms, children? Works out the caller's `Access` for
 * this permission and refuses a caller who has none of the kind the route declares.
 * The single record is checked by the use case, which is what loads it.
 */
@Injectable()
export class ScopeGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly resolver: ScopeResolver,
    private readonly denials: DenialRecorder,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const spec = contractOf(this.reflector, ctx);
    if (!spec || spec.permission === 'public' || spec.permission === 'authenticated') return true;
    const req = ctx.switchToHttp().getRequest<Request>();
    const context = kfContext(req);
    if (!context.principal) throw new AppError('AUTH_REQUIRED');

    const access = new Access(
      await this.resolver.scopes(context.principal, spec.permission),
      context.principal.userId,
    );
    if (!permits(spec.scope, access)) throw await this.denials.denied(req, spec, 'SCOPE_DENIED');
    context.access = access;
    return true;
  }
}

function permits(scope: RouteScope | undefined, access: Access): boolean {
  const staff = access.tenant || access.branchIds.length > 0 || access.classroomIds.length > 0;
  switch (scope) {
    case 'self':
      return true;
    case 'tenant':
    case 'branch':
    case 'classroom':
      return staff;
    case 'child':
      return staff || access.parentUserId !== null;
    case 'platform':
      return access.platform;
    default:
      return false; // Not declared. Boot refuses it as well.
  }
}

/** Registration order = execution order. Do not reorder without RBAC §2.2. */
export const GUARD_PIPELINE: readonly Type<CanActivate>[] = [
  JwtAuthGuard,
  RateLimitGuard,
  TenantContextGuard,
  PermissionGuard,
  ScopeGuard,
];
