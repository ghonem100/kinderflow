/**
 * Opening and closing a nursery to a member of the platform's staff (KF-S7-PLAT-002; BR-17;
 * SEC-PLAT-001). What an open grant lets through is in `shared-kernel/auth/break-glass.ts`.
 *
 * Opening and closing are entries in the log of the nursery, in the transaction that does it.
 * The entry of the opening says when it ends by itself, so nothing is written at that moment.
 */
import { Injectable } from '@nestjs/common';

import type { BreakGlassGrant } from '../../../generated/prisma/client.ts';
import { AuditWriter } from '../../../shared-kernel/audit/audit-writer.ts';
import type { Principal } from '../../../shared-kernel/auth/principal.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { rawSql } from '../../../shared-kernel/database/raw.ts';
import { AppError } from '../../../shared-kernel/errors/app-error.ts';
import type { Keyset } from '../../../shared-kernel/http/pagination.ts';
import { Outbox } from '../../../shared-kernel/outbox/outbox.ts';
import { TenantRegistry } from '../../tenancy/index.ts';
import type { GrantStatus } from '../domain/grant.ts';

export interface GrantRequest {
  readonly tenant_id: string;
  readonly reason: string;
  readonly duration_minutes: number;
}
export interface GrantFilter {
  readonly tenantId?: string | undefined;
  readonly status?: GrantStatus | undefined;
}
/** As the platform sees it, with names. */
export interface PlatformGrant {
  readonly id: string;
  readonly tenantId: string;
  readonly nameAr: string;
  readonly nameEn: string;
  readonly requestedBy: string;
  readonly requesterName: string;
  readonly reason: string;
  readonly startsAt: Date;
  readonly expiresAt: Date;
  readonly closedAt: Date | null;
}

@Injectable()
export class BreakGlassService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly registry: TenantRegistry,
    private readonly outbox: Outbox,
    private readonly audit: AuditWriter,
  ) {}

  async open(staffId: string, request: GrantRequest): Promise<PlatformGrant> {
    const { tenant_id: tenantId, reason, duration_minutes: minutes } = request;
    // The registry says that it exists, before a context is opened for it.
    const tenant = await this.prisma.unitOfWork(null, () => this.registry.find(tenantId));
    if (!tenant || tenant.status === 'DELETED') throw new AppError('RESOURCE_NOT_FOUND');
    const id = await this.prisma.unitOfWork(tenantId, async () => {
      const db = this.prisma.client;
      // Two requests at once would both find none.
      await rawSql().$executeRaw`
        SELECT pg_advisory_xact_lock(hashtextextended(
          'kf:break-glass:' || ${tenantId}::text || ${staffId}::text, 0))`;
      const now = new Date();
      const running = await db.breakGlassGrant.count({
        where: { requestedBy: staffId, closedAt: null, expiresAt: { gt: now } },
      });
      if (running > 0)
        throw new AppError('DUPLICATE_RESOURCE', {
          detail: 'You already have an open grant for this nursery.',
        });
      const expiresAt = new Date(now.getTime() + minutes * 60_000);
      const grant = await db.breakGlassGrant.create({
        data: { tenantId, requestedBy: staffId, reason, startsAt: now, expiresAt },
      });
      // The worker tells the owners, in the app and by email.
      await this.outbox.publish('BreakGlassAccessed', {
        grant_id: grant.id,
        expires_at: expiresAt.toISOString(),
      });
      await this.record(grant, 'opened');
      return grant.id;
    });
    return this.get(id);
  }

  /** One that is over stays as it is. */
  async close(staffId: string, id: string): Promise<PlatformGrant> {
    const grant = await this.get(id);
    if (grant.requestedBy !== staffId) throw new AppError('SCOPE_DENIED');
    await this.prisma.unitOfWork(grant.tenantId, async () => {
      const db = this.prisma.client;
      const now = new Date();
      const { count } = await db.breakGlassGrant.updateMany({
        where: { id, closedAt: null, expiresAt: { gt: now } },
        data: { closedAt: now },
      });
      if (count === 0) return;
      await this.record(await db.breakGlassGrant.findFirstOrThrow({ where: { id } }), 'closed');
    });
    return this.get(id);
  }

  async get(id: string): Promise<PlatformGrant> {
    const [grant] = await this.read({ id }, { after: null, take: 1 });
    if (!grant) throw new AppError('RESOURCE_NOT_FOUND');
    return grant;
  }

  /** Newest first. */
  list(filter: GrantFilter, keyset: Keyset): Promise<PlatformGrant[]> {
    return this.read(filter, keyset);
  }

  /** What the owner of a nursery sees. In the context of the nursery. */
  history(tenantId: string, { after, take }: Keyset): Promise<BreakGlassGrant[]> {
    return this.prisma.unitOfWork(tenantId, () =>
      this.prisma.client.breakGlassGrant.findMany({
        where: after === null ? {} : { id: { lt: after } },
        orderBy: { id: 'desc' },
        take,
      }),
    );
  }

  /** Raw, because the grants of all nurseries are nobody's tenant. The policy lets staff read. */
  private read(
    {
      id = null,
      tenantId = null,
      status = null,
    }: { id?: string | null } & {
      readonly [K in keyof GrantFilter]?: GrantFilter[K] | null;
    },
    { after, take }: Keyset,
  ): Promise<PlatformGrant[]> {
    return this.prisma.unitOfWork(
      null,
      () => rawSql().$queryRaw<PlatformGrant[]>`
        SELECT g.id::text, g.tenant_id::text AS "tenantId",
               o.name_ar AS "nameAr", o.name_en AS "nameEn",
               g.requested_by::text AS "requestedBy", u.full_name AS "requesterName",
               g.reason, g.starts_at AS "startsAt", g.expires_at AS "expiresAt",
               g.closed_at AS "closedAt"
          FROM break_glass_grants g
          JOIN organizations o ON o.id = g.tenant_id
          JOIN users u ON u.id = g.requested_by
         WHERE (${id}::uuid IS NULL OR g.id = ${id}::uuid)
           AND (${tenantId}::uuid IS NULL OR g.tenant_id = ${tenantId}::uuid)
           AND (${after}::uuid IS NULL OR g.id < ${after}::uuid)
           AND (${status}::text IS NULL OR ${status}::text = CASE
                 WHEN g.closed_at IS NOT NULL THEN 'closed'
                 WHEN g.expires_at > now() THEN 'active'
                 ELSE 'expired' END)
         ORDER BY g.id DESC
         LIMIT ${take}::int`,
    );
  }

  private record(grant: BreakGlassGrant, step: 'opened' | 'closed'): Promise<void> {
    return this.audit.write({
      action: 'SEC-PLAT-001',
      entityType: 'break_glass_grants',
      entityId: grant.id,
      after: { step, reason: grant.reason, expires_at: grant.expiresAt.toISOString() },
      recordValues: ['step', 'reason', 'expires_at'],
    });
  }
}

/** For the owner. A manager or an accountant may read the log, but not this (RBAC §3). */
export function requireOwner({ roles }: Principal): void {
  if (!roles.includes('OWNER') && !roles.includes('SUPER_ADMIN'))
    throw new AppError('SCOPE_DENIED');
}
