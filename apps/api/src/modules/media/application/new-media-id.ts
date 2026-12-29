import type { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { getTenantStore } from '../../../shared-kernel/tenancy/tenant-context.ts';

/** Inside a unit of work. The storage key holds the id, so it is needed before the row. */
export async function newMediaId(): Promise<string> {
  const tx = getTenantStore()!.tx as unknown as Pick<PrismaService['base'], '$queryRaw'>;
  const [row] = await tx.$queryRaw<{ id: string }[]>`SELECT uuid_generate_v7() AS id`;
  return row!.id;
}
