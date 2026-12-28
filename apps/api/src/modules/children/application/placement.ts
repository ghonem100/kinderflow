/** Giving a child a place in a branch and a classroom (BR-02, BR-03, BR-22). */
import { Injectable } from '@nestjs/common';

import type { Branch } from '../../../generated/prisma/client.ts';
import type { Access } from '../../../shared-kernel/auth/access.ts';
import { CrossTenantTripwire } from '../../../shared-kernel/auth/tripwire.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { AppError } from '../../../shared-kernel/errors/app-error.ts';
import { getTenantStore } from '../../../shared-kernel/tenancy/tenant-context.ts';
import { Places, PlanService } from '../../tenancy/index.ts';
import { ageInMonths, SEATED } from '../domain/rules.ts';

export interface PlacementOverride {
  readonly reason: string;
}

interface PlacementRequest {
  readonly branch: Branch;
  readonly classroomId: string;
  readonly dateOfBirth: Date;
  readonly today: Date;
  /** Absent for a child who is being admitted. */
  readonly childId?: string;
  readonly override: PlacementOverride | undefined;
}

@Injectable()
export class Placement {
  constructor(
    private readonly prisma: PrismaService,
    private readonly places: Places,
    private readonly plans: PlanService,
    private readonly tripwire: CrossTenantTripwire,
  ) {}

  /** The plan counts the children in care. Admissions of one nursery take turns here. */
  async requireRoomInPlan(): Promise<void> {
    const store = getTenantStore()!;
    const tx = store.tx as unknown as Pick<PrismaService['base'], '$executeRaw'>;
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`children:${store.tenantId}`}, 0))`;
    await this.plans.requireWithin('max_children', (await this.plans.childrenInUse()) + 1);
  }

  /** The branch a form names, held until the transaction ends. */
  async openBranch(access: Access, id: string): Promise<Branch> {
    access.requireBranch(id);
    const branch = await this.places.holdBranch(id);
    // An owner's scope covers every id, so this is where a foreign one shows.
    if (!branch) {
      await this.tripwire.notFound('branches', id);
      throw new AppError('SCOPE_DENIED');
    }
    if (branch.status === 'ARCHIVED') throw new AppError('STATE_TRANSITION_INVALID');
    return branch;
  }

  /**
   * Checks the classroom and keeps its seat until the transaction ends. Returns the
   * owner's reason when it was needed, and null when the child simply fits.
   */
  async take(access: Access, request: PlacementRequest): Promise<string | null> {
    const { branch, classroomId, override } = request;
    if (override && !access.tenant) throw new AppError('PERMISSION_DENIED');
    const classroom = await this.places.holdClassroom(classroomId);
    if (!classroom || classroom.branchId !== branch.id) {
      if (!classroom) await this.tripwire.notFound('classrooms', classroomId);
      throw new AppError('VALIDATION_FAILED', {
        errors: [
          {
            pointer: '/classroom_id',
            code: 'unknown',
            message: 'there is no such classroom in this branch',
          },
        ],
      });
    }
    if (classroom.status !== 'ACTIVE') throw new AppError('STATE_TRANSITION_INVALID');

    const seated = await this.prisma.client.child.count({
      where: {
        classroomId,
        status: { in: [...SEATED] },
        deletedAt: null,
        ...(request.childId === undefined ? {} : { id: { not: request.childId } }),
      },
    });
    const age = ageInMonths(request.dateOfBirth, request.today);
    const full = seated >= classroom.capacity;
    const outsideRange = age < classroom.ageMinMonths || age > classroom.ageMaxMonths;
    if (!full && !outsideRange) return null;
    if (override) return override.reason;
    throw full
      ? new AppError('CLASSROOM_CAPACITY_EXCEEDED', {
          errors: [
            {
              pointer: '/classroom_id',
              code: 'capacity',
              message: `all ${classroom.capacity} places are taken`,
            },
          ],
        })
      : new AppError('AGE_RANGE_VIOLATION', {
          errors: [
            {
              pointer: '/classroom_id',
              code: 'ageRange',
              message: `the classroom is for ${classroom.ageMinMonths} to ${classroom.ageMaxMonths} months`,
            },
          ],
        });
  }
}
