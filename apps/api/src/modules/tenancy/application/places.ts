/** Where a branch or a classroom is, for modules that bind something to it. */
import { Injectable } from '@nestjs/common';

import type { Branch, Classroom } from '../../../generated/prisma/client.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { lockBranch, lockClassroom } from '../infrastructure/row-lock.ts';

export interface Place {
  readonly branchId: string;
  readonly classroomId: string | null;
  readonly archived: boolean;
}

@Injectable()
export class Places {
  constructor(private readonly prisma: PrismaService) {}

  /** Inside a unit of work. Null when this tenant has no such branch. */
  async branch(id: string): Promise<Place | null> {
    const found = await this.prisma.client.branch.findFirst({ where: { id } });
    return found && { branchId: id, classroomId: null, archived: found.status === 'ARCHIVED' };
  }

  /** Inside a unit of work. Null when this tenant has no such classroom. */
  async classroom(id: string): Promise<Place | null> {
    const found = await this.prisma.client.classroom.findFirst({ where: { id } });
    return (
      found && {
        branchId: found.branchId,
        classroomId: id,
        archived: found.status === 'ARCHIVED',
      }
    );
  }

  /** Inside a unit of work: the open branches, each with its classrooms, closed ones included. */
  all() {
    return this.prisma.client.branch.findMany({
      where: { status: { not: 'ARCHIVED' }, deletedAt: null },
      include: { classrooms: { where: { deletedAt: null }, orderBy: { id: 'asc' } } },
      orderBy: { id: 'asc' },
    });
  }

  /**
   * Inside a unit of work: the branch, which cannot be archived until the transaction
   * ends. Lock the branch before one of its classrooms.
   */
  async holdBranch(id: string): Promise<Branch | null> {
    await lockBranch(id);
    return this.prisma.client.branch.findFirst({ where: { id } });
  }

  /** The same for a classroom. Whoever holds it is the only one giving out its seats. */
  async holdClassroom(id: string): Promise<Classroom | null> {
    await lockClassroom(id);
    return this.prisma.client.classroom.findFirst({ where: { id } });
  }
}
