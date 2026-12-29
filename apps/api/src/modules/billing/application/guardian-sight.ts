/** Which guardians a caller deals with about money. */
import { Injectable } from '@nestjs/common';

import type { Guardian, Prisma } from '../../../generated/prisma/client.ts';
import type { Access } from '../../../shared-kernel/auth/access.ts';
import { CrossTenantTripwire } from '../../../shared-kernel/auth/tripwire.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';

/** Those with a child at one of the caller's branches, also one who left. */
export const staffScope = (access: Access): Prisma.GuardianWhereInput =>
  access.tenant
    ? { deletedAt: null }
    : {
        deletedAt: null,
        children: {
          some: { child: { deletedAt: null, branchId: { in: [...access.branchIds] } } },
        },
      };

/** Those, and the caller. */
export const guardianScope = (access: Access): Prisma.GuardianWhereInput => ({
  OR: [
    staffScope(access),
    ...(access.parentUserId === null ? [] : [{ deletedAt: null, userId: access.parentUserId }]),
  ],
});

@Injectable()
export class GuardianSight {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tripwire: CrossTenantTripwire,
  ) {}

  /** Inside a unit of work. One out of reach is answered like one that is missing. */
  async find(access: Access, id: string): Promise<Guardian> {
    const db = this.prisma.client.guardian;
    const row = await db.findFirst({ where: { AND: [{ id }, guardianScope(access)] } });
    if (row) return row;
    throw (await db.count({ where: { id } })) > 0
      ? await this.tripwire.outOfScope('guardians', id)
      : await this.tripwire.notFound('guardians', id);
  }
}
