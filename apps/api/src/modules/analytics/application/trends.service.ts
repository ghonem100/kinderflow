/** The series and sums behind the dashboard (KF-S7-ANLY-004; API Contract §2.13). */
import { Injectable } from '@nestjs/common';
import { OVERDUE_BUCKET, type components } from '@kf/contracts';

import type { Access } from '../../../shared-kernel/auth/access.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { requireValid } from '../../../shared-kernel/database/versioned.ts';
import { daysBetween, dayOf, isoDay, todayIn } from '../../../shared-kernel/time/calendar.ts';
import { kpiOf, newestOf, overdueOf, sumOf, type DayFigures } from '../domain/kpis.ts';
import { checkRange, rangeOf } from '../domain/range.ts';
import { DailyFigures, projectedAt } from './daily-figures.ts';
import type { FigureFilter } from './overview.service.ts';
import { FigureSight, requireMoney, requirePeople, type Sight } from './sight.ts';

type Schemas = components['schemas'];

@Injectable()
export class TrendsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sight: FigureSight,
    private readonly figures: DailyFigures,
  ) {}

  attendance(
    tenantId: string,
    access: Access,
    filter: FigureFilter,
  ): Promise<Schemas['AttendanceTrends']> {
    return this.ofPeople(tenantId, access, filter, (date, days) => {
      // A branch where nobody came was closed, and its children were not expected.
      const open = days.filter(({ present }) => present > 0);
      return {
        date,
        present: sumOf(open, (day) => day.present),
        expected: sumOf(open, (day) => day.enrolled),
        rate_bp: kpiOf('attendance', open),
      };
    });
  }

  engagement(
    tenantId: string,
    access: Access,
    filter: FigureFilter,
  ): Promise<Schemas['EngagementTrends']> {
    return this.ofPeople(tenantId, access, filter, (date, days) => ({
      date,
      published: sumOf(days, (day) => day.reportsPublished),
      opened_same_day: sumOf(days, (day) => day.reportsOpened),
      rate_bp: kpiOf('engagement', days),
    }));
  }

  revenue(
    tenantId: string,
    access: Access,
    { branchId, months }: { readonly branchId: string | null; readonly months: number },
  ): Promise<Schemas['RevenueTrends']> {
    return this.prisma.unitOfWork(tenantId, async () => {
      const sight = await this.sight.of(access, branchId);
      requireMoney(sight);
      const today = await this.today();
      const wanted = monthsUntil(today, months);
      const days = await this.figures.of(idsOf(sight), { from: `${wanted[0]}-01`, to: today });
      return {
        projected_at: projectedAt(newestOf(days))?.toISOString() ?? null,
        currency: 'EGP',
        months: wanted.map((month) => {
          const its = days.filter(({ date }) => date.startsWith(month));
          return {
            month,
            revenue_minor: kpiOf('revenue', its) ?? 0,
            collected_minor: sumOf(its, (day) => day.collected),
          };
        }),
      };
    });
  }

  aging(
    tenantId: string,
    access: Access,
    branchId: string | null,
  ): Promise<Schemas['AnalyticsAging']> {
    return this.prisma.unitOfWork(tenantId, async () => {
      const sight = await this.sight.of(access, branchId);
      requireMoney(sight);
      const today = await this.today();
      const newest = newestOf(await this.figures.latest(idsOf(sight), today));
      const overdue = sumOf(newest, overdueOf);
      return {
        projected_at: projectedAt(newest)?.toISOString() ?? null,
        as_of: newest.map(({ date }) => date).sort()[0] ?? today,
        currency: 'EGP',
        buckets: bucketsOf(newest),
        branches: sight.branches
          .map((branch) => ({
            branch,
            its: newest.filter((day) => day.branchId === branch.id),
          }))
          .filter(
            ({ branch, its }) =>
              branch.status === 'ACTIVE' ||
              its.some((day) => day.open.not_due.balance > 0) ||
              sumOf(its, overdueOf) > 0,
          )
          .map(({ branch, its }) => ({
            branch_id: branch.id,
            name: { ar: branch.nameAr, en: branch.nameEn },
            buckets: bucketsOf(its),
          })),
        total_minor: overdue + sumOf(newest, ({ open }) => open.not_due.balance),
        overdue_minor: overdue,
      };
    });
  }

  private ofPeople<T>(
    tenantId: string,
    access: Access,
    filter: FigureFilter,
    row: (date: string, days: readonly DayFigures[]) => T,
  ): Promise<{ projected_at: string | null; days: T[] }> {
    return this.prisma.unitOfWork(tenantId, async () => {
      const sight = await this.sight.of(access, filter.branchId);
      requirePeople(sight);
      const today = await this.today();
      const range = rangeOf(filter, today);
      requireValid(checkRange(range, today));
      const days = await this.figures.of(sight.people, range);
      return {
        projected_at: projectedAt(newestOf(days))?.toISOString() ?? null,
        days: daysBetween(range.from, range.to).map((date) =>
          row(
            date,
            days.filter((day) => day.date === date),
          ),
        ),
      };
    });
  }

  private async today(): Promise<string> {
    const { timezone } = await this.prisma.client.tenantSettings.findFirstOrThrow({
      select: { timezone: true },
    });
    return isoDay(todayIn(timezone));
  }
}

const idsOf = ({ branches }: Sight): string[] => branches.map(({ id }) => id);

const bucketsOf = (days: readonly DayFigures[]): Schemas['AgingBuckets'] =>
  OVERDUE_BUCKET.map((bucket) => ({
    bucket,
    invoices: sumOf(days, ({ open }) => open[bucket].invoices),
    balance_minor: sumOf(days, ({ open }) => open[bucket].balance),
  }));

/** The oldest first, the one of this day included. */
function monthsUntil(day: string, count: number): string[] {
  return Array.from({ length: count }, (_, back) => {
    const date = dayOf(`${day.slice(0, 7)}-01`);
    date.setUTCMonth(date.getUTCMonth() - (count - 1 - back));
    return isoDay(date).slice(0, 7);
  });
}
