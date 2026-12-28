/** Who is signed in (KF-S1-IAM-004). The console draws its navigation from this alone. */
import { Injectable } from '@nestjs/common';

import type { Principal } from '../../../shared-kernel/auth/principal.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { AppError } from '../../../shared-kernel/errors/app-error.ts';
import { AccountRepository, type Account } from '../infrastructure/account.repository.ts';

@Injectable()
export class MeService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accounts: AccountRepository,
  ) {}

  async me(principal: Principal): Promise<Account> {
    const account = await this.prisma.unitOfWork(principal.tenantId ?? null, () =>
      this.accounts.find(principal.userId),
    );
    if (!account) throw new AppError('AUTH_SESSION_REVOKED');
    return account;
  }
}
