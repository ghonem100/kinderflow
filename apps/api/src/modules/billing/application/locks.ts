/** Row locks of the module. Inside a unit of work, and held until it ends. */
import type { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { getTenantStore } from '../../../shared-kernel/tenancy/tenant-context.ts';

export type Raw = Pick<PrismaService['base'], '$queryRaw' | '$executeRaw'>;
export const raw = (): Raw => getTenantStore()!.tx as unknown as Raw;

/** Archiving a plan and giving it to a child both take it first. */
export async function lockPlan(id: string): Promise<void> {
  await raw().$queryRaw`SELECT id FROM fee_plans WHERE id = ${id}::uuid FOR UPDATE`;
}

/** In the order of their ids, whatever the caller's order, so that two cannot block each other. */
export async function lockInvoices(ids: readonly string[]): Promise<void> {
  await raw().$queryRaw`
    SELECT id FROM invoices WHERE id = ANY(${[...ids]}::uuid[]) ORDER BY id FOR UPDATE`;
}

/**
 * Numbers have no gaps, so one at a time gives them out. Take it before any row: whoever
 * holds it never waits for somebody who waits for it.
 */
export async function lockNumbers(of: 'invoices' | 'payments' | 'credit_notes'): Promise<void> {
  const { tenantId } = getTenantStore()!;
  await raw().$executeRaw`
    SELECT pg_advisory_xact_lock(hashtextextended(${`numbers:${of}:${tenantId}`}, 0))`;
}

/** Such as INV-2026-000123. The year is that of the day at the nursery. */
export const numberOf = (prefix: 'INV' | 'REC' | 'CN', day: Date, sequence: number): string =>
  `${prefix}-${day.getUTCFullYear()}-${String(sequence).padStart(6, '0')}`;

/** The form in which the `search_*` columns hold a name. Empty when no letter is left. */
export async function nameKey(typed: string): Promise<string> {
  const [row] = await raw().$queryRaw<{ key: string }[]>`SELECT name_search_key(${typed}) AS key`;
  return row!.key.trim();
}
