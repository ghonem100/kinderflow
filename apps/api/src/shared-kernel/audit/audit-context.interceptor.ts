/**
 * Opens the audit context for every HTTP request (KF-S0-API-004; Blueprint §3
 * "interceptor adds trace/actor context automatically").
 *
 * Nest runs interceptors after the whole guard pipeline, so by now the principal
 * is either authenticated or the route is public, in which case the actor is
 * null. `next.handle()` is lazy: the handler runs on SUBSCRIBE, so it is the
 * subscription, not the call, that has to happen inside the context.
 */
import { isIP } from 'node:net';

import {
  Injectable,
  type CallHandler,
  type ExecutionContext,
  type NestInterceptor,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { from, mergeMap, Observable } from 'rxjs';

import { API_CONTRACT_METADATA, type ApiContractSpec } from '../auth/api-contract.decorator.ts';
import { kfContext } from '../auth/principal.ts';
import { PrismaService } from '../database/prisma.service.ts';
import { traceIdOf } from '../logging/request-id.ts';
import { runWithAuditContext, type AuditContext } from './audit-context.ts';
import { AuditWriter } from './audit-writer.ts';

/** `::ffff:10.0.0.1` and `10.0.0.1` are the same client; store one spelling. */
export function normaliseIp(raw: string | undefined): string | null {
  if (raw === undefined) return null;
  const ip = raw.replace(/^::ffff:(?=\d+\.)/i, '').toLowerCase();
  return isIP(ip) === 0 ? null : ip;
}

export function auditContextOf(req: Request): AuditContext {
  const { principal } = kfContext(req);
  return {
    actorId: principal?.userId ?? null,
    traceId: traceIdOf(req),
    ip: normaliseIp(req.ip),
    ...(principal?.breakGlassId && { breakGlassId: principal.breakGlassId }),
  };
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/**
 * Whatever platform staff read under a grant is in the log of the nursery BEFORE they get it
 * (KF-S7-PLAT-002 AC3). No entry, no answer.
 */
@Injectable()
export class AuditContextInterceptor implements NestInterceptor {
  constructor(
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
    private readonly audit: AuditWriter,
  ) {}

  intercept(ctx: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (ctx.getType() !== 'http') return next.handle();
    const req = ctx.switchToHttp().getRequest<Request>();
    const context = auditContextOf(req);
    const { principal, tenantId } = kfContext(req);
    const handled = () =>
      principal?.breakGlassId && tenantId
        ? from(this.recordRead(ctx, req, tenantId)).pipe(mergeMap(() => next.handle()))
        : next.handle();
    return new Observable((subscriber) =>
      runWithAuditContext(context, () => handled().subscribe(subscriber)),
    );
  }

  private recordRead(ctx: ExecutionContext, req: Request, tenantId: string): Promise<void> {
    const spec = this.reflector.get<ApiContractSpec | undefined>(
      API_CONTRACT_METADATA,
      ctx.getHandler(),
    );
    const id = Object.values(req.params).find(
      (it): it is string => typeof it === 'string' && UUID.test(it),
    );
    return this.prisma.unitOfWork(tenantId, () =>
      this.audit.write({
        action: 'BREAK-GLASS-READ',
        entityId: id ?? null,
        after: { operation: spec?.operationId ?? null },
        recordValues: ['operation'],
      }),
    );
  }
}
