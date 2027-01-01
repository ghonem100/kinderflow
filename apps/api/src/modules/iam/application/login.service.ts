/**
 * Email and password sign-in (KF-S1-AUTH-003; RBAC §1, §7).
 *
 * NOTHING HERE SAYS WHETHER AN ACCOUNT EXISTS. An unknown address, an address that
 * needs a nursery's slug and a wrong password give the same answer after the same
 * work: one password hash, one audit entry, the same count towards a lock. The
 * answers that do say something, a suspended nursery or a locked account, come only
 * after the right password.
 */
import { Injectable } from '@nestjs/common';

import { AuditWriter } from '../../../shared-kernel/audit/audit-writer.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { AppError } from '../../../shared-kernel/errors/app-error.ts';
import { Mailer, mailLocale } from '../../../shared-kernel/mail/mailer.ts';
import { entryOf } from '../domain/session-policy.ts';
import { AccountRepository, type SignInTarget } from '../infrastructure/account.repository.ts';
import { LoginAttempts } from '../infrastructure/login-attempts.ts';
import { asActor } from './as-actor.ts';
import { FailedSignIns } from './failed-sign-ins.ts';
import { PasswordService } from './password.service.ts';
import { SecondFactorService, type SignIn } from './second-factor.service.ts';
import type { Device } from './session.service.ts';

export interface Credentials {
  readonly email: string;
  readonly password: string;
  /** The nursery's slug. */
  readonly tenant?: string | undefined;
}

const locked = (seconds: number): AppError =>
  new AppError('AUTH_ACCOUNT_LOCKED', {
    detail: `Too many failed attempts. Try again in ${Math.ceil(seconds / 60)} minutes.`,
  });

@Injectable()
export class LoginService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accounts: AccountRepository,
    private readonly attempts: LoginAttempts,
    private readonly passwords: PasswordService,
    private readonly secondFactor: SecondFactorService,
    private readonly audit: AuditWriter,
    private readonly mailer: Mailer,
    private readonly failures: FailedSignIns,
  ) {}

  async login(credentials: Credentials, device: Device): Promise<SignIn> {
    const email = credentials.email.toLowerCase();
    const attempt = await this.attempts.begin(email);
    if (attempt.lockedFor > 0) {
      this.failures.report(device, 'locked');
      throw locked(attempt.lockedFor);
    }

    const target = await this.accounts.forSignIn(email, credentials.tenant ?? null);
    const hash = await this.prisma.unitOfWork(target?.tenantId ?? null, async () =>
      target ? this.accounts.passwordHash(target.userId) : null,
    );
    // Outside any transaction: this is the slow part.
    if (!(await this.passwords.verify(hash, credentials.password)) || !target || !hash) {
      this.failures.report(device, 'password');
      await this.recordFailure(target, attempt.locksFor);
      throw attempt.locksFor > 0
        ? locked(attempt.locksFor)
        : new AppError('AUTH_INVALID_CREDENTIALS');
    }

    const newHash = this.passwords.needsRehash(hash)
      ? await this.passwords.hash(credentials.password)
      : hash;
    const result = await asActor(target.userId, () =>
      this.prisma.unitOfWork(target.tenantId, () =>
        this.open(target.userId, { checked: hash, next: newHash }, device),
      ),
    );
    // The password was right, so the failures before it were the user's own.
    await this.attempts.clear(email);
    if (result instanceof AppError) throw result;
    return result;
  }

  /** The refusals are returned, so that their audit entry is committed. */
  private async open(
    userId: string,
    hash: { readonly checked: string; readonly next: string },
    device: Device,
  ): Promise<SignIn | AppError> {
    await this.accounts.enterTenant();
    const signedIn = await this.accounts.recordSignIn(userId, hash.checked, hash.next);
    const account = await this.accounts.find(userId);
    if (!signedIn || !account) {
      await this.writeEvent('SEC-AUTH-002', userId);
      return new AppError(
        account?.status === 'LOCKED' ? 'AUTH_ACCOUNT_LOCKED' : 'AUTH_INVALID_CREDENTIALS',
      );
    }
    if (entryOf(account, new Date()) === 'closed') {
      await this.writeEvent('SEC-AUTH-002', userId);
      return new AppError('TENANT_SUSPENDED');
    }
    return this.secondFactor.signIn(account, hash.next, device);
  }

  /** With no account the entry goes to the platform's own chain, without the address. */
  private async recordFailure(target: SignInTarget | null, locksFor: number): Promise<void> {
    const userId = target?.userId ?? null;
    const account = await this.prisma.unitOfWork(target?.tenantId ?? null, async () => {
      const found = locksFor > 0 && userId ? await this.accounts.find(userId) : null;
      await this.writeEvent('SEC-AUTH-002', userId);
      if (locksFor > 0) await this.writeEvent('SEC-AUTH-004', userId);
      return found;
    });
    if (account)
      this.mailer.send({
        template: 'account-locked',
        to: account.email,
        locale: mailLocale(account.locale),
        params: { name: account.fullName, minutes: Math.ceil(locksFor / 60) },
      });
  }

  private writeEvent(action: string, userId: string | null): Promise<void> {
    return this.audit.write({ action, entityType: 'users', entityId: userId });
  }
}
