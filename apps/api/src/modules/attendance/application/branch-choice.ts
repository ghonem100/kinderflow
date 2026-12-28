/** Which branch a request is about, when it may leave that out. */
import { Injectable } from '@nestjs/common';

import type { Branch } from '../../../generated/prisma/client.ts';
import type { Access } from '../../../shared-kernel/auth/access.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { AppError } from '../../../shared-kernel/errors/app-error.ts';
import { ChildAccess } from '../../children/index.ts';

@Injectable()
export class BranchChoice {
  constructor(
    private readonly prisma: PrismaService,
    private readonly children: ChildAccess,
  ) {}

  /**
   * Inside a unit of work. The named branch, or the only one of the caller. Null: the
   * named one is out of reach. `pointer` is the field to ask for.
   */
  async of(
    access: Access,
    named: string | undefined,
    pointer = '/filter[branch_id]',
  ): Promise<Branch | null> {
    const reached = await this.prisma.client.branch.findMany({
      where: {
        ...(named !== undefined && { id: named }),
        ...(!access.tenant && {
          OR: [
            { id: { in: [...access.branchIds] } },
            { classrooms: { some: { id: { in: [...access.classroomIds] } } } },
            ...(access.parentUserId === null
              ? []
              : [{ children: { some: this.children.scope(access) } }]),
          ],
        }),
      },
      take: 2,
    });
    if (named !== undefined) return reached[0] ?? null;
    if (reached.length === 1) return reached[0]!;
    throw new AppError('VALIDATION_FAILED', {
      errors: [{ pointer, code: 'required', message: 'say which branch' }],
    });
  }
}
