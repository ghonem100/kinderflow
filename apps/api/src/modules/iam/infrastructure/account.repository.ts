/** What a session needs to know about its user. Runs inside a unit of work. */
import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import type { RoleGrant } from '../domain/session-policy.ts';

export interface Account {
  readonly id: string;
  readonly tenantId: string | null;
  readonly email: string;
  readonly fullName: string;
  readonly status: string;
  readonly permissionsVersion: number;
  /** Null for platform staff. */
  readonly tenantStatus: string | null;
  readonly grants: readonly RoleGrant[];
}

@Injectable()
export class AccountRepository {
  constructor(private readonly prisma: PrismaService) {}

  async find(userId: string): Promise<Account | null> {
    const user = await this.prisma.client.user.findFirst({
      where: { id: userId, deletedAt: null },
      include: { organization: true, roles: { include: { role: true }, orderBy: { id: 'asc' } } },
    });
    if (!user) return null;
    return {
      id: user.id,
      tenantId: user.tenantId,
      email: user.email,
      fullName: user.fullName,
      status: user.status,
      permissionsVersion: user.permissionsVersion,
      tenantStatus: user.organization?.status ?? null,
      grants: user.roles.map(({ role, branchId, classroomId }) => ({
        role: role.code,
        branchId,
        classroomId,
      })),
    };
  }

  /** Makes every access token the user holds stale. Returns the new version. */
  async bumpPermissionsVersion(userId: string): Promise<number> {
    const { permissionsVersion } = await this.prisma.client.user.update({
      where: { id: userId },
      data: { permissionsVersion: { increment: 1 } },
    });
    return permissionsVersion;
  }
}
