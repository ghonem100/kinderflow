/** What another member of this nursery may do, for what they are said to have done. */
import { Injectable } from '@nestjs/common';
import type { PermissionCode } from '@kf/contracts';

import { Access } from '../../../shared-kernel/auth/access.ts';
import { scopesOf } from '../domain/session-policy.ts';
import { AccountRepository } from '../infrastructure/account.repository.ts';
import { RolePermissions } from '../infrastructure/role-permissions.ts';

@Injectable()
export class StaffReach {
  constructor(
    private readonly accounts: AccountRepository,
    private readonly permissions: RolePermissions,
  ) {}

  /**
   * Inside a unit of work. An account that is locked for a while keeps its reach. Null when the nursery does not know this person.
   */
  async of(userId: string, permission: PermissionCode): Promise<Access | null> {
    const account = await this.accounts.find(userId);
    if (!account) return null;
    const grants = ['ACTIVE', 'LOCKED'].includes(account.status)
      ? await this.permissions.holding(account.grants, permission)
      : [];
    return new Access(
      grants.flatMap((grant) => scopesOf([grant]).map((scope) => ({ ...scope, role: grant.role }))),
      userId,
    );
  }
}
