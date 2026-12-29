/** Row locks of the module. Inside a unit of work, and held until it ends. */
import type { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { getTenantStore } from '../../../shared-kernel/tenancy/tenant-context.ts';

export type Raw = Pick<PrismaService['base'], '$queryRaw' | '$executeRaw'>;
export const raw = (): Raw => getTenantStore()!.tx as unknown as Raw;

/** Archiving a plan and giving it to a child both take it first. */
export async function lockPlan(id: string): Promise<void> {
  await raw().$queryRaw`SELECT id FROM fee_plans WHERE id = ${id}::uuid FOR UPDATE`;
}
