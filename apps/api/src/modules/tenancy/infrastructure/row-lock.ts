import { getTenantStore } from '../../../shared-kernel/tenancy/tenant-context.ts';
import type { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';

/**
 * Holds a branch until the transaction ends. Archiving a branch and adding a
 * classroom to it both take it first, so neither can slip past the other's check.
 */
export async function lockBranch(id: string): Promise<void> {
  const tx = getTenantStore()!.tx as unknown as Pick<PrismaService['base'], '$queryRaw'>;
  await tx.$queryRaw`SELECT id FROM branches WHERE id = ${id}::uuid FOR UPDATE`;
}
