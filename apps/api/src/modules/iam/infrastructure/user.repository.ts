/** Users as the people who manage them see them. Runs inside a unit of work. */
import { Injectable } from '@nestjs/common';
import type { UserStatus } from '@kf/contracts';

import type { Prisma } from '../../../generated/prisma/client.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import type { Keyset } from '../../../shared-kernel/http/pagination.ts';
import { getTenantStore } from '../../../shared-kernel/tenancy/tenant-context.ts';
import type { PlacedGrant, Reach } from '../domain/staff-policy.ts';

const WITH_ROLES = {
  roles: { include: { role: true, classroom: true }, orderBy: { id: 'asc' } },
} satisfies Prisma.UserInclude;

export type UserRow = Prisma.UserGetPayload<{ include: typeof WITH_ROLES }>;

export const placedGrants = (user: UserRow): PlacedGrant[] =>
  user.roles.map(({ role, branchId, classroom }) => ({
    role: role.code,
    branchId: branchId ?? classroom?.branchId ?? null,
  }));

@Injectable()
export class UserRepository {
  constructor(private readonly prisma: PrismaService) {}

  find(id: string): Promise<UserRow | null> {
    return this.prisma.client.user.findFirst({
      where: { id, deletedAt: null },
      include: WITH_ROLES,
    });
  }

  findByEmail(email: string): Promise<UserRow | null> {
    return this.prisma.client.user.findFirst({ where: { email }, include: WITH_ROLES });
  }

  /** The staff within reach, and always the caller. */
  listStaff(
    reach: Reach,
    callerId: string,
    status: UserStatus | undefined,
    { after, take }: Keyset,
  ): Promise<UserRow[]> {
    const branchId = { in: [...reach.branchIds] };
    return this.prisma.client.user.findMany({
      where: {
        deletedAt: null,
        ...(status === undefined ? {} : { status }),
        AND: [
          after === null ? {} : { id: { gt: after } },
          reach.tenant
            ? {}
            : {
                OR: [
                  { id: callerId },
                  { roles: { some: { OR: [{ branchId }, { classroom: { branchId } }] } } },
                ],
              },
          {
            OR: [
              { id: callerId },
              { roles: { none: {} } },
              { roles: { some: { role: { code: { not: 'PARENT' } } } } },
            ],
          },
        ],
      },
      include: WITH_ROLES,
      orderBy: { id: 'asc' },
      take,
    });
  }

  /**
   * Makes changes to the nursery's owners take turns, so that two owners cannot
   * remove each other at the same moment.
   */
  async lockOwners(): Promise<void> {
    const store = getTenantStore()!;
    const tx = store.tx as unknown as Pick<PrismaService['base'], '$executeRaw'>;
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`owners:${store.tenantId}`}, 0))`;
  }

  otherActiveOwners(userId: string): Promise<number> {
    return this.prisma.client.user.count({
      where: {
        id: { not: userId },
        status: 'ACTIVE',
        deletedAt: null,
        roles: { some: { role: { code: 'OWNER' } } },
      },
    });
  }
}
