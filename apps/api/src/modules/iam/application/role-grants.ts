/**
 * Giving and taking roles (KF-S1-IAM-006; RBAC §7 SEC-PERM-001). Every way to change
 * a role comes through here, inside the caller's unit of work.
 */
import { Injectable } from '@nestjs/common';
import type { StaffRole } from '@kf/contracts';

import { AuditWriter } from '../../../shared-kernel/audit/audit-writer.ts';
import { getAuditContext } from '../../../shared-kernel/audit/audit-context.ts';
import type { Access } from '../../../shared-kernel/auth/access.ts';
import { CrossTenantTripwire } from '../../../shared-kernel/auth/tripwire.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { AppError } from '../../../shared-kernel/errors/app-error.ts';
import { Places, type Place } from '../../tenancy/index.ts';
import { checkPlace, mayAssign } from '../domain/staff-policy.ts';
import type { UserRow } from '../infrastructure/user.repository.ts';

export interface GrantRequest {
  readonly role: StaffRole;
  readonly branch_id?: string;
  readonly classroom_id?: string;
}

/** A role with a place that was checked. */
export interface Grant {
  readonly role: StaffRole | 'SUPER_ADMIN' | 'PARENT';
  readonly place: Place | null;
}

const RECORDED = ['role', 'user_id', 'branch_id', 'classroom_id'];

@Injectable()
export class RoleGrants {
  constructor(
    private readonly prisma: PrismaService,
    private readonly places: Places,
    private readonly tripwire: CrossTenantTripwire,
    private readonly audit: AuditWriter,
  ) {}

  /** May this caller give this role there? */
  async check(access: Access, request: GrantRequest): Promise<Grant> {
    const problems = checkPlace(request.role, request);
    if (problems.length > 0) throw new AppError('VALIDATION_FAILED', { errors: problems });
    if (!mayAssign(access.tenant, request.role)) throw new AppError('PERMISSION_DENIED');
    return { role: request.role, place: await this.place(access, request) };
  }

  async give(userId: string, { role, place }: Grant): Promise<string> {
    const { id: roleId } = await this.prisma.client.role.findUniqueOrThrow({
      where: { code: role },
    });
    const where = {
      branchId: place && !place.classroomId ? place.branchId : null,
      classroomId: place?.classroomId ?? null,
    };
    const existing = await this.prisma.client.userRole.findFirst({
      where: { userId, roleId, ...where },
    });
    if (existing) throw new AppError('DUPLICATE_RESOURCE');
    const { id } = await this.prisma.client.userRole.create({
      data: { userId, roleId, ...where, grantedBy: getAuditContext()?.actorId ?? null },
    });
    await this.audit.write({
      action: 'SEC-PERM-001',
      entityType: 'user_roles',
      entityId: id,
      branchId: place?.branchId ?? null,
      after: { role, user_id: userId, branch_id: where.branchId, classroom_id: where.classroomId },
      recordValues: RECORDED,
    });
    return id;
  }

  async take(userId: string, assignment: UserRow['roles'][number]): Promise<void> {
    await this.prisma.client.userRole.deleteMany({ where: { id: assignment.id } });
    await this.audit.write({
      action: 'SEC-PERM-001',
      entityType: 'user_roles',
      entityId: assignment.id,
      branchId: assignment.branchId ?? assignment.classroom?.branchId ?? null,
      before: {
        role: assignment.role.code,
        user_id: userId,
        branch_id: assignment.branchId,
        classroom_id: assignment.classroomId,
      },
      recordValues: RECORDED,
    });
  }

  private async place(access: Access, request: GrantRequest): Promise<Place | null> {
    const { branch_id: branchId, classroom_id: classroomId } = request;
    if (!branchId && !classroomId) return null;
    const place = classroomId
      ? await this.places.classroom(classroomId)
      : await this.places.branch(branchId!);
    if (!place)
      await this.tripwire.notFound(
        classroomId ? 'classrooms' : 'branches',
        (classroomId ?? branchId)!,
      );
    if (!place || !access.coversBranch(place.branchId)) throw new AppError('SCOPE_DENIED');
    if (place.archived) throw new AppError('STATE_TRANSITION_INVALID');
    return place;
  }
}
