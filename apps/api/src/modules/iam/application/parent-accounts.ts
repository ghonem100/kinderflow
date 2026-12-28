/** The accounts of parents. Whoever admits a child invites its guardians (DISC-033). */
import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { AppError } from '../../../shared-kernel/errors/app-error.ts';
import { getTenantStore } from '../../../shared-kernel/tenancy/tenant-context.ts';
import { UserRepository } from '../infrastructure/user.repository.ts';
import { InvitationService, type IssuedInvitation } from './invitation.service.ts';
import { RoleGrants } from './role-grants.ts';

@Injectable()
export class ParentAccounts {
  constructor(
    private readonly prisma: PrismaService,
    private readonly users: UserRepository,
    private readonly grants: RoleGrants,
    private readonly invitations: InvitationService,
  ) {}

  /**
   * Inside a unit of work. `userId` is the account that the guardian has already: one
   * that was not accepted yet gets a new link, at the address given now.
   */
  async invite(guardian: {
    readonly userId: string | null;
    readonly email: string;
    readonly fullName: string;
  }): Promise<IssuedInvitation & { readonly userId: string }> {
    const email = guardian.email.toLowerCase();
    const holder = await this.users.findByEmail(email);
    if (holder && holder.id !== guardian.userId) throw new AppError('DUPLICATE_RESOURCE');
    const userId = guardian.userId ?? (await this.create(email, guardian.fullName));
    const { count } = await this.prisma.client.user.updateMany({
      where: { id: userId, status: 'INVITED' },
      data: { email, fullName: guardian.fullName },
    });
    if (count === 0) throw new AppError('STATE_TRANSITION_INVALID');
    return { userId, ...(await this.invitations.issue(userId)) };
  }

  private async create(email: string, fullName: string): Promise<string> {
    const { id } = await this.prisma.client.user.create({
      data: { tenantId: getTenantStore()!.tenantId, email, fullName, status: 'INVITED' },
    });
    await this.grants.give(id, { role: 'PARENT', place: null });
    return id;
  }
}
