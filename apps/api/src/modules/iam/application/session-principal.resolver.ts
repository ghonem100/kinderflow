/**
 * Access token to principal (RBAC §2.2 step 1): signature, then the session, then
 * the permissions version. Any doubt is a refusal.
 */
import { Injectable } from '@nestjs/common';
import type { Request } from 'express';

import { PrincipalResolver, type Principal } from '../../../shared-kernel/auth/principal.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { AppError } from '../../../shared-kernel/errors/app-error.ts';
import type { AccessClaims } from '../domain/token-claims.ts';
import { AccountRepository } from '../infrastructure/account.repository.ts';
import { RolePermissions } from '../infrastructure/role-permissions.ts';
import { SessionRegistry } from '../infrastructure/session-registry.ts';
import { TokenService } from './token.service.ts';

const BEARER = /^Bearer +(\S+)$/i;

@Injectable()
export class SessionPrincipalResolver extends PrincipalResolver {
  constructor(
    private readonly tokens: TokenService,
    private readonly registry: SessionRegistry,
    private readonly permissions: RolePermissions,
    private readonly accounts: AccountRepository,
    private readonly prisma: PrismaService,
  ) {
    super();
  }

  async resolve(req: Request): Promise<Principal | null> {
    const token = BEARER.exec(req.headers.authorization ?? '')?.[1];
    if (!token) return null;

    const result = await this.tokens.verify('access', token);
    if (!result.ok)
      throw new AppError(result.reason === 'expired' ? 'AUTH_TOKEN_EXPIRED' : 'AUTH_TOKEN_INVALID');
    const { claims } = result;

    const session = await this.registry.lookup(claims.tid, claims.jti, claims.sub);
    if (session.userId !== claims.sub) throw new AppError('AUTH_SESSION_REVOKED');
    // Stale roles: the client refreshes and gets a token that carries the new ones.
    if ((session.version ?? (await this.loadVersion(claims))) !== claims.ver)
      throw new AppError('AUTH_TOKEN_INVALID');

    return {
      userId: claims.sub,
      ...(claims.tid === null ? {} : { tenantId: claims.tid }),
      sessionId: claims.jti,
      permissionsVersion: claims.ver,
      roles: claims.rls,
      scopes: claims.scp,
      permissions: await this.permissions.of(claims.rls),
      ...(claims.rdo && { readOnly: true }),
    };
  }

  private async loadVersion({ tid, sub }: AccessClaims): Promise<number | undefined> {
    const account = await this.prisma.unitOfWork(tid, () => this.accounts.find(sub));
    if (account?.status !== 'ACTIVE') return undefined;
    await this.registry.cacheVersion(tid, sub, account.permissionsVersion);
    return account.permissionsVersion;
  }
}
