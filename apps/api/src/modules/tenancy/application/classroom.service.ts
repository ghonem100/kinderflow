/** Classrooms (KF-S1-TENANT-004). */
import { Injectable } from '@nestjs/common';
import type { ClassroomStatus } from '@kf/contracts';

import type { Classroom, Prisma } from '../../../generated/prisma/client.ts';
import { AuditWriter } from '../../../shared-kernel/audit/audit-writer.ts';
import type { Access } from '../../../shared-kernel/auth/access.ts';
import { CrossTenantTripwire } from '../../../shared-kernel/auth/tripwire.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import {
  present,
  requireValid,
  requireVersion,
  requireWritten,
} from '../../../shared-kernel/database/versioned.ts';
import { AppError } from '../../../shared-kernel/errors/app-error.ts';
import type { Keyset } from '../../../shared-kernel/http/pagination.ts';
import { checkAgeRange } from '../domain/rules.ts';
import { lockBranch, lockClassroom } from '../infrastructure/row-lock.ts';

export interface ClassroomFields {
  readonly branch_id: string;
  readonly name: { readonly ar: string; readonly en: string };
  readonly capacity: number;
  readonly age_range: { readonly min_months: number; readonly max_months: number };
  readonly status?: 'DRAFT' | 'ACTIVE';
}

const RECORDED = ['status', 'capacity', 'ageMinMonths', 'ageMaxMonths', 'branchId', 'version'];

const requireAgeRange = (range: ClassroomFields['age_range']): void =>
  requireValid(checkAgeRange({ min: range.min_months, max: range.max_months }));

@Injectable()
export class ClassroomService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditWriter,
    private readonly tripwire: CrossTenantTripwire,
  ) {}

  list(
    tenantId: string,
    access: Access,
    filter: {
      readonly branchId?: string | undefined;
      readonly status?: ClassroomStatus | undefined;
    },
    { after, take }: Keyset,
  ): Promise<Classroom[]> {
    const scope = access.tenant
      ? {}
      : {
          OR: [
            { branchId: { in: [...access.branchIds] } },
            { id: { in: [...access.classroomIds] } },
          ],
        };
    return this.prisma.unitOfWork(tenantId, () =>
      this.prisma.client.classroom.findMany({
        where: {
          AND: [after === null ? {} : { id: { gt: after } }, scope],
          ...present({ branchId: filter.branchId, status: filter.status }),
        },
        orderBy: { id: 'asc' },
        take,
      }),
    );
  }

  get(tenantId: string, access: Access, id: string): Promise<Classroom> {
    return this.prisma.unitOfWork(tenantId, () => this.find(access, id));
  }

  create(tenantId: string, access: Access, fields: ClassroomFields): Promise<Classroom> {
    access.requireBranch(fields.branch_id);
    requireAgeRange(fields.age_range);
    return this.prisma.unitOfWork(tenantId, async () => {
      await lockBranch(fields.branch_id);
      const branch = await this.prisma.client.branch.findFirst({
        where: { id: fields.branch_id },
      });
      // An owner's scope covers every id, so this is where a foreign one shows.
      if (!branch) {
        await this.tripwire.notFound('branches', fields.branch_id);
        throw new AppError('SCOPE_DENIED');
      }
      if (branch.status === 'ARCHIVED') throw new AppError('STATE_TRANSITION_INVALID');
      const classroom = await this.prisma.client.classroom.create({
        data: {
          tenantId,
          branchId: branch.id,
          nameAr: fields.name.ar,
          nameEn: fields.name.en,
          capacity: fields.capacity,
          ageMinMonths: fields.age_range.min_months,
          ageMaxMonths: fields.age_range.max_months,
          status: fields.status ?? 'DRAFT',
        },
      });
      await this.audited('CLASSROOM-CREATED', null, classroom);
      return classroom;
    });
  }

  update(
    tenantId: string,
    access: Access,
    id: string,
    version: number,
    changes: Partial<Omit<ClassroomFields, 'branch_id'>>,
  ): Promise<Classroom> {
    if (changes.age_range) requireAgeRange(changes.age_range);
    return this.prisma.unitOfWork(tenantId, async () => {
      const before = await this.find(access, id);
      if (before.status === 'ARCHIVED') throw new AppError('STATE_TRANSITION_INVALID');
      requireVersion(before, version);
      const data = present({
        nameAr: changes.name?.ar,
        nameEn: changes.name?.en,
        capacity: changes.capacity,
        ageMinMonths: changes.age_range?.min_months,
        ageMaxMonths: changes.age_range?.max_months,
        status: changes.status,
      });
      if (Object.keys(data).length === 0) return before;
      return this.write('CLASSROOM-UPDATED', before, data);
    });
  }

  /**
   * Refused while children sit in it. Their module depends on this one, so the count is
   * read here instead of asked for.
   */
  archive(tenantId: string, access: Access, id: string, version: number): Promise<Classroom> {
    return this.prisma.unitOfWork(tenantId, async () => {
      await this.find(access, id);
      await lockClassroom(id);
      const before = await this.find(access, id);
      if (before.status === 'ARCHIVED') return before;
      requireVersion(before, version);
      const seated = await this.prisma.client.child.count({
        where: { classroomId: id, status: { in: ['ENROLLED', 'PAUSED'] }, deletedAt: null },
      });
      if (seated > 0) throw new AppError('CLASSROOM_HAS_CHILDREN');
      return this.write('CLASSROOM-ARCHIVED', before, { status: 'ARCHIVED' });
    });
  }

  private async find(access: Access, id: string): Promise<Classroom> {
    const classroom = await this.prisma.client.classroom.findFirst({ where: { id } });
    if (!classroom || !access.coversClassroom(classroom))
      throw await this.tripwire.notFound('classrooms', id);
    return classroom;
  }

  private async write(
    action: string,
    before: Classroom,
    data: Prisma.ClassroomUncheckedUpdateManyInput,
  ): Promise<Classroom> {
    const { id, version } = before;
    const { count } = await this.prisma.client.classroom.updateMany({
      where: { id, version },
      data: { ...data, version: { increment: 1 } },
    });
    requireWritten(count);
    const after = await this.prisma.client.classroom.findFirstOrThrow({ where: { id } });
    await this.audited(action, before, after);
    return after;
  }

  private audited(action: string, before: Classroom | null, after: Classroom): Promise<void> {
    return this.audit.write({
      action,
      entityType: 'classrooms',
      entityId: after.id,
      branchId: after.branchId,
      before: before && { ...before, updatedAt: null },
      after: { ...after, updatedAt: null },
      recordValues: RECORDED,
    });
  }
}
