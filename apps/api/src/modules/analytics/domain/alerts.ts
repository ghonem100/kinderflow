/**
 * What the dashboard warns about (KF-S7-ANLY-006; Design §10). Pure rules over the figures as
 * they are now. The thresholds are settings of the nursery, with their defaults in the
 * contract (`AnalyticsSettings`).
 */
import type { AlertRule } from '@kf/contracts';

import { shareOf, sumOf, type DayFigures } from './kpis.ts';

export interface AlertTerms {
  readonly collectionTargetBp: number;
  readonly occupancyDropBp: number;
  readonly overdueDays: 30 | 60 | 90;
  readonly overdueCount: number;
  readonly incidentHours: number;
}

export interface Alert {
  readonly rule: AlertRule;
  readonly severity: 'warning' | 'critical';
  readonly branchId: string | null;
  readonly value: number | null;
  readonly threshold: number;
  readonly count: number | null;
  readonly since: Date | null;
  readonly link: {
    readonly section: 'aging' | 'classrooms' | 'incidents' | 'invoices';
    /** Named as the filters of the lists are. */
    readonly filter: Readonly<Record<string, string>>;
  };
}

/** How far back a drop of the occupancy is looked for. */
export const DROP_DAYS = 30;

/** The cycle before the running one: its month is over, and most of it should be paid. */
export function collectionAlert(
  newest: readonly DayFigures[],
  { collectionTargetBp: threshold }: AlertTerms,
  { branchId, previousCycle }: { readonly branchId: string | null; readonly previousCycle: string },
): Alert[] {
  const share = shareOf(
    sumOf(newest, (day) => day.previousCycle.paid),
    sumOf(newest, (day) => day.previousCycle.billed),
  );
  if (share === null || share >= threshold) return [];
  const filter = {
    cycle: previousCycle,
    open: 'true',
    ...(branchId !== null && { branch_id: branchId }),
  };
  return [
    {
      rule: 'collection_below_target',
      severity: 'warning',
      branchId,
      value: share,
      threshold,
      count: null,
      since: null,
      link: { section: 'invoices', filter },
    },
  ];
}

export function occupancyAlerts(
  newest: readonly DayFigures[],
  before: readonly DayFigures[],
  { occupancyDropBp: threshold }: AlertTerms,
): Alert[] {
  return newest.flatMap(({ branchId, enrolled, capacity }): Alert[] => {
    const then = before.find((day) => day.branchId === branchId);
    const was = then ? shareOf(then.enrolled, then.capacity) : null;
    const is = shareOf(enrolled, capacity);
    if (was === null || is === null || was - is < threshold) return [];
    return [
      {
        rule: 'occupancy_drop',
        severity: 'warning',
        branchId,
        value: was - is,
        threshold,
        count: null,
        since: null,
        link: { section: 'classrooms', filter: { branch_id: branchId } },
      },
    ];
  });
}

/** The ages past so many days. */
const PAST = {
  30: ['days_31_60', 'days_61_90', 'days_over_90'],
  60: ['days_61_90', 'days_over_90'],
  90: ['days_over_90'],
} as const;

export function overdueAlerts(newest: readonly DayFigures[], terms: AlertTerms): Alert[] {
  return newest.flatMap(({ branchId, open }): Alert[] => {
    const late = PAST[terms.overdueDays].map((bucket) => open[bucket]);
    const count = late.reduce((sum, { invoices }) => sum + invoices, 0);
    if (count < terms.overdueCount) return [];
    return [
      {
        rule: 'overdue_beyond_threshold',
        severity: 'warning',
        branchId,
        value: late.reduce((sum, { balance }) => sum + balance, 0),
        threshold: terms.overdueDays,
        count,
        since: null,
        link: { section: 'aging', filter: { branch_id: branchId } },
      },
    ];
  });
}

export interface WaitingIncidents {
  readonly branchId: string;
  readonly count: number;
  readonly since: Date;
}

export const incidentAlerts = (
  waiting: readonly WaitingIncidents[],
  { incidentHours: threshold }: AlertTerms,
): Alert[] =>
  waiting.map(({ branchId, count, since }) => ({
    rule: 'incident_unacknowledged',
    severity: 'critical',
    branchId,
    value: null,
    threshold,
    count,
    since,
    link: { section: 'incidents', filter: { branch_id: branchId, status: 'NOTIFIED' } },
  }));
