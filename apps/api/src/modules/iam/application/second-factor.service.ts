/**
 * The second factor of a sign-in (RBAC §1.1, SEC-AUTH-006; DISC-051).
 *
 * After the right password an account that needs one gets no session but a CHALLENGE: a
 * token that is good for ten minutes, and here only. With it the person sets up an
 * authenticator app, the first time, or gives a code. The code opens the session.
 *
 * Whoever knows the password can set up the app of an account that has none. An invited
 * account is therefore led straight here when it is activated, and the owner of the account
 * gets an email whenever an app is set up or removed.
 */
import { createHash } from 'node:crypto';

import { Injectable } from '@nestjs/common';

import { AuditWriter } from '../../../shared-kernel/audit/audit-writer.ts';
import { FieldCipher } from '../../../shared-kernel/crypto/field-cipher.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { AppError } from '../../../shared-kernel/errors/app-error.ts';
import { Mailer, mailLocale } from '../../../shared-kernel/mail/mailer.ts';
import { entryOf, needsSecondFactor } from '../domain/session-policy.ts';
import type { MfaClaims } from '../domain/token-claims.ts';
import {
  compactCode,
  newRecoveryCodes,
  newSecret,
  otpauthUrl,
  recoveryHash,
  stepOf,
} from '../domain/totp.ts';
import { AccountRepository, type Account } from '../infrastructure/account.repository.ts';
import { LoginAttempts } from '../infrastructure/login-attempts.ts';
import { asActor } from './as-actor.ts';
import { FailedSignIns } from './failed-sign-ins.ts';
import { SessionService, type Device, type SessionTokens } from './session.service.ts';
import { TokenService } from './token.service.ts';

const CHALLENGE_SECONDS = 10 * 60;
const SECRET = 'mfa_enrollments.secret';

export interface MfaChallenge {
  readonly mfaToken: string;
  readonly step: 'enroll' | 'verify';
  readonly expiresIn: number;
}

/** What a right password leads to. */
export type SignIn = SessionTokens | MfaChallenge;

export interface VerifiedSignIn {
  readonly session: SessionTokens;
  /** Only when this code put the authenticator app in use. */
  readonly recoveryCodes: readonly string[] | null;
}

/** Ties a challenge to the password it was given for: a new password ends it. */
const fingerprint = (passwordHash: string): string =>
  createHash('sha256').update(passwordHash).digest('base64url');

@Injectable()
export class SecondFactorService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accounts: AccountRepository,
    private readonly attempts: LoginAttempts,
    private readonly tokens: TokenService,
    private readonly sessions: SessionService,
    private readonly cipher: FieldCipher,
    private readonly audit: AuditWriter,
    private readonly mailer: Mailer,
    private readonly failures: FailedSignIns,
  ) {}

  /**
   * The only way from a password to a session. Inside the unit of work that checked or set
   * the password and wrote to the user's row, as `SessionService.open` asks.
   */
  async signIn(account: Account, passwordHash: string, device: Device): Promise<SignIn> {
    if (needsSecondFactor(account.grants)) return this.challenge(account, passwordHash);
    const session = await this.sessions.open(account, device);
    await this.writeEvent('SEC-AUTH-001', account.id);
    return session;
  }

  private async challenge(account: Account, passwordHash: string): Promise<MfaChallenge> {
    const enrollment = await this.enrollment(account.id);
    return {
      mfaToken: await this.tokens.issue(
        'mfa',
        { sub: account.id, tid: account.tenantId, pwd: fingerprint(passwordHash) },
        CHALLENGE_SECONDS,
      ),
      step: enrollment?.verifiedAt ? 'verify' : 'enroll',
      expiresIn: CHALLENGE_SECONDS,
    };
  }

  /**
   * A new secret each time. Showing the one that waits again would let somebody with the
   * password learn it first and keep it after the owner has put it in use.
   */
  async enroll(mfaToken: string): Promise<{ secret: string; otpauthUrl: string }> {
    const claims = await this.read(mfaToken);
    return asActor(claims.sub, () =>
      this.prisma.unitOfWork(claims.tid, async () => {
        const { account } = await this.enter(claims);
        const existing = await this.enrollment(account.id);
        if (existing?.verifiedAt) throw new AppError('MFA_REQUIRED');
        const secret = newSecret();
        const pending = {
          secretCiphertext: this.cipher.encrypt(SECRET, secret),
          lastUsedStep: null,
        };
        await this.prisma.client.mfaEnrollment.upsert({
          where: { userId_type: { userId: account.id, type: 'TOTP' } },
          create: { tenantId: account.tenantId, userId: account.id, type: 'TOTP', ...pending },
          update: pending,
        });
        return { secret, otpauthUrl: otpauthUrl(secret, account.email) };
      }),
    );
  }

  /** Counts towards a lock of its own, so that wrong codes cannot be tried without end. */
  async verify(mfaToken: string, typed: string, device: Device): Promise<VerifiedSignIn> {
    const claims = await this.read(mfaToken);
    const counter = `mfa|${claims.sub}`;
    const attempt = await this.attempts.begin(counter);
    if (attempt.lockedFor > 0) {
      this.failures.report(device, 'locked');
      throw lockedOut(attempt.lockedFor);
    }

    // The refusals are returned, so that their audit entry is committed.
    const { account, result } = await asActor(claims.sub, () =>
      this.prisma.unitOfWork(claims.tid, async () => {
        const entered = await this.enter(claims);
        const accepted = await this.accept(entered.account, typed);
        if (accepted === 'wrong') {
          this.failures.report(device, 'code');
          await this.writeEvent('SEC-AUTH-002', claims.sub);
          if (attempt.locksFor > 0) await this.writeEvent('SEC-AUTH-004', claims.sub);
          return {
            account: entered.account,
            result:
              attempt.locksFor > 0
                ? lockedOut(attempt.locksFor)
                : new AppError('AUTH_MFA_CODE_INVALID'),
          };
        }
        await this.accounts.recordSignIn(claims.sub, entered.hash, entered.hash);
        const session = await this.sessions.open(entered.account, device);
        await this.writeEvent('SEC-AUTH-001', claims.sub);
        return { account: entered.account, result: { session, recoveryCodes: accepted } };
      }),
    );
    if (result instanceof AppError) {
      if (attempt.locksFor > 0)
        this.mailer.send({
          template: 'account-locked',
          to: account.email,
          locale: mailLocale(account.locale),
          params: { name: account.fullName, minutes: Math.ceil(attempt.locksFor / 60) },
        });
      throw result;
    }
    await this.attempts.clear(counter);
    if (result.recoveryCodes) this.tell(account, 'added');
    return result;
  }

  /**
   * For a phone that is gone: by the operator's command (`reset-second-factor.ts`), and for an
   * owner from the platform console, with the reason. Ends every session. Returns the email to send after the unit of work commits, or null when
   * the account has no app.
   */
  async remove(userId: string, reason?: string): Promise<(() => Promise<boolean>) | null> {
    const account = await this.accounts.find(userId);
    const { count } = await this.prisma.client.mfaEnrollment.deleteMany({ where: { userId } });
    if (!account || count === 0) return null;
    await this.sessions.revokeUser(userId, 'REVOKED');
    await this.audit.write({
      action: 'SEC-AUTH-006',
      entityType: 'users',
      entityId: userId,
      before: { authenticator_app: true },
      after: { authenticator_app: false, ...(reason && { reason }) },
      recordValues: ['authenticator_app', 'reason'],
    });
    // Whoever comes next with the password starts without the wrong codes of before.
    await this.attempts.clear(`mfa|${userId}`);
    return () => this.tell(account, 'removed');
  }

  private async read(mfaToken: string): Promise<MfaClaims> {
    const result = await this.tokens.verify('mfa', mfaToken);
    if (result.ok) return result.claims;
    throw new AppError(result.reason === 'expired' ? 'AUTH_TOKEN_EXPIRED' : 'AUTH_TOKEN_INVALID');
  }

  /** The account of a challenge, if it may still come in. Its attempts take turns from here. */
  private async enter(claims: MfaClaims): Promise<{ account: Account; hash: string }> {
    await this.accounts.enterTenant();
    await this.accounts.lock(claims.sub);
    const hash = await this.accounts.passwordHash(claims.sub);
    const account = await this.accounts.find(claims.sub);
    if (!hash || fingerprint(hash) !== claims.pwd || account?.status !== 'ACTIVE')
      throw new AppError('AUTH_TOKEN_INVALID');
    if (entryOf(account, new Date()) === 'closed') throw new AppError('TENANT_SUSPENDED');
    return { account, hash };
  }

  /** Uses the code up. Returns the recovery codes when it was the first one of the app. */
  private async accept(account: Account, typed: string): Promise<'wrong' | string[] | null> {
    const enrollment = await this.enrollment(account.id);
    if (!enrollment) return 'wrong';
    const where = { id: enrollment.id };
    const code = compactCode(typed);
    const step = stepOf(this.cipher.decrypt(SECRET, enrollment.secretCiphertext), code, {
      now: new Date(),
      lastUsed: enrollment.lastUsedStep,
    });

    if (step !== null && enrollment.verifiedAt) {
      await this.prisma.client.mfaEnrollment.update({ where, data: { lastUsedStep: step } });
      return null;
    }
    if (step !== null) {
      const codes = newRecoveryCodes();
      await this.prisma.client.mfaEnrollment.update({
        where,
        data: {
          lastUsedStep: step,
          verifiedAt: new Date(),
          recoveryCodeHashes: codes.map(recoveryHash),
        },
      });
      await this.audit.write({
        action: 'SEC-AUTH-006',
        entityType: 'users',
        entityId: account.id,
        before: { authenticator_app: false },
        after: { authenticator_app: true },
        recordValues: ['authenticator_app'],
      });
      return codes;
    }

    const used = recoveryHash(code);
    const left = enrollment.recoveryCodeHashes.filter((hash) => hash !== used);
    if (left.length === enrollment.recoveryCodeHashes.length) return 'wrong';
    await this.prisma.client.mfaEnrollment.update({ where, data: { recoveryCodeHashes: left } });
    return null;
  }

  private enrollment(userId: string) {
    return this.prisma.client.mfaEnrollment.findFirst({ where: { userId, type: 'TOTP' } });
  }

  private tell(account: Account, change: 'added' | 'removed'): Promise<boolean> {
    return this.mailer.send({
      template: 'second-factor-changed',
      to: account.email,
      locale: mailLocale(account.locale),
      params: { name: account.fullName, change },
    });
  }

  private writeEvent(action: string, userId: string): Promise<void> {
    return this.audit.write({ action, entityType: 'users', entityId: userId });
  }
}

const lockedOut = (seconds: number): AppError =>
  new AppError('AUTH_ACCOUNT_LOCKED', {
    detail: `Too many wrong codes. Try again in ${Math.ceil(seconds / 60)} minutes.`,
  });
