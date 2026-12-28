/** Who sits in a classroom, with the alerts of BR-05, for the roster and the gate. */
import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { SEATED } from '../domain/rules.ts';

@Injectable()
export class ClassroomChildren {
  constructor(private readonly prisma: PrismaService) {}

  /** For a classroom that the caller was already shown to reach. */
  of(tenantId: string, classroomId: string) {
    return this.prisma.unitOfWork(tenantId, () =>
      this.prisma.client.child.findMany({
        where: { classroomId, status: { in: [...SEATED] }, deletedAt: null },
        include: {
          medicalRecords: {
            where: { isAlert: true, deletedAt: null },
            select: { id: true, category: true, summary: true },
            orderBy: { id: 'asc' },
          },
        },
        orderBy: [{ nameAr: 'asc' }, { id: 'asc' }],
      }),
    );
  }
}

export type SeatedChild = Awaited<ReturnType<ClassroomChildren['of']>>[number];
