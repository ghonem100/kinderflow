/**
 * How a nursery is doing, in counts (KF-S7-PLAT-004). Platform staff read this without a
 * grant, so nothing here may name a person or an amount.
 *
 * It runs in the context of the nursery itself, one nursery at a time, because row-level
 * security shows its tables to nobody else.
 */
import { Injectable } from '@nestjs/common';
import type { PlanCode } from '@kf/contracts';

import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { rawSql } from '../../../shared-kernel/database/raw.ts';
import { PlanService, type PlanLimits } from '../../tenancy/index.ts';

interface Counts {
  readonly branches: number;
  readonly children: number;
  readonly staff: number;
  readonly storage_bytes: number;
  readonly ai_tokens_today: number;
  readonly active_users_7d: number;
  readonly last_active_at: Date | null;
  readonly waiting: number;
}
export interface TenantState extends Counts {
  readonly plan: PlanCode | null;
  readonly limits: PlanLimits | null;
}

@Injectable()
export class TenantStates {
  constructor(
    private readonly prisma: PrismaService,
    private readonly plans: PlanService,
  ) {}

  /** `tenantId`: of a nursery that was found in the registry. */
  of(tenantId: string): Promise<TenantState> {
    return this.prisma.unitOfWork(tenantId, () => this.current());
  }

  /** Inside a unit of work. */
  async current(): Promise<TenantState> {
    const [counts] = await rawSql().$queryRaw<Counts[]>`
      SELECT (SELECT count(*)::int FROM branches WHERE deleted_at IS NULL) AS branches,
             (SELECT count(*)::int FROM children
               WHERE withdrawn_on IS NULL AND deleted_at IS NULL) AS children,
             (SELECT count(DISTINCT u.id)::int
                FROM users u JOIN user_roles g ON g.user_id = u.id JOIN roles r ON r.id = g.role_id
               WHERE u.status = 'ACTIVE' AND u.deleted_at IS NULL AND r.code <> 'PARENT') AS staff,
             (SELECT coalesce(sum(size_bytes), 0)::float8 FROM media_assets
               WHERE status = 'READY') AS storage_bytes,
             (SELECT coalesce(sum(input_tokens + output_tokens), 0)::int FROM ai_usage_daily
               WHERE date = (now() AT TIME ZONE coalesce(
                       (SELECT timezone FROM tenant_settings), 'UTC'))::date) AS ai_tokens_today,
             (SELECT count(DISTINCT user_id)::int FROM refresh_token_families
               WHERE rotated_at > now() - interval '7 days') AS active_users_7d,
             (SELECT max(rotated_at) FROM refresh_token_families) AS last_active_at,
             (SELECT count(*)::int FROM outbox_events WHERE processed_at IS NULL)
             + (SELECT count(*)::int FROM notifications
                 WHERE status = 'PENDING' AND (send_at IS NULL OR send_at <= now())) AS waiting`;
    const active = await this.plans.active();
    return { ...counts!, plan: active?.plan ?? null, limits: active?.limits ?? null };
  }
}
