/**
 * Sessions: open, rotate, revoke (KF-S1-AUTH-005/006; RBAC §1.1; SAD §5.1).
 *
 * A session IS a refresh-token family. PostgreSQL holds the family and is the
 * record; Redis lists the sessions whose access tokens may be used
 * (`SessionRegistry`).
 *
 * REDIS IS WRITTEN INSIDE THE TRANSACTION, after the family row is locked by its
 * update. A rotation and a revocation of one session therefore take turns, and a
 * rotation can never list a session again after it was revoked. If the commit then
 * fails, the worst case is a listed session that was valid anyway, or one more
 * refresh for a client.
 */
import { createHash, randomUUID } from 'node:crypto';

import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';

import { AuditWriter } from '../../../shared-kernel/audit/audit-writer.ts';
import type { Principal } from '../../../shared-kernel/auth/principal.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { AppError } from '../../../shared-kernel/errors/app-error.ts';
import { getTenantStore } from '../../../shared-kernel/tenancy/tenant-context.ts';
import {
  ACCESS_TOKEN_SECONDS,
  entryOf,
  ROTATION_GRACE_MS,
  scopesOf,
  sessionWindow,
} from '../domain/session-policy.ts';
import type { RefreshClaims } from '../domain/token-claims.ts';
import { AccountRepository, type Account } from '../infrastructure/account.repository.ts';
import { SessionRegistry } from '../infrastructure/session-registry.ts';
import { asActor } from './as-actor.ts';
import { TokenService } from './token.service.ts';

export type RevocationReason =
  | 'LOGOUT'
  | 'REVOKED'
  | 'TOKEN_REUSED'
  | 'PASSWORD_RESET'
  | 'USER_DEACTIVATED'
  | 'TENANT_SUSPENDED';

export interface Device {
  /** User-agent hash plus platform label (RBAC §1.1). */
  readonly fingerprint: string;
  readonly label: string;
  readonly ip: string | null;
}

export interface SessionTokens {
  readonly sessionId: string;
  readonly accessToken: string;
  readonly expiresIn: number;
  readonly refreshToken: string;
  readonly refreshExpiresAt: Date;
}

const sha256 = (value: string): string => createHash('sha256').update(value).digest('hex');
const secondsUntil = (date: Date, now: Date): number =>
  Math.floor((date.getTime() - now.getTime()) / 1000);

@Injectable()
export class SessionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tokens: TokenService,
    private readonly accounts: AccountRepository,
    private readonly registry: SessionRegistry,
    private readonly audit: AuditWriter,
    private readonly logger: PinoLogger,
  ) {}

  /**
   * Starts a session. Call it inside the unit of work that checked the credentials
   * and wrote to the user's row: that write is what makes a simultaneous
   * deactivation wait, and so see this session.
   */
  async open(account: Account, device: Device): Promise<SessionTokens> {
    const now = new Date();
    const window = sessionWindow({
      roles: account.grants.map(({ role }) => role),
      startedAt: now,
      now,
    });
    const claims = { sub: account.id, tid: account.tenantId, jti: randomUUID(), gen: 1 };
    const issued = await this.issue(account, claims, window.expiresAt, now);
    await this.prisma.client.refreshTokenFamily.create({
      data: {
        id: claims.jti,
        userId: account.id,
        currentTokenHash: sha256(issued.refreshToken),
        deviceFingerprint: device.fingerprint,
        deviceLabel: device.label,
        ip: device.ip,
        createdAt: now,
        rotatedAt: now,
        ...window,
      },
    });
    await this.registry.allow(account.tenantId, claims.jti, account.id);
    return issued;
  }

  /** `claims` come from a verified refresh token, and `token` is that token. */
  async rotate(token: string, claims: RefreshClaims): Promise<SessionTokens> {
    // The refusals that must also be recorded are returned, not thrown: a throw
    // inside the unit of work would roll the revocation back.
    const result = await asActor(claims.sub, () =>
      this.prisma.unitOfWork(claims.tid, () => this.tryRotate(token, claims)),
    );
    if (result instanceof AppError) throw result;
    return result;
  }

  private async tryRotate(token: string, claims: RefreshClaims): Promise<SessionTokens | AppError> {
    await this.accounts.enterTenant();
    const now = new Date();
    const families = this.prisma.client.refreshTokenFamily;
    const family = await families.findUnique({ where: { id: claims.jti } });
    if (!family || family.userId !== claims.sub) return new AppError('AUTH_TOKEN_INVALID');
    const account = await this.accounts.find(claims.sub);
    const isClosed = account !== null && entryOf(account, now) === 'closed';
    // Ended by the suspension: say so, as long as it lasts.
    if (family.revokedAt)
      return new AppError(
        isClosed && family.revokedReason === 'TENANT_SUSPENDED'
          ? 'TENANT_SUSPENDED'
          : 'AUTH_SESSION_REVOKED',
      );
    if (family.expiresAt <= now) return new AppError('AUTH_TOKEN_EXPIRED');
    if (account?.status !== 'ACTIVE') return new AppError('AUTH_SESSION_REVOKED');
    if (isClosed) return new AppError('TENANT_SUSPENDED');

    const window = sessionWindow({
      roles: account.grants.map(({ role }) => role),
      startedAt: family.createdAt,
      absoluteExpiresAt: family.absoluteExpiresAt,
      now,
    });
    if (window.expiresAt <= now) return new AppError('AUTH_TOKEN_EXPIRED');

    const next = { ...claims, gen: claims.gen + 1 };
    const issued = await this.issue(account, next, window.expiresAt, now);
    // Only the current token of a live family matches, so of two simultaneous
    // refreshes the second one finds nothing to update.
    const { count } = await families.updateMany({
      where: { id: family.id, currentTokenHash: sha256(token), revokedAt: null },
      data: {
        currentTokenHash: sha256(issued.refreshToken),
        generation: next.gen,
        rotatedAt: now,
        ...window,
      },
    });
    if (count === 0) return this.refuseOldToken(claims, now);

    await this.registry.allow(account.tenantId, family.id, account.id);
    await this.audit.write({
      action: 'SEC-TOKEN-001',
      entityType: 'refresh_token_families',
      entityId: family.id,
    });
    return issued;
  }

  /** The token is genuine and no longer current: a race, a revocation, or a theft. */
  private async refuseOldToken(claims: RefreshClaims, now: Date): Promise<AppError> {
    const family = await this.prisma.client.refreshTokenFamily.findUniqueOrThrow({
      where: { id: claims.jti },
    });
    if (family.revokedAt) return new AppError('AUTH_SESSION_REVOKED');
    // Two tabs refreshing at once. The other request won and set the new cookie, so
    // nothing is issued here: this one only has to try again. A thief replaying the
    // token inside the grace period gets nothing from it either.
    if (
      claims.gen === family.generation - 1 &&
      now.getTime() - family.rotatedAt.getTime() < ROTATION_GRACE_MS
    )
      return new AppError('VERSION_CONFLICT', {
        detail: 'Another request refreshed this session at the same moment. Try again.',
      });

    await this.revoke(family.id, 'TOKEN_REUSED');
    // On-call is alerted from this line (docs/09_Deployment/Alerts.md).
    this.logger.error(
      { security_event: 'SEC-TOKEN-002', severity: 'critical', session_id: family.id },
      'an old refresh token was used again; the session is over',
    );
    await this.audit.write({
      action: 'SEC-TOKEN-002',
      entityType: 'refresh_token_families',
      entityId: family.id,
    });
    return new AppError('AUTH_TOKEN_REUSED');
  }

  async logout({ tenantId, sessionId }: Principal): Promise<void> {
    await this.prisma.unitOfWork(tenantId ?? null, async () => {
      // Already ended by a request that ran at the same moment: nothing to record.
      if (!(await this.revoke(sessionId, 'LOGOUT'))) return;
      await this.audit.write({
        action: 'SEC-AUTH-003',
        entityType: 'refresh_token_families',
        entityId: sessionId,
      });
    });
  }

  // --- Revocation. Each runs in the caller's unit of work, with the change that
  // caused it, and the caller writes the audit entry. ---------------------------

  /** False when the session does not exist or has already ended. */
  async revoke(sessionId: string, reason: RevocationReason): Promise<boolean> {
    return (await this.revokeWhere({ id: sessionId }, reason)) > 0;
  }

  /** Returns how many sessions ended. */
  revokeUser(userId: string, reason: RevocationReason): Promise<number> {
    return this.revokeWhere({ userId }, reason);
  }

  /**
   * Every session of the tenant whose unit of work is open. Call it before the tenant is
   * closed in the same unit of work, or after: none is opened until that is over.
   */
  async revokeTenant(reason: RevocationReason): Promise<number> {
    await this.accounts.closeTenant();
    return this.revokeWhere({}, reason);
  }

  /** After any change to the user's roles: their access tokens stop working at once. */
  async permissionsChanged(userId: string): Promise<void> {
    const version = await this.accounts.bumpPermissionsVersion(userId);
    await this.registry.setVersion(this.currentTenant(), userId, version);
  }

  private async revokeWhere(
    where: { id?: string; userId?: string },
    reason: RevocationReason,
  ): Promise<number> {
    const ended = await this.prisma.client.refreshTokenFamily.updateManyAndReturn({
      where: { ...where, revokedAt: null },
      data: { revokedAt: new Date(), revokedReason: reason },
      select: { id: true },
    });
    await this.registry.remove(
      this.currentTenant(),
      ended.map(({ id }) => id),
    );
    return ended.length;
  }

  private currentTenant(): string | null {
    const store = getTenantStore();
    if (!store) throw new Error('Sessions are revoked inside a unit of work (ADR-010).');
    return store.tenantId;
  }

  private async issue(
    account: Account,
    refresh: RefreshClaims,
    refreshExpiresAt: Date,
    now: Date,
  ): Promise<SessionTokens> {
    const refreshSeconds = secondsUntil(refreshExpiresAt, now);
    // An access token must not outlive its session's cap.
    const expiresIn = Math.max(1, Math.min(ACCESS_TOKEN_SECONDS, refreshSeconds));
    const [accessToken, refreshToken] = await Promise.all([
      this.tokens.issue(
        'access',
        {
          sub: account.id,
          tid: account.tenantId,
          rls: [...new Set(account.grants.map(({ role }) => role))],
          scp: scopesOf(account.grants),
          jti: refresh.jti,
          ver: account.permissionsVersion,
          ...(entryOf(account, now) === 'read_only' && { rdo: true as const }),
        },
        expiresIn,
      ),
      this.tokens.issue('refresh', refresh, Math.max(1, refreshSeconds)),
    ]);
    return { sessionId: refresh.jti, accessToken, expiresIn, refreshToken, refreshExpiresAt };
  }
}
