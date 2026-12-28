import {
  getAuditContext,
  runWithAuditContext,
} from '../../../shared-kernel/audit/audit-context.ts';

/** A public endpoint has no principal. Once it has proved who is calling, audit rows say so. */
export function asActor<T>(userId: string, fn: () => Promise<T>): Promise<T> {
  const context = getAuditContext();
  return context ? runWithAuditContext({ ...context, actorId: userId }, fn) : fn();
}
