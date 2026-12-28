/**
 * Invitations (KF-S1-AUTH-008; RBAC §1.1).
 *
 * The link is a signed token that names the user and the tenant, and nothing else.
 * The role was stored when the invitation was made, so there is nothing in the link
 * to tamper with. The user's row holds the hash of the one link that works: accepting
 * clears it, and inviting again replaces it.
 */
import { createHash, randomBytes } from 'node:crypto';

import { Inject, Injectable } from '@nestjs/common';

import { AuditWriter } from '../../../shared-kernel/audit/audit-writer.ts';
import { APP_CONFIG, type AppConfig } from '../../../shared-kernel/config/config.schema.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { AppError } from '../../../shared-kernel/errors/app-error.ts';
import { Mailer, mailLocale } from '../../../shared-kernel/mail/mailer.ts';
import { getTenantStore } from '../../../shared-kernel/tenancy/tenant-context.ts';
import { tenantIsOpen } from '../domain/session-policy.ts';
import { AccountRepository } from '../infrastructure/account.repository.ts';
import { LoginAttempts } from '../infrastructure/login-attempts.ts';
import { asActor } from './as-actor.ts';
import { PasswordService } from './password.service.ts';
import { SessionService, type Device, type SessionTokens } from './session.service.ts';
import { TokenService } from './token.service.ts';

const LINK_SECONDS = 7 * 24 * 60 * 60;

const sha256 = (value: string): string => createHash('sha256').update(value).digest('hex');

export interface IssuedInvitation {
  readonly expiresAt: Date;
  /** Call it after the unit of work commits. Resolves to whether the email was queued. */
  readonly send: () => Promise<boolean>;
}

@Injectable()
export class InvitationService {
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
  ) {}

  /** Inside a unit of work, for a user in state INVITED. Replaces an earlier link. */
  async issue(userId: string): Promise<IssuedInvitation> {
    const token = await this.tokens.issue(
      'invite',
      {
        sub: userId,
        tid: getTenantStore()!.tenantId,
        nonce: randomBytes(16).toString('base64url'),
      },
      LINK_SECONDS,
    );
    const expiresAt = new Date(Date.now() + LINK_SECONDS * 1000);
    await this.prisma.client.user.update({
      where: { id: userId, status: 'INVITED' },
      data: { inviteTokenHash: sha256(token), inviteExpiresAt: expiresAt },
    });
    const account = (await this.accounts.find(userId))!;
    return {
      expiresAt,
      send: () =>
        this.mailer.send({
          template: 'invitation',
          to: account.email,
          locale: mailLocale(account.locale),
          params: {
            name: account.fullName,
            nursery: account.tenant && { ar: account.tenant.nameAr, en: account.tenant.nameEn },
            // After the '#', so that no server or proxy ever logs it.
            link: `${this.config.web.origin}/accept-invite#token=${token}`,
          },
        }),
    };
  }

  /** Sets the password, activates the account and signs in. */
  async accept(
    token: string,
    password: string,
    displayName: string | undefined,
    device: Device,
  ): Promise<SessionTokens> {
    // A used, replaced or forged link and one that ran out all get this answer.
    const refusal = new AppError('AUTH_INVITE_EXPIRED');
    const result = await this.tokens.verify('invite', token);
    if (!result.ok) throw refusal;
    this.passwords.assertAcceptable(password);
    const { sub, tid } = result.claims;
    const passwordHash = await this.passwords.hash(password);

    const { session, email } = await asActor(sub, () =>
      this.prisma.unitOfWork(tid, async () => {
        const now = new Date();
        const { count } = await this.prisma.client.user.updateMany({
          where: {
            id: sub,
            status: 'INVITED',
            deletedAt: null,
            inviteTokenHash: sha256(token),
            inviteExpiresAt: { gt: now },
          },
          data: {
            status: 'ACTIVE',
            passwordHash,
            passwordChangedAt: now,
            lastLoginAt: now,
            inviteTokenHash: null,
            inviteExpiresAt: null,
            ...(displayName ? { fullName: displayName } : {}),
          },
        });
        const account = count === 1 ? await this.accounts.find(sub) : null;
        if (!account) throw refusal;
        if (account.tenant && !tenantIsOpen(account.tenant.status))
          throw new AppError('TENANT_SUSPENDED');
        const opened = await this.sessions.open(account, device);
        await this.audit.write({
          action: 'USER-ACTIVATED',
          entityType: 'users',
          entityId: sub,
          before: { status: 'INVITED' },
          after: { status: 'ACTIVE' },
          recordValues: ['status'],
        });
        await this.audit.write({ action: 'SEC-AUTH-001', entityType: 'users', entityId: sub });
        return { session: opened, email: account.email };
      }),
    );
    // Guesses made at this address before the account had a password.
    await this.attempts.clear(email);
    return session;
  }
}
