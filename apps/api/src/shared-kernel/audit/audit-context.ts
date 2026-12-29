/**
 * Ambient audit context: who is acting, and under which trace (KF-S0-API-004).
 *
 * A use case calling `AuditWriter.write` never passes actor, trace id or ip.
 * They come from here, so they cannot be forgotten or misreported by a caller:
 *
 *   · HTTP    `AuditContextInterceptor` opens the context from the request the
 *             guard pipeline already authenticated;
 *   · worker  the processor wraps its body in `runWithAuditContext`.
 *
 * The TENANT is deliberately absent. It comes from the ADR-010 tenant store, the
 * same one that set `app.tenant_id`, so an audit row can never name a tenant the
 * transaction is not authorised for.
 */
import { AsyncLocalStorage } from 'node:async_hooks';

export interface AuditContext {
  /** The acting user, or null for SYSTEM jobs and unauthenticated requests. */
  readonly actorId: string | null;
  /** `trace_id` of the request (`X-Request-Id`), or the job id in a worker. */
  readonly traceId: string;
  /** Client address, or null where there is none (workers). */
  readonly ip: string | null;
  /**
   * The grant under which platform staff read this nursery. It goes into every entry, and
   * `PrismaService.unitOfWork` checks that it is still open.
   */
  readonly breakGlassId?: string;
}

const storage = new AsyncLocalStorage<AuditContext>();

export function getAuditContext(): AuditContext | undefined {
  return storage.getStore();
}

export function runWithAuditContext<T>(context: AuditContext, fn: () => T): T {
  return storage.run(context, fn);
}
