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
import type { Request } from 'express';
import { Observable } from 'rxjs';

import { kfContext } from '../auth/principal.ts';
import { traceIdOf } from '../logging/request-id.ts';
import { runWithAuditContext, type AuditContext } from './audit-context.ts';

/** `::ffff:10.0.0.1` and `10.0.0.1` are the same client; store one spelling. */
export function normaliseIp(raw: string | undefined): string | null {
  if (raw === undefined) return null;
  const ip = raw.replace(/^::ffff:(?=\d+\.)/i, '').toLowerCase();
  return isIP(ip) === 0 ? null : ip;
}

export function auditContextOf(req: Request): AuditContext {
  return {
    actorId: kfContext(req).principal?.userId ?? null,
    traceId: traceIdOf(req),
    ip: normaliseIp(req.ip),
  };
}

@Injectable()
export class AuditContextInterceptor implements NestInterceptor {
  intercept(ctx: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (ctx.getType() !== 'http') return next.handle();
    const req = ctx.switchToHttp().getRequest<Request>();
    const context = auditContextOf(req);
    return new Observable((subscriber) =>
      runWithAuditContext(context, () => next.handle().subscribe(subscriber)),
    );
  }
}
