/** Who answers for a branch: its managers, or the owners where there is none. */
import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';

export interface BranchLead {
  readonly userId: string;
  readonly fullName: string;
  readonly email: string;
  readonly locale: string | null;
}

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
    const people = await this.holders({ role: { code: 'RECEPTIONIST' }, branchId });
    return people.map(({ userId }) => userId);
  }

  /** Those of the branches whose office has somebody. */
  async staffed(branchIds: readonly string[]): Promise<ReadonlySet<string>> {
    const rows = await this.prisma.client.userRole.findMany({
      where: {
        role: { code: 'RECEPTIONIST' },
        branchId: { in: [...new Set(branchIds)] },
        user: IS_THERE,
      },
      select: { branchId: true },
    });
    return new Set(rows.flatMap(({ branchId }) => branchId ?? []));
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
