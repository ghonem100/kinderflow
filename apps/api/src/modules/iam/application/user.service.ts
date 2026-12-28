/** Staff accounts (KF-S1-IAM-005, KF-S1-IAM-006, KF-S1-AUTH-007; RBAC §3 "Users"). */
import { Injectable } from '@nestjs/common';
import type { UserStatus } from '@kf/contracts';

import { Prisma } from '../../../generated/prisma/client.ts';
import type { RefreshTokenFamily } from '../../../generated/prisma/client.ts';
import { AuditWriter } from '../../../shared-kernel/audit/audit-writer.ts';
import { Access } from '../../../shared-kernel/auth/access.ts';
import type { Principal } from '../../../shared-kernel/auth/principal.ts';
import { CrossTenantTripwire } from '../../../shared-kernel/auth/tripwire.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { AppError } from '../../../shared-kernel/errors/app-error.ts';
import type { Keyset } from '../../../shared-kernel/http/pagination.ts';
import { manages, reaches } from '../domain/staff-policy.ts';
import { placedGrants, UserRepository, type UserRow } from '../infrastructure/user.repository.ts';
import { GrantScopeResolver } from './grant-scope.resolver.ts';
import { InvitationService } from './invitation.service.ts';
import { RoleGrants, type GrantRequest } from './role-grants.ts';
import { SessionService } from './session.service.ts';

export interface InviteRequest extends GrantRequest {
  readonly email: string;
  readonly display_name: string;
  readonly locale?: string;
}

export interface ProfileChanges {
  readonly display_name?: string;
  readonly phone?: string | null;
  readonly locale?: string | null;
}

export type OpenSession = RefreshTokenFamily & { readonly current: boolean };

@Injectable()
export class UserService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly users: UserRepository,
    private readonly scopes: GrantScopeResolver,
    private readonly grants: RoleGrants,
    private readonly invitations: InvitationService,
    private readonly sessions: SessionService,
    private readonly tripwire: CrossTenantTripwire,
    private readonly audit: AuditWriter,
  ) {}

  async list(
    caller: Principal,
    status: UserStatus | undefined,
    keyset: Keyset,
  ): Promise<UserRow[]> {
    const reach = await this.reachOf(caller);
    return this.inTenant(caller, () => this.users.listStaff(reach, caller.userId, status, keyset));
  }

  async get(caller: Principal, id: string): Promise<UserRow> {
    const reach = await this.reachOf(caller);
    return this.inTenant(caller, () => this.visible(caller, reach, id));
  }

  async invite(caller: Principal, access: Access, request: InviteRequest): Promise<UserRow> {
    const email = request.email.toLowerCase();
    const { user, send } = await this.inTenant(caller, async () => {
      const grant = await this.grants.check(access, request);
      const existing = await this.users.findByEmail(email);
      let id: string;
      if (existing) {
        // Only an invitation that is still open may be made again, and only by
        // someone who manages the person: this replaces their role.
        if (existing.status !== 'INVITED' || !manages(access, placedGrants(existing)))
          throw new AppError('DUPLICATE_RESOURCE');
        id = existing.id;
        for (const role of existing.roles) await this.grants.take(id, role);
        await this.prisma.client.user.update({
          where: { id },
          data: {
            fullName: request.display_name,
            ...(request.locale && { locale: request.locale }),
          },
        });
      } else {
        const created = await this.prisma.client.user.create({
          data: {
            tenantId: caller.tenantId!,
            email,
            fullName: request.display_name,
            locale: request.locale ?? null,
            status: 'INVITED',
          },
        });
        id = created.id;
      }
      await this.grants.give(id, grant);
      const invitation = await this.invitations.issue(id);
      const invited = await this.reread(id);
      await this.audit.write({
        action: 'USER-INVITED',
        entityType: 'users',
        entityId: id,
        branchId: grant.place?.branchId ?? null,
      });
      return { user: invited, send: invitation.send };
    }).catch(onDuplicate);
    send();
    return user;
  }

  /** Everyone may change their own name, if they may change a profile at all. */
  update(
    caller: Principal,
    access: Access,
    id: string,
    version: number,
    changes: ProfileChanges,
  ): Promise<UserRow> {
    return this.inTenant(caller, async () => {
      const before =
        id === caller.userId
          ? await this.visible(caller, access, id)
          : await this.managed(caller, access, id);
      if (before.version !== version) throw new AppError('VERSION_CONFLICT');
      const data: Prisma.UserUncheckedUpdateManyInput = {
        ...(changes.display_name !== undefined && { fullName: changes.display_name }),
        ...(changes.phone !== undefined && { phone: changes.phone, phoneVerifiedAt: null }),
        ...(changes.locale !== undefined && { locale: changes.locale }),
      };
      if (Object.keys(data).length === 0) return before;
      const { count } = await this.prisma.client.user.updateMany({
        where: { id, version },
        data: { ...data, version: { increment: 1 } },
      });
      if (count !== 1) throw new AppError('VERSION_CONFLICT');
      const after = await this.reread(id);
      const auditable = ({ fullName, phone, locale, version: v }: UserRow) => ({
        full_name: fullName,
        phone,
        locale,
        version: v,
      });
      await this.audit.write({
        action: 'USER-UPDATED',
        entityType: 'users',
        entityId: id,
        before: auditable(before),
        after: auditable(after),
        recordValues: ['locale', 'version'],
      });
      return after;
    });
  }

  /** The sessions end in the same transaction, so the next request is refused. */
  deactivate(caller: Principal, access: Access, id: string): Promise<UserRow> {
    return this.inTenant(caller, async () => {
      const user = await this.managed(caller, access, id);
      if (user.status === 'DEACTIVATED') return user;
      await this.keepAnOwner(user);
      await this.setStatus(user, 'DEACTIVATED', 'USER-DEACTIVATED');
      if ((await this.sessions.revokeUser(id, 'USER_DEACTIVATED')) > 0)
        await this.audit.write({ action: 'SEC-SESS-001', entityType: 'users', entityId: id });
      return this.reread(id);
    });
  }

  reactivate(caller: Principal, access: Access, id: string): Promise<UserRow> {
    return this.inTenant(caller, async () => {
      const user = await this.managed(caller, access, id);
      if (user.status !== 'DEACTIVATED') return user;
      const status = user.passwordHash === null ? 'INVITED' : 'ACTIVE';
      await this.setStatus(user, status, 'USER-REACTIVATED');
      return this.reread(id);
    });
  }

  giveRole(
    caller: Principal,
    access: Access,
    userId: string,
    request: GrantRequest,
  ): Promise<UserRow['roles'][number]> {
    return this.inTenant(caller, async () => {
      await this.managed(caller, access, userId);
      const grant = await this.grants.check(access, request);
      const id = await this.grants.give(userId, grant);
      await this.sessions.permissionsChanged(userId);
      return (await this.reread(userId)).roles.find((role) => role.id === id)!;
    }).catch(onDuplicate);
  }

  takeRole(caller: Principal, access: Access, userId: string, assignmentId: string): Promise<void> {
    return this.inTenant(caller, async () => {
      const user = await this.managed(caller, access, userId);
      const assignment = user.roles.find(({ id }) => id === assignmentId);
      if (!assignment) throw await this.tripwire.notFound('user_roles', assignmentId);
      if (assignment.role.code === 'OWNER') await this.keepAnOwner(user);
      await this.grants.take(userId, assignment);
      await this.sessions.permissionsChanged(userId);
    });
  }

  async openSessions(caller: Principal, userId: string): Promise<OpenSession[]> {
    return this.withSessionsOf(caller, userId, async () => {
      const families = await this.prisma.client.refreshTokenFamily.findMany({
        where: { userId, revokedAt: null, expiresAt: { gt: new Date() } },
        orderBy: { id: 'desc' },
        take: 100,
      });
      return families
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
        .map((family) => ({ ...family, current: family.id === caller.sessionId }));
    });
  }

  endSession(caller: Principal, userId: string, sessionId: string): Promise<void> {
    return this.withSessionsOf(caller, userId, async () => {
      const family = await this.prisma.client.refreshTokenFamily.findFirst({
        where: { id: sessionId, userId },
      });
      if (!family) throw await this.tripwire.notFound('refresh_token_families', sessionId);
      if (await this.sessions.revoke(sessionId, 'REVOKED'))
        await this.audit.write({
          action: 'SEC-SESS-001',
          entityType: 'refresh_token_families',
          entityId: sessionId,
        });
    });
  }

  /** Works for platform staff too, on themselves. */
  private async withSessionsOf<T>(
    caller: Principal,
    userId: string,
    fn: () => Promise<T>,
  ): Promise<T> {
    const reach = await this.reachOf(caller);
    return this.inTenant(caller, async () => {
      if (userId !== caller.userId) await this.managed(caller, reach, userId, 'hidden');
      return fn();
    });
  }

  /**
   * Whom the caller manages. RBAC §3 gives `user:read` to every role, and to all but
   * owners and branch managers for themselves only. Those two are also the ones with
   * `user:update`, so its scope is the reach.
   */
  private async reachOf(caller: Principal): Promise<Access> {
    return new Access(await this.scopes.scopes(caller, 'user:update'), caller.userId);
  }

  private async visible(caller: Principal, reach: Access, id: string): Promise<UserRow> {
    const user = await this.users.find(id);
    if (!user || (id !== caller.userId && !reaches(reach, placedGrants(user))))
      throw await this.tripwire.notFound('users', id);
    return user;
  }

  /** `hidden`: a colleague whom the caller may only see is a 404 as well. */
  private async managed(
    caller: Principal,
    reach: Access,
    id: string,
    otherwise: 'refused' | 'hidden' = 'refused',
  ): Promise<UserRow> {
    const user = await this.visible(caller, reach, id);
    if (!manages(reach, placedGrants(user)))
      throw new AppError(otherwise === 'hidden' ? 'RESOURCE_NOT_FOUND' : 'PERMISSION_DENIED');
    return user;
  }

  private async keepAnOwner(user: UserRow): Promise<void> {
    if (user.status !== 'ACTIVE' || !user.roles.some(({ role }) => role.code === 'OWNER')) return;
    await this.users.lockOwners();
    if ((await this.users.otherActiveOwners(user.id)) === 0)
      throw new AppError('STATE_TRANSITION_INVALID', {
        detail: 'A nursery keeps at least one active owner.',
      });
  }

  private async setStatus(user: UserRow, status: UserStatus, action: string): Promise<void> {
    await this.prisma.client.user.update({
      where: { id: user.id },
      data: {
        status,
        version: { increment: 1 },
        // An outstanding link must not work after the account was closed.
        inviteTokenHash: null,
        inviteExpiresAt: null,
        resetTokenHash: null,
        resetExpiresAt: null,
      },
    });
    await this.audit.write({
      action,
      entityType: 'users',
      entityId: user.id,
      before: { status: user.status },
      after: { status },
      recordValues: ['status'],
    });
  }

  private async reread(id: string): Promise<UserRow> {
    return (await this.users.find(id))!;
  }

  private inTenant<T>(caller: Principal, fn: () => Promise<T>): Promise<T> {
    return this.prisma.unitOfWork(caller.tenantId ?? null, fn);
  }
}

/** Two requests at the same moment: the second meets the unique index. */
function onDuplicate(error: unknown): never {
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')
    throw new AppError('DUPLICATE_RESOURCE');
  throw error;
}
