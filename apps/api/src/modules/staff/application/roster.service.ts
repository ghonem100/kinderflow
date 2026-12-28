/**
 * Who is in a classroom (KF-S1-TENANT-004). It joins three modules, so it lives above
 * them: the classroom from Tenancy, its teachers from IdentityAccess and its children from
 * Children.
 */
import { Injectable } from '@nestjs/common';

import type { Classroom } from '../../../generated/prisma/client.ts';
import type { Access } from '../../../shared-kernel/auth/access.ts';
import { ClassroomChildren, type SeatedChild } from '../../children/index.ts';
import { ClassroomTeachers, type Teacher } from '../../iam/index.ts';
import { ClassroomService } from '../../tenancy/index.ts';

@Injectable()
export class RosterService {
  constructor(
    private readonly classrooms: ClassroomService,
    private readonly teachers: ClassroomTeachers,
    private readonly children: ClassroomChildren,
  ) {}

  /** `withChildren`: the caller also works with the children, and may see their alerts. */
  async of(
    tenantId: string,
    access: Access,
    classroomId: string,
    withChildren: boolean,
  ): Promise<{ classroom: Classroom; staff: Teacher[]; children: SeatedChild[] }> {
    const classroom = await this.classrooms.get(tenantId, access, classroomId);
    const [staff, children] = await Promise.all([
      this.teachers.of(tenantId, classroomId),
      withChildren ? this.children.of(tenantId, classroomId) : [],
    ]);
    return { classroom, staff, children };
  }
}
