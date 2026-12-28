import { Controller, Get, Req } from '@nestjs/common';
import { OPERATIONS, STAFF_ROLES, type components } from '@kf/contracts';
import type { Request } from 'express';

import { ApiContract, fromContract } from '../../../shared-kernel/auth/api-contract.decorator.ts';
import { accessOf } from '../../../shared-kernel/auth/principal.ts';
import { ROLE_SCOPE } from '../domain/session-policy.ts';
import { mayAssign } from '../domain/staff-policy.ts';
import { RolePermissions } from '../infrastructure/role-permissions.ts';

type RoleDescription = components['schemas']['RoleDescription'];

@Controller('roles')
export class RolesController {
  constructor(private readonly permissions: RolePermissions) {}

  @Get()
  @ApiContract(fromContract(OPERATIONS, 'roleList', { scope: 'tenant' }))
  async list(@Req() req: Request): Promise<{ data: RoleDescription[] }> {
    const { tenant } = accessOf(req);
    return {
      data: await Promise.all(
        STAFF_ROLES.map(async (role) => ({
          role,
          scope: ROLE_SCOPE[role] as RoleDescription['scope'],
          permissions: [...(await this.permissions.of([role]))].sort(),
          assignable: mayAssign(tenant, role),
        })),
      ),
    };
  }
}
