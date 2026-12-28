/**
 * Forgotten passwords (KF-S1-AUTH-009; RBAC §1.1).
 *
 * The link is a signed token that names the user and the tenant, and the user's row
 * holds the hash of the one link that is outstanding. Using it clears the hash, so it
 * works once; asking again replaces it.
 */
import { createHash, randomBytes } from 'node:crypto';

import { Inject, Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';

import { AuditWriter } from '../../../shared-kernel/audit/audit-writer.ts';
import { APP_CONFIG, type AppConfig } from '../../../shared-kernel/config/config.schema.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { AppError } from '../../../shared-kernel/errors/app-error.ts';
import { Mailer, mailLocale } from '../../../shared-kernel/mail/mailer.ts';
import { tenantIsOpen } from '../domain/session-policy.ts';
import {
  AccountRepository,
  type Account,
  type SignInTarget,
} from '../infrastructure/account.repository.ts';
import { LoginAttempts } from '../infrastructure/login-attempts.ts';
import { asActor } from './as-actor.ts';
import { PasswordService } from './password.service.ts';
import { SessionService } from './session.service.ts';
import { TokenService } from './token.service.ts';

const LINK_SECONDS = 15 * 60;
/** One email a minute per account: more would only fill the mailbox. */
const COOLDOWN_SECONDS = 60;

const sha256 = (value: string): string => createHash('sha256').update(value).digest('hex');

@Injectable()
export class PasswordResetService {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly prisma: PrismaService,
    private readonly accounts: AccountRepository,
    private readonly attempts: LoginAttempts,
    private readonly tokens: TokenService,
    private readonly passwords: PasswordService,
    private readonly sessions: SessionService,
    private readonly audit: AuditWriter,
    private readonly mailer: Mailer,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(PasswordResetService.name);
  }

  /**
   * Returns before the address is even looked up, so the answer takes the same time
   * whether or not it has an account. An address with accounts at several nurseries
   * gets one email for each.
   */
  request(email: string): void {
    this.sendLinks(email.toLowerCase()).catch((err: unknown) =>
      this.logger.error({ err }, 'password reset request failed'),
    );
  }

  private async sendLinks(email: string): Promise<void> {
    for (const target of await this.accounts.withAddress(email)) await this.sendLink(target);
  }

  private async sendLink({ userId, tenantId }: SignInTarget): Promise<void> {
    const token = await this.tokens.issue(
      'reset',
      { sub: userId, tid: tenantId, nonce: randomBytes(16).toString('base64url') },
      LINK_SECONDS,
    );
    const now = Date.now();
    const account = await this.prisma.unitOfWork(tenantId, async (): Promise<Account | null> => {
      const found = await this.accounts.find(userId);
      if (!found || (found.tenant && !tenantIsOpen(found.tenant.status))) return null;
      const stored = await this.accounts.storeResetToken(userId, {
        hash: sha256(token),
        expiresAt: new Date(now + LINK_SECONDS * 1000),
        unlessIssuedAfter: new Date(now + (LINK_SECONDS - COOLDOWN_SECONDS) * 1000),
      });
      if (!stored) return null;
      await this.audit.write({ action: 'SEC-AUTH-005', entityType: 'users', entityId: userId });
      return found;
    });
    if (!account) return;
    this.mailer.send({
      template: 'password-reset',
      to: account.email,
      locale: mailLocale(account.locale),
      params: {
        name: account.fullName,
        nursery: account.tenant && { ar: account.tenant.nameAr, en: account.tenant.nameEn },
        // After the '#', so that no server or proxy ever logs it.
        link: `${this.config.web.origin}/reset-password#token=${token}`,
      },
    });
  }

  async complete(token: string, password: string): Promise<void> {
    const result = await this.tokens.verify('reset', token);
    if (!result.ok) throw new AppError('AUTH_RESET_TOKEN_INVALID');
    this.passwords.assertAcceptable(password);
    const { sub, tid } = result.claims;
    const passwordHash = await this.passwords.hash(password);

    const account = await asActor(sub, () =>
      this.prisma.unitOfWork(tid, async () => {
        const found = await this.accounts.find(sub);
        if (!found || !(await this.accounts.useResetToken(sub, sha256(token), passwordHash)))
          return null;
        await this.sessions.revokeUser(sub, 'PASSWORD_RESET');
        await this.audit.write({
          action: 'SEC-AUTH-005',
          entityType: 'users',
          entityId: sub,
          before: { password_hash: null },
          after: { password_hash: 'changed' },
        });
        return found;
      }),
    );
    if (!account) throw new AppError('AUTH_RESET_TOKEN_INVALID');

    // They proved who they are, so a lock left by the forgotten password goes too.
    await this.attempts.clear(account.email);
    this.mailer.send({
      template: 'password-changed',
      to: account.email,
      locale: mailLocale(account.locale),
      params: { name: account.fullName },
    });
  }
}
