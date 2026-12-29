/** The families that are registered already, for whoever brings many at once (KF-S8-PLAT-001). */
import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { SEATED } from '../domain/rules.ts';

export interface KnownChild {
  readonly id: string;
  readonly nameAr: string;
  readonly dateOfBirth: Date;
  readonly status: string;
}
export interface KnownGuardian {
  readonly id: string;
  readonly fullName: string;
  readonly phone: string;
}

@Injectable()
export class FamilyRecords {
  constructor(private readonly prisma: PrismaService) {}

  /** Inside a unit of work: every child, also those who left. */
  children(): Promise<KnownChild[]> {
    return this.prisma.client.child.findMany({
      where: { deletedAt: null },
      select: { id: true, nameAr: true, dateOfBirth: true, status: true },
      orderBy: { id: 'asc' },
    });
  }

  /** Inside a unit of work. */
  async hasChild(id: string): Promise<boolean> {
    return (await this.prisma.client.child.count({ where: { id } })) > 0;
  }

  /** Inside a unit of work: the guardians with one of these phones or ids. */
  guardians(phones: readonly string[], ids: readonly string[]): Promise<KnownGuardian[]> {
    return this.prisma.client.guardian.findMany({
      where: { deletedAt: null, OR: [{ phone: { in: [...phones] } }, { id: { in: [...ids] } }] },
      select: { id: true, fullName: true, phone: true },
      orderBy: { id: 'asc' },
    });
  }

  /** Inside a unit of work: how many children sit in each classroom. */
  async seated(): Promise<ReadonlyMap<string, number>> {
    const rows = await this.prisma.client.child.groupBy({
      by: ['classroomId'],
      where: { deletedAt: null, classroomId: { not: null }, status: { in: [...SEATED] } },
      _count: { _all: true },
    });
    return new Map(rows.map(({ classroomId, _count }) => [classroomId!, _count._all]));
  }
}
