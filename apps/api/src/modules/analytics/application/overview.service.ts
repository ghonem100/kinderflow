/** The dashboard in one answer (KF-S7-ANLY-003, -006; API Contract §2.13). */
import { createHash } from 'node:crypto';

import { Inject, Injectable } from '@nestjs/common';
import { KPI_CODES, type components, type KpiCode } from '@kf/contracts';
import type { Redis } from 'ioredis';

import type { Branch, TenantSettings } from '../../../generated/prisma/client.ts';
import type { Access } from '../../../shared-kernel/auth/access.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { requireValid } from '../../../shared-kernel/database/versioned.ts';
import { tenantKey } from '../../../shared-kernel/redis/redis-keys.ts';
import { REDIS } from '../../../shared-kernel/redis/redis.module.ts';
import { daysBetween, daysLater, isoDay, todayIn } from '../../../shared-kernel/time/calendar.ts';
import { cycleOfDay } from '../../billing/index.ts';
import { IncidentFacts } from '../../communication/index.ts';
import {
  collectionAlert,
  DROP_DAYS,
  incidentAlerts,
  occupancyAlerts,
  overdueAlerts,
  type Alert,
  type AlertTerms,
} from '../domain/alerts.ts';
import { ABOUT_MONEY, IN_MONEY, kpiOf, newestOf, sumOf, type DayFigures } from '../domain/kpis.ts';
import { checkRange, periodBefore, rangeOf, type Range } from '../domain/range.ts';
import { DailyFigures, projectedAt } from './daily-figures.ts';
import { FigureSight, type Sight } from './sight.ts';

type Schemas = components['schemas'];
type Overview = Schemas['AnalyticsOverview'];

const CACHE_SECONDS = 60;

export interface FigureFilter {
  readonly branchId: string | null;
  readonly from: string | undefined;
  readonly to: string | undefined;
}

@Injectable()
export class OverviewService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sight: FigureSight,
    private readonly figures: DailyFigures,
    private readonly incidents: IncidentFacts,
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  of(tenantId: string, access: Access, filter: FigureFilter, now = new Date()): Promise<Overview> {
    return this.prisma.unitOfWork(tenantId, async () => {
      const settings = await this.prisma.client.tenantSettings.findFirstOrThrow();
      const today = isoDay(todayIn(settings.timezone, now));
      const range = rangeOf(filter, today);
      requireValid(checkRange(range, today));
      // First, so that nobody gets an answer from the cache that was not theirs.
      const sight = await this.sight.of(access, filter.branchId);
      const key = keyOf(tenantId, [
        range,
        today,
        settings.version,
        filter.branchId,
        sight.money,
        [...sight.people],
        sight.branches.map(({ id, version }) => [id, version]),
      ]);
      const kept = await this.redis.get(key).catch(() => null);
      if (kept !== null) return JSON.parse(kept) as Overview;
      const answer = await this.answer({ settings, today, range, sight, filter, now });
      await this.redis.set(key, JSON.stringify(answer), 'EX', CACHE_SECONDS).catch(() => undefined);
      return answer;
    });
  }

  private async answer(asked: {
    readonly settings: TenantSettings;
    readonly today: string;
    readonly range: Range;
    readonly sight: Sight;
    readonly filter: FigureFilter;
    readonly now: Date;
  }): Promise<Overview> {
    const { settings, range, sight, filter } = asked;
    const ids = sight.branches.map(({ id }) => id);
    const days = await this.figures.of(ids, range);
    const before = periodBefore(range);
    const daysBefore = await this.figures.of(ids, before);
    const mayCount = (code: KpiCode) => (day: DayFigures) =>
      ABOUT_MONEY.includes(code) ? sight.money : sight.people.has(day.branchId);
    const targets: Partial<Record<KpiCode, number>> = {
      occupancy: settings.occupancyTargetBp,
      collection: settings.collectionTargetBp,
      engagement: settings.engagementTargetBp,
    };
    const shown = KPI_CODES.filter((code) =>
      ABOUT_MONEY.includes(code) ? sight.money : sight.people.size > 0,
    );
    return {
      projected_at: projectedAt(newestOf(days))?.toISOString() ?? null,
      from: range.from,
      to: range.to,
      previous_from: before.from,
      previous_to: before.to,
      branch_id: filter.branchId,
      currency: 'EGP',
      kpis: shown.map((code) => {
        const mine = days.filter(mayCount(code));
        return {
          code,
          unit: IN_MONEY.includes(code) ? 'minor' : 'basis_points',
          value: kpiOf(code, mine),
          previous: kpiOf(code, daysBefore.filter(mayCount(code))),
          target: targets[code] ?? null,
          series: daysBetween(range.from, range.to).map((date) => ({
            date,
            value: kpiOf(
              code,
              mine.filter((day) => day.date === date),
            ),
          })),
        };
      }),
      branches: sight.branches
        .map((branch) => ({ branch, mine: days.filter((day) => day.branchId === branch.id) }))
        .filter(({ branch, mine }) => isShown(branch, mine))
        .map(({ branch, mine }) => branchFigures(branch, mine, sight)),
      alerts: (await this.alerts(asked)).map(alertView),
    };
  }

  /** As it is now, whatever range was asked for. */
  private async alerts({
    settings,
    today,
    sight,
    filter,
    now,
  }: {
    readonly settings: TenantSettings;
    readonly today: string;
    readonly sight: Sight;
    readonly filter: FigureFilter;
    readonly now: Date;
  }): Promise<Alert[]> {
    const terms: AlertTerms = {
      collectionTargetBp: settings.collectionTargetBp,
      occupancyDropBp: settings.alertOccupancyDropBp,
      overdueDays: settings.alertOverdueDays as AlertTerms['overdueDays'],
      overdueCount: settings.alertOverdueCount,
      incidentHours: settings.alertIncidentHours,
    };
    const newest = newestOf(
      await this.figures.latest(
        sight.branches.map(({ id }) => id),
        today,
      ),
    );
    const then = daysLater(today, -DROP_DAYS);
    const was = await this.figures.of(sight.people, { from: then, to: then });
    const waiting = await this.incidents.unacknowledged(
      [...sight.people],
      new Date(now.getTime() - terms.incidentHours * 3_600_000),
    );
    const { branchId } = filter;
    const { previous: previousCycle } = cycleOfDay(today, settings.billingCycleDay);
    const found = [
      ...incidentAlerts(waiting, terms),
      ...(sight.money
        ? [
            ...collectionAlert(newest, terms, { branchId, previousCycle }),
            ...overdueAlerts(newest, terms),
          ]
        : []),
      ...occupancyAlerts(
        newest.filter((day) => sight.people.has(day.branchId)),
        was,
        terms,
      ),
    ];
    return found.filter(({ rule }) => !settings.alertsOff.includes(rule));
  }
}

/** A closed branch is there for as long as something of it is. */
const isShown = ({ status }: Branch, days: readonly DayFigures[]): boolean =>
  status === 'ACTIVE' ||
  sumOf(days, (day) => day.enrolled + day.present + day.issued) > 0 ||
  (kpiOf('outstanding', days) ?? 0) > 0;

function branchFigures(
  { id, nameAr, nameEn }: Branch,
  days: readonly DayFigures[],
  { people, money }: Sight,
): Schemas['BranchFigures'] {
  const [last] = newestOf(days);
  const ofPeople = <T>(value: T): T | null => (people.has(id) ? value : null);
  const ofMoney = <T>(value: T): T | null => (money ? value : null);
  return {
    branch_id: id,
    name: { ar: nameAr, en: nameEn },
    children: ofPeople(last?.enrolled ?? null),
    capacity: ofPeople(last?.capacity ?? null),
    occupancy_bp: ofPeople(kpiOf('occupancy', days)),
    attendance_bp: ofPeople(kpiOf('attendance', days)),
    engagement_bp: ofPeople(kpiOf('engagement', days)),
    incidents: ofPeople(sumOf(days, (day) => day.incidents)),
    revenue_minor: ofMoney(kpiOf('revenue', days)),
    collection_bp: ofMoney(kpiOf('collection', days)),
    overdue_minor: ofMoney(kpiOf('outstanding', days)),
  };
}

const alertView = (alert: Alert): Schemas['Alert'] => ({
  rule: alert.rule,
  severity: alert.severity,
  branch_id: alert.branchId,
  value: alert.value,
  threshold: alert.threshold,
  count: alert.count,
  since: alert.since?.toISOString() ?? null,
  link: { section: alert.link.section, filter: { ...alert.link.filter } },
});

const keyOf = (tenantId: string, what: unknown): string =>
  tenantKey(
    tenantId,
    'cache',
    'analytics',
    createHash('sha256').update(JSON.stringify(what)).digest('hex'),
  );
