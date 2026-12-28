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
  readonly tenant: {
    readonly id: string;
    readonly slug: string;
    readonly nameAr: string;
    readonly nameEn: string;
    readonly status: string;
  } | null;
  readonly grants: readonly RoleGrant[];
}

export interface SignInTarget {
  readonly userId: string;
  readonly tenantId: string | null;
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
      tenant: user.organization,
      grants: user.roles.map(({ role, branchId, classroomId }) => ({
        role: role.code,
        branchId,
        classroomId,
      })),
    };
  }

  /**
   * Which account an address signs in to (ADR-012), before any tenant is known.
   * Null when there is none, and also when the address has accounts at several
   * nurseries and `slug` does not say which: the caller cannot tell the two apart,
   * and must not tell the client.
   */
  async forSignIn(email: string, slug: string | null): Promise<SignInTarget | null> {
    const found = await this.prisma.base.$queryRaw<{ user_id: string; tenant_id: string | null }[]>`
      SELECT user_id::text, tenant_id::text FROM auth_login_candidates(${email}, ${slug})`;
    const [target] = found;
    return target && found.length === 1
      ? { userId: target.user_id, tenantId: target.tenant_id }
      : null;
  }

  async passwordHash(userId: string): Promise<string | null> {
    const user = await this.prisma.client.user.findFirst({
      where: { id: userId },
      select: { passwordHash: true },
    });
    return user?.passwordHash ?? null;
  }

  /**
   * False when the account changed since its password was checked. The write also
   * locks the row, which `SessionService.open` relies on.
   */
  async recordSignIn(userId: string, checkedHash: string, newHash: string): Promise<boolean> {
    const { count } = await this.prisma.client.user.updateMany({
      where: { id: userId, status: 'ACTIVE', passwordHash: checkedHash },
      data: { lastLoginAt: new Date(), passwordHash: newHash },
    });
    return count === 1;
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
