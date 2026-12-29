/**
 * What a nursery uses of AI, against its plan (KF-S5-AI-006; BR-22). Everything is inside
 * a unit of work, except where it says otherwise.
 *
 * Tokens are held before a request and booked after it, so that two requests at a time
 * cannot both take the last of them. What a process held when it died stays held until
 * midnight at the nursery. A request can take more than was held for it, so a day can end
 * a little above the limit, by one draft for each request that was under way.
 */
import { Inject, Injectable } from '@nestjs/common';

import type { AiUsageDaily } from '../../../generated/prisma/client.ts';
import { APP_CONFIG, type AppConfig } from '../../../shared-kernel/config/config.schema.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { getTenantStore } from '../../../shared-kernel/tenancy/tenant-context.ts';
import { DAY_MS, startOfDay, todayIn } from '../../../shared-kernel/time/calendar.ts';
import { PlanService } from '../../tenancy/index.ts';
import { TOKENS_PER_DRAFT } from '../domain/prompt.ts';
import type { LlmUsage } from './llm-provider.ts';

const DAYS = 30;

export interface Reservation {
  readonly tenantId: string;
  readonly date: Date;
  readonly tokens: number;
}
export interface Quota {
  /** Null while the plan has no limit. */
  readonly limit: number | null;
  readonly used: number;
  /** What is held for requests under way is not left. */
  readonly left: number | null;
}
export interface UsageReport extends Quota {
  readonly resetsAt: Date;
  /** Oldest first. */
  readonly days: readonly AiUsageDaily[];
}
type Raw = Pick<PrismaService['base'], '$queryRaw'>;

@Injectable()
export class AiQuota {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly prisma: PrismaService,
    private readonly plans: PlanService,
  ) {}

  async now(): Promise<Quota> {
    return this.quotaOf(await this.on((await this.today()).date));
  }

  async report(): Promise<UsageReport> {
    const { date, timezone } = await this.today();
    const days = await this.prisma.client.aiUsageDaily.findMany({
      where: { date: { gte: new Date(date.getTime() - DAYS * DAY_MS), lte: date } },
      orderBy: { date: 'asc' },
    });
    return {
      ...(await this.quotaOf(days.find((day) => day.date.getTime() === date.getTime()) ?? null)),
      resetsAt: startOfDay(timezone, new Date(date.getTime() + DAY_MS)),
      days: days.filter((day) => day.inputTokens + day.outputTokens > 0),
    };
  }

  /** Null when the plan does not have enough left for a draft today. */
  async reserve(): Promise<Reservation | null> {
    const { tx, tenantId } = getTenantStore()!;
    const { date } = await this.today();
    const limit = await this.limit();
    await this.prisma.client.aiUsageDaily.createMany({
      data: [{ tenantId: tenantId!, date }],
      skipDuplicates: true,
    });
    const held = await (tx as unknown as Raw).$queryRaw<{ id: string }[]>`
      UPDATE ai_usage_daily SET reserved_tokens = reserved_tokens + ${TOKENS_PER_DRAFT}::int
       WHERE tenant_id = ${tenantId}::uuid AND date = ${date}::date
         AND (${limit}::int IS NULL
              OR input_tokens + output_tokens + reserved_tokens + ${TOKENS_PER_DRAFT}::int
                 <= ${limit}::int)
      RETURNING id`;
    return held.length === 0 ? null : { tenantId: tenantId!, date, tokens: TOKENS_PER_DRAFT };
  }

  /** In a unit of work of its own, so that what was used stays booked whatever comes next. */
  async settle(
    { tenantId, date, tokens }: Reservation,
    { inputTokens, outputTokens }: LlmUsage,
    drafts: 0 | 1,
  ): Promise<void> {
    const { inputUsdPerMtok, outputUsdPerMtok } = this.config.ai;
    // Dollars for a million tokens are millionths of a dollar for one.
    const cost = Math.round(inputTokens * inputUsdPerMtok + outputTokens * outputUsdPerMtok);
    await this.prisma.unitOfWork(tenantId, () =>
      this.prisma.client.aiUsageDaily.updateMany({
        where: { date },
        data: {
          reservedTokens: { decrement: tokens },
          inputTokens: { increment: inputTokens },
          outputTokens: { increment: outputTokens },
          draftCount: { increment: drafts },
          costUsdMicros: { increment: cost },
        },
      }),
    );
  }

  private on(date: Date): Promise<AiUsageDaily | null> {
    return this.prisma.client.aiUsageDaily.findFirst({ where: { date } });
  }

  private async quotaOf(day: AiUsageDaily | null): Promise<Quota> {
    const limit = await this.limit();
    const used = (day?.inputTokens ?? 0) + (day?.outputTokens ?? 0);
    const left = limit === null ? null : Math.max(0, limit - used - (day?.reservedTokens ?? 0));
    return { limit, used, left };
  }

  /** Fails closed: without a subscription there is no AI. */
  private async limit(): Promise<number | null> {
    const active = await this.plans.active();
    return active ? active.limits.ai_tokens_daily : 0;
  }

  private async today(): Promise<{ readonly date: Date; readonly timezone: string }> {
    const { timezone } = await this.prisma.client.tenantSettings.findFirstOrThrow({
      select: { timezone: true },
    });
    return { date: todayIn(timezone), timezone };
  }
}
