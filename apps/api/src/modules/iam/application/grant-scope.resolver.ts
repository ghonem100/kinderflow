/**
 * Scope from the user's role grants (KF-S1-IAM-003; RBAC §2.3; BR-15).
 *
 * The grants are cached under the permissions version the guard has just checked. A
 * role change moves the version, so an old copy is never used again.
 */
import { Injectable } from '@nestjs/common';
import type { PermissionCode } from '@kf/contracts';

import { ScopeResolver, type Principal } from '../../../shared-kernel/auth/principal.ts';
import type { RoleScope } from '../../../shared-kernel/auth/scope.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { scopesOf, type RoleGrant } from '../domain/session-policy.ts';
import { AccountRepository } from '../infrastructure/account.repository.ts';
import { RolePermissions } from '../infrastructure/role-permissions.ts';

const MAX_CACHED_USERS = 5_000;

@Injectable()
export class GrantScopeResolver extends ScopeResolver {
  private readonly cache = new Map<string, readonly RoleGrant[]>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly accounts: AccountRepository,
    private readonly permissions: RolePermissions,
  ) {
    super();
  }

  async scopes(principal: Principal, permission: PermissionCode): Promise<RoleScope[]> {
    // Break-glass gives the permission, not a role in this nursery.
    if (principal.breakGlassId) return [{ level: 'tenant', role: 'SUPER_ADMIN' }];
    const grants = await this.permissions.holding(await this.grantsOf(principal), permission);
    return grants.flatMap((grant) =>
      scopesOf([grant]).map((scope) => ({ ...scope, role: grant.role })),
    );
  }

  private async grantsOf(principal: Principal): Promise<readonly RoleGrant[]> {
    const key = `${principal.userId}:${principal.permissionsVersion}`;
    const cached = this.cache.get(key);
    if (cached) return cached;
    const account = await this.prisma.unitOfWork(principal.tenantId ?? null, () =>
      this.accounts.find(principal.userId),
    );
    // Read after the version was checked, so it may already be newer: do not keep it.
    if (!account || account.permissionsVersion !== principal.permissionsVersion)
      return account?.grants ?? [];
    if (this.cache.size >= MAX_CACHED_USERS) this.cache.delete(this.cache.keys().next().value!);
    this.cache.set(key, account.grants);
    return account.grants;
  }
}
