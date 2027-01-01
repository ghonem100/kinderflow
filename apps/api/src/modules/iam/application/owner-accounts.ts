/**
 * The owners of a nursery, as far as the platform's staff help them: the invitation that did
 * not arrive, and the phone that is gone. Runs inside a unit of work of the nursery.
 */
import { Injectable } from '@nestjs/common';

import { Prisma } from '../../../generated/prisma/client.ts';
import { AuditWriter } from '../../../shared-kernel/audit/audit-writer.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { AppError } from '../../../shared-kernel/errors/app-error.ts';
import { AccountRepository } from '../infrastructure/account.repository.ts';
import { UserRepository } from '../infrastructure/user.repository.ts';
import { InvitationService, type IssuedInvitation } from './invitation.service.ts';
import { SecondFactorService } from './second-factor.service.ts';

const IS_OWNER = {
  deletedAt: null,
  roles: { some: { role: { code: 'OWNER' } } },
} satisfies Prisma.UserWhereInput;
const WITH_APP = {
  mfaEnrollments: { where: { verifiedAt: { not: null } }, select: { id: true } },
} satisfies Prisma.UserInclude;

export type OwnerAccount = Prisma.UserGetPayload<{ include: typeof WITH_APP }>;

@Injectable()
export class OwnerAccounts {
  constructor(
    private readonly prisma: PrismaService,
    private readonly users: UserRepository,
    private readonly accounts: AccountRepository,
    private readonly invitations: InvitationService,
    private readonly secondFactor: SecondFactorService,
    private readonly audit: AuditWriter,
  ) {}

  list(): Promise<OwnerAccount[]> {
    return this.prisma.client.user.findMany({
      where: IS_OWNER,
      include: WITH_APP,
      orderBy: { id: 'asc' },
    });
  }

  find(id: string): Promise<OwnerAccount | null> {
    return this.prisma.client.user.findFirst({ where: { ...IS_OWNER, id }, include: WITH_APP });
  }

  /**
   * A new link for the owner who was invited and never came, at this address. The account
   * stays the same one, so nobody can use the link that went to a wrong address.
   *
   * Only until an owner has chosen a password: later it would be a way to take a nursery over.
   */
  async inviteAgain(request: {
    readonly email: string;
    readonly fullName: string;
  }): Promise<IssuedInvitation & { readonly userId: string }> {
    await this.users.lockOwners();
    const owners = await this.list();
    const email = request.email.toLowerCase();
    const waiting =
      owners.find((owner) => owner.status === 'INVITED' && owner.email === email) ??
      owners.find(({ status }) => status === 'INVITED');
    if (!waiting || owners.some(({ passwordHash }) => passwordHash !== null))
      throw new AppError('STATE_TRANSITION_INVALID', {
        detail: 'An owner of this nursery has signed in. They invite the next one.',
      });
    await this.accounts.lock(waiting.id);
    const { count } = await this.prisma.client.user
      .updateMany({
        where: { id: waiting.id, status: 'INVITED' },
        data: { email, fullName: request.fullName, version: { increment: 1 } },
      })
      .catch((error: unknown) => {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')
          throw new AppError('DUPLICATE_RESOURCE', { cause: error });
        throw error;
      });
    // They accepted the invitation a moment ago.
    if (count === 0) throw new AppError('STATE_TRANSITION_INVALID');
    const invitation = await this.invitations.issue(waiting.id);
    await this.audit.write({
      action: 'USER-INVITED',
      entityType: 'users',
      entityId: waiting.id,
      before: { email: waiting.email },
      after: { email },
    });
    return { userId: waiting.id, ...invitation };
  }

  /** Returns the email to send after the unit of work commits. */
  async removeSecondFactor(id: string, reason: string): Promise<() => Promise<boolean>> {
    if (!(await this.find(id))) throw new AppError('RESOURCE_NOT_FOUND');
    const send = await this.secondFactor.remove(id, reason);
    if (!send) throw new AppError('STATE_TRANSITION_INVALID');
    return send;
  }
}
