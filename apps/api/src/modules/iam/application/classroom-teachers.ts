/** The active teachers of a classroom: those whose TEACHER grant names it. */
import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';

export interface Teacher {
  readonly userId: string;
  readonly fullName: string;
}

@Injectable()
export class ClassroomTeachers {
  constructor(private readonly prisma: PrismaService) {}

  of(tenantId: string, classroomId: string): Promise<Teacher[]> {
    return this.prisma.unitOfWork(tenantId, async () => {
      const users = await this.prisma.client.user.findMany({
        where: {
          status: 'ACTIVE',
          deletedAt: null,
          roles: { some: { classroomId, role: { code: 'TEACHER' } } },
        },
        select: { id: true, fullName: true },
        orderBy: { id: 'asc' },
      });
      return users.map(({ id, fullName }) => ({ userId: id, fullName }));
    });
  }
}
