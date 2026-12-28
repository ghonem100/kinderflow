/**
 * The tenant's plan and what it allows (KF-S1-TENANT-006; BR-21, BR-22).
 *
 * Fails closed: with no active subscription nothing is allowed. The numbers are
 * placeholders until F1 is decided, and a limit of `null` is not enforced.
 */
import { Injectable } from '@nestjs/common';
import type { PlanCode } from '@kf/contracts';

import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { AppError } from '../../../shared-kernel/errors/app-error.ts';
import { resolveLimits, type LimitKey, type PlanLimits } from '../domain/plan-limits.ts';

export interface ActivePlan {
  readonly plan: PlanCode;
  readonly startsAt: Date;
  readonly endsAt: Date | null;
  readonly limits: PlanLimits;
}

@Injectable()
export class PlanService {
  constructor(private readonly prisma: PrismaService) {}

  /** Inside a unit of work. Null when no subscription is running. */
  async active(now = new Date()): Promise<ActivePlan | null> {
    const found = await this.prisma.client.subscription.findFirst({
      where: {
        status: 'ACTIVE',
        startsAt: { lte: now },
        OR: [{ endsAt: null }, { endsAt: { gt: now } }],
      },
      include: { plan: true },
    });
    if (!found) return null;
    return {
      plan: found.plan.code,
      startsAt: found.startsAt,
      endsAt: found.endsAt,
      limits: resolveLimits(found.plan.limits, found.limitOverrides),
    };
  }

  /**
   * Inside a unit of work: the children in care, which is what the plan limits. Read here
   * because the Children module depends on this one.
   */
  childrenInUse(): Promise<number> {
    return this.prisma.client.child.count({ where: { withdrawnOn: null, deletedAt: null } });
  }

  /**
   * Inside a unit of work: refuses when `total`, counted with the new one, goes over
   * the plan. For counts and capacity; storage and AI have their own error codes.
   */
  async requireWithin(key: LimitKey, total: number): Promise<void> {
    const active = await this.active();
    const limit = active?.limits[key];
    if (!active || (limit != null && total > limit))
      throw new AppError('SUBSCRIPTION_LIMIT_REACHED', { status: 402 });
  }
}
