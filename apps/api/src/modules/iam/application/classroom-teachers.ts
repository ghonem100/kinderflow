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

  /** Inside a unit of work: how many there are in each of these classrooms. */
  async count(classroomIds: readonly string[]): Promise<(classroomId: string) => number> {
    const grants = await this.prisma.client.userRole.findMany({
      where: {
        classroomId: { in: [...classroomIds] },
        role: { code: 'TEACHER' },
        user: { status: 'ACTIVE', deletedAt: null },
      },
      select: { classroomId: true, userId: true },
      distinct: ['classroomId', 'userId'],
    });
    return (id) => grants.filter(({ classroomId }) => classroomId === id).length;
  }

  of(tenantId: string, classroomId: string): Promise<Teacher[]> {
    return this.prisma.unitOfWork(tenantId, () => this.in(classroomId));
  }

  /** Inside a unit of work. */
  async in(classroomId: string): Promise<Teacher[]> {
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
  }

  /** Inside a unit of work: which of these people teaches which classroom. */
  async teaching(
    userIds: readonly (string | null)[],
  ): Promise<(userId: string, classroomId: string) => boolean> {
    const grants = await this.prisma.client.userRole.findMany({
      where: {
        userId: { in: userIds.filter((id) => id !== null) },
        role: { code: 'TEACHER' },
        // Too many wrong passwords lock an account for minutes, not for good.
        user: { status: { in: ['ACTIVE', 'LOCKED'] }, deletedAt: null },
      },
      select: { classroomId: true, userId: true },
    });
    const known = new Set(grants.map((it) => `${it.userId} ${it.classroomId}`));
    return (userId, classroomId) => known.has(`${userId} ${classroomId}`);
  }
}
