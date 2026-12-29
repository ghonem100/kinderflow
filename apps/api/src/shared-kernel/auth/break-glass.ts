/**
 * Break-glass: platform staff read one nursery for a while (KF-S7-PLAT-002; BR-17; RBAC §3).
 *
 * The request names a grant in `X-Break-Glass`. `TenantContextGuard` asks here whether it is
 * open and the caller's own; from then on the request runs as a principal of that nursery who
 * can read and nothing else. The database asks again in every unit of work
 * (`PrismaService.unitOfWork`), so a grant that ends stops the very next one.
 */
import { Injectable } from '@nestjs/common';
import { BREAK_GLASS_HEADER, type PermissionCode } from '@kf/contracts';
import type { Request } from 'express';

import { PrismaService } from '../database/prisma.service.ts';
import { rawSql } from '../database/raw.ts';
import type { Principal } from './principal.ts';

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/**
 * The rows of RBAC §3 that say "R (bg)". Without `message:read`: what a conversation says is
 * for the two sides of it, and for others only when an incident calls for it (FL-09).
 */
export const BREAK_GLASS_PERMISSIONS: ReadonlySet<PermissionCode> = new Set<PermissionCode>([
  'organization:read',
  'settings:read',
  'branch:read',
  'classroom:read',
  'user:read',
  'role:read',
  'child:read',
  'guardian:read',
  'pickup:read',
  'medical:read',
  'consent:read',
  'document:read',
  'attendance:read',
  'activity:read',
  'report:read',
  'med-auth:read',
  'med-admin:read',
  'incident:read',
  'media:read',
  'fee-plan:read',
  'fee-assignment:read',
  'invoice:read',
  'payment:read',
  'announcement:read',
  'notification:read',
  'ai:read',
  'analytics:read',
  'audit:read',
]);

@Injectable()
export class BreakGlass {
  constructor(private readonly prisma: PrismaService) {}

  /** The caller as a reader of the nursery, or null without an open grant of their own. */
  async open(req: Request, staff: Principal): Promise<(Principal & { tenantId: string }) | null> {
    const id = req.header(BREAK_GLASS_HEADER);
    if (id === undefined || !UUID.test(id)) return null;
    const [grant] = await this.prisma.unitOfWork(
      null,
      () => rawSql().$queryRaw<{ id: string; tenant_id: string }[]>`
        SELECT g.id::text, g.tenant_id::text
          FROM break_glass_grants g JOIN organizations o ON o.id = g.tenant_id
         WHERE g.id = ${id}::uuid AND g.requested_by = ${staff.userId}::uuid
           AND g.closed_at IS NULL AND g.expires_at > now() AND o.status <> 'DELETED'`,
    );
    if (!grant) return null;
    return {
      ...staff,
      tenantId: grant.tenant_id,
      breakGlassId: grant.id,
      scopes: [{ level: 'tenant' }],
      permissions: BREAK_GLASS_PERMISSIONS,
    };
  }
}
