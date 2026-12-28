/**
 * Role to permission codes, cached for 30 seconds (RBAC §1.2; SAD §6.2).
 *
 * Reference data that only a deployment changes, so each process keeps its own
 * copy instead of asking Redis on every request.
 */
import { Injectable } from '@nestjs/common';
import { isPermissionCode, type PermissionCode } from '@kf/contracts';

import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';

const TTL_MS = 30_000;

type Matrix = ReadonlyMap<string, readonly PermissionCode[]>;

@Injectable()
export class RolePermissions {
  private cached: { readonly matrix: Promise<Matrix>; readonly until: number } | undefined;

  constructor(private readonly prisma: PrismaService) {}

  async of(roles: readonly string[]): Promise<ReadonlySet<PermissionCode>> {
    const matrix = await this.matrix();
    return new Set(roles.flatMap((role) => matrix.get(role) ?? []));
  }

  /** Which of these roles hold the permission. */
  async holding<T extends { readonly role: string }>(
    grants: readonly T[],
    permission: PermissionCode,
  ): Promise<T[]> {
    const matrix = await this.matrix();
    return grants.filter(({ role }) => matrix.get(role)?.includes(permission));
  }

  private matrix(): Promise<Matrix> {
    if (!this.cached || this.cached.until <= Date.now()) {
      const matrix = this.load();
      this.cached = { matrix, until: Date.now() + TTL_MS };
      // A failed load is not kept: the next request tries again.
      matrix.catch(() => (this.cached = undefined));
    }
    return this.cached.matrix;
  }

  private async load(): Promise<Matrix> {
    const roles = await this.prisma.base.role.findMany({
      include: { rolePermissions: { include: { permission: true } } },
    });
    return new Map(
      roles.map((role) => [
        role.code,
        role.rolePermissions.map(({ permission }) => permission.code).filter(isPermissionCode),
      ]),
    );
  }
}
