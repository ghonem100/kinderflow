/**
 * The account that a nursery, or the platform, starts with. Nobody in there can
 * invite it, so whoever calls this has already decided that it may exist.
 */
import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { AppError } from '../../../shared-kernel/errors/app-error.ts';
import { getTenantStore } from '../../../shared-kernel/tenancy/tenant-context.ts';
import { UserRepository } from '../infrastructure/user.repository.ts';
import { InvitationService, type IssuedInvitation } from './invitation.service.ts';
import { RoleGrants } from './role-grants.ts';

export interface FirstAccount {
  readonly email: string;
  readonly fullName: string;
  /** The database refuses SUPER_ADMIN in a nursery and OWNER outside one. */
  readonly role: 'OWNER' | 'SUPER_ADMIN';
}

@Injectable()
export class FirstAccounts {
  constructor(
    private readonly prisma: PrismaService,
    private readonly users: UserRepository,
    private readonly grants: RoleGrants,
    private readonly invitations: InvitationService,
  ) {}

  /** Inside a unit of work. The account with this address in there, if there is one. */
  async idOf(email: string): Promise<string | null> {
    return (await this.users.findByEmail(email.toLowerCase()))?.id ?? null;
  }

  /** Inside a unit of work. An invitation that was not accepted yet gets a new link. */
  async invite(account: FirstAccount): Promise<IssuedInvitation & { readonly userId: string }> {
    const email = account.email.toLowerCase();
    const existing = await this.users.findByEmail(email);
    if (existing) {
      const sameRole = existing.roles.some(({ role }) => role.code === account.role);
      if (existing.status !== 'INVITED' || !sameRole) throw new AppError('DUPLICATE_RESOURCE');
      return { userId: existing.id, ...(await this.invitations.issue(existing.id)) };
    }
    const { id: userId } = await this.prisma.client.user.create({
      data: {
        tenantId: getTenantStore()!.tenantId,
        email,
        fullName: account.fullName,
        status: 'INVITED',
      },
    });
    await this.grants.give(userId, { role: account.role, place: null });
    return { userId, ...(await this.invitations.issue(userId)) };
  }
}
