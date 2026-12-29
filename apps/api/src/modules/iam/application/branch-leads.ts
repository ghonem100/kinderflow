/** Who answers for a branch: its managers, or the owners where there is none. */
import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';

export interface BranchLead {
  readonly userId: string;
  readonly fullName: string;
  readonly email: string;
  readonly locale: string | null;
}

@Injectable()
export class BranchLeads {
  constructor(private readonly prisma: PrismaService) {}

  /** Inside a unit of work. */
  async of(branchId: string): Promise<readonly BranchLead[]> {
    const holders = async (where: { role: { code: string }; branchId?: string }) =>
      (
        await this.prisma.client.user.findMany({
          where: { status: { in: ['ACTIVE', 'LOCKED'] }, deletedAt: null, roles: { some: where } },
          select: { id: true, fullName: true, email: true, locale: true },
          orderBy: { id: 'asc' },
        })
      ).map(({ id, ...rest }) => ({ userId: id, ...rest }));
    const managers = await holders({ role: { code: 'BRANCH_MANAGER' }, branchId });
    return managers.length > 0 ? managers : holders({ role: { code: 'OWNER' } });
  }
}
