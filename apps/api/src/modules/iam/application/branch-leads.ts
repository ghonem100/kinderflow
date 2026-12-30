/** Who answers for a branch: its managers, or the owners where there is none. */
import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';

export interface BranchLead {
  readonly userId: string;
  readonly fullName: string;
  readonly email: string;
  readonly locale: string | null;
}

export type OfficeRole = 'RECEPTIONIST' | 'BRANCH_MANAGER';

const IS_THERE = {
  status: { in: ['ACTIVE' as const, 'LOCKED' as const] },
  deletedAt: null,
};

@Injectable()
export class BranchLeads {
  constructor(private readonly prisma: PrismaService) {}

  /** Inside a unit of work. */
  async of(branchId: string): Promise<readonly BranchLead[]> {
    const managers = await this.holders({ role: { code: 'BRANCH_MANAGER' }, branchId });
    return managers.length > 0 ? managers : this.owners();
  }

  owners(): Promise<readonly BranchLead[]> {
    return this.holders({ role: { code: 'OWNER' } });
  }

  /** Whoever answers for the office of a branch. */
  async desk(branchId: string): Promise<readonly string[]> {
    const code = (await this.offices([branchId])).get(branchId);
    if (code === undefined) return [];
    const people = await this.holders({ role: { code }, branchId });
    return people.map(({ userId }) => userId);
  }

  /**
   * Which role answers for the office of each branch: the reception, or the branch manager
   * where there is none (DISC-047). A branch with neither is left out.
   */
  async offices(branchIds: readonly string[]): Promise<ReadonlyMap<string, OfficeRole>> {
    const rows = await this.prisma.client.userRole.findMany({
      where: {
        role: { code: { in: ['RECEPTIONIST', 'BRANCH_MANAGER'] } },
        branchId: { in: [...new Set(branchIds)] },
        user: IS_THERE,
      },
      select: { branchId: true, role: { select: { code: true } } },
    });
    const offices = new Map<string, OfficeRole>();
    for (const { branchId, role } of rows)
      if (branchId !== null && offices.get(branchId) !== 'RECEPTIONIST')
        offices.set(branchId, role.code as OfficeRole);
    return offices;
  }

  private async holders(where: {
    role: { code: string };
    branchId?: string;
  }): Promise<readonly BranchLead[]> {
    const users = await this.prisma.client.user.findMany({
      where: { ...IS_THERE, roles: { some: where } },
      select: { id: true, fullName: true, email: true, locale: true },
      orderBy: { id: 'asc' },
    });
    return users.map(({ id, ...rest }) => ({ userId: id, ...rest }));
  }
}
