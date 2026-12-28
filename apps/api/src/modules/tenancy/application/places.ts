/** Where a branch or a classroom is, for modules that bind something to it. */
import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';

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
}
