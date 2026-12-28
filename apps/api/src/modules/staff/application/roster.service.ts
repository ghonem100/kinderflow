/**
 * Who is in a classroom (KF-S1-TENANT-004). It joins two modules, so it lives above
 * both: the classroom from Tenancy and its teachers from IdentityAccess.
 */
import { Injectable } from '@nestjs/common';

import type { Classroom } from '../../../generated/prisma/client.ts';
import type { Access } from '../../../shared-kernel/auth/access.ts';
import { ClassroomTeachers, type Teacher } from '../../iam/index.ts';
import { ClassroomService } from '../../tenancy/index.ts';

@Injectable()
export class RosterService {
  constructor(
    private readonly classrooms: ClassroomService,
    private readonly teachers: ClassroomTeachers,
  ) {}

  async of(
    tenantId: string,
    access: Access,
    classroomId: string,
  ): Promise<{ classroom: Classroom; staff: Teacher[] }> {
    const classroom = await this.classrooms.get(tenantId, access, classroomId);
    return { classroom, staff: await this.teachers.of(tenantId, classroomId) };
  }
}
