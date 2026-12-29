/** Whose figures a caller may see (KF-S7-ANLY-003 AC2; DISC-049). */
import { Injectable } from '@nestjs/common';

import type { Branch } from '../../../generated/prisma/client.ts';
import type { Access } from '../../../shared-kernel/auth/access.ts';
import { CrossTenantTripwire } from '../../../shared-kernel/auth/tripwire.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { AppError } from '../../../shared-kernel/errors/app-error.ts';

export interface Sight {
  /** The branches that were asked for, or all that the caller may see. */
  readonly branches: readonly Branch[];
  /** Children, attendance, reports and incidents: not the accountant's. */
  readonly people: ReadonlySet<string>;
  /** Money: for a whole nursery only, so not the branch manager's (Design §06). */
  readonly money: boolean;
}

@Injectable()
export class FigureSight {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tripwire: CrossTenantTripwire,
  ) {}

  /** In a unit of work. */
  async of(access: Access, branchId: string | null): Promise<Sight> {
    if (branchId !== null) await this.requireBranch(access, branchId);
    const branches = await this.prisma.client.branch.findMany({
      where: {
        deletedAt: null,
        ...(branchId !== null
          ? { id: branchId }
          : !access.tenant && { id: { in: [...access.branchIds] } }),
      },
      orderBy: { id: 'asc' },
    });
    return {
      branches,
      people: new Set(branches.map(({ id }) => id).filter((id) => seesPeople(access, id))),
      money: access.tenant,
    };
  }

  private async requireBranch(access: Access, id: string): Promise<void> {
    if ((await this.prisma.client.branch.count({ where: { id } })) === 0)
      throw await this.tripwire.notFound('branches', id);
    if (!access.coversBranch(id)) throw await this.tripwire.outOfScope('branches', id);
  }
}

const seesPeople = (access: Access, branchId: string): boolean =>
  [...access.rolesAt({ branchId })].some((role) => role !== 'ACCOUNTANT');

export const requirePeople = ({ people, branches }: Sight): void => {
  if (branches.length > 0 && people.size === 0) throw new AppError('SCOPE_DENIED');
};
export const requireMoney = ({ money }: Sight): void => {
  if (!money) throw new AppError('SCOPE_DENIED');
};
