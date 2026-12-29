/**
 * SQL that Prisma cannot say, on the transaction of the unit of work. Only the policies of
 * the database limit it to the tenant: nothing adds a filter as for a model.
 */
import { getTenantStore } from '../tenancy/tenant-context.ts';
import type { PrismaService } from './prisma.service.ts';

export type Raw = Pick<PrismaService['base'], '$queryRaw' | '$executeRaw'>;

export const rawSql = (): Raw => getTenantStore()!.tx as unknown as Raw;
