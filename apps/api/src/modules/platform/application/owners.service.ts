/** Helping an owner who cannot get in, from the platform console (docs/10_Support/cs-guide.md). */
import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { AppError } from '../../../shared-kernel/errors/app-error.ts';
import { OwnerAccounts, type OwnerAccount } from '../../iam/index.ts';
import { TenantRegistry } from '../../tenancy/index.ts';

const OPEN: readonly string[] = ['PROVISIONING', 'ACTIVE', 'PAST_DUE'];

@Injectable()
export class OwnersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly registry: TenantRegistry,
    private readonly owners: OwnerAccounts,
  ) {}

  list(tenantId: string): Promise<OwnerAccount[]> {
    return this.prisma.unitOfWork(tenantId, async () => {
      await this.tenant(tenantId);
      return this.owners.list();
    });
  }

  async invite(
    tenantId: string,
    request: { readonly email: string; readonly display_name: string },
  ): Promise<OwnerAccount> {
    const { owner, send } = await this.prisma.unitOfWork(tenantId, async () => {
      const { status } = await this.tenant(tenantId);
      // Nobody could accept it.
      if (!OPEN.includes(status)) throw new AppError('STATE_TRANSITION_INVALID');
      const invited = await this.owners.inviteAgain({
        email: request.email,
        fullName: request.display_name,
      });
      return { owner: await this.owners.find(invited.userId), send: invited.send };
    });
    void send();
    return owner!;
  }

  async resetSecondFactor(tenantId: string, id: string, reason: string): Promise<OwnerAccount> {
    const { owner, send } = await this.prisma.unitOfWork(tenantId, async () => {
      await this.tenant(tenantId);
      const tell = await this.owners.removeSecondFactor(id, reason);
      return { owner: await this.owners.find(id), send: tell };
    });
    void send();
    return owner!;
  }

  private async tenant(id: string) {
    const tenant = await this.registry.find(id);
    if (!tenant) throw new AppError('RESOURCE_NOT_FOUND');
    return tenant;
  }
}
