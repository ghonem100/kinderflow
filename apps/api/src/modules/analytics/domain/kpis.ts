/**
 * The KPIs of BRD §8.1, out of the daily figures (KF-S7-ANLY-003). What each one means is in
 * the contract (`KpiCode`), and here.
 */
import type { KpiCode, OverdueBucket } from '@kf/contracts';

export interface DayFigures {
  readonly branchId: string;
  /** An ISO date. */
  readonly date: string;
  readonly computedAt: Date;
  readonly enrolled: number;
  readonly capacity: number;
  readonly present: number;
  readonly reportsPublished: number;
  readonly reportsOpened: number;
  readonly incidents: number;
  readonly issued: number;
  readonly credited: number;
  readonly collected: number;
  readonly cycle: { readonly billed: number; readonly paid: number };
  readonly previousCycle: { readonly billed: number; readonly paid: number };
  readonly open: Readonly<
    Record<OverdueBucket, { readonly balance: number; readonly invoices: number }>
  >;
}

/** In basis points, half up. Null when there is nothing to divide by. */
export const shareOf = (part: number, whole: number): number | null =>
  whole > 0 ? Math.round((part * 10_000) / whole) : null;

export const sumOf = (days: readonly DayFigures[], figure: (day: DayFigures) => number): number =>
  days.reduce((sum, day) => sum + figure(day), 0);

export const overdueOf = ({ open }: DayFigures): number =>
  open.days_1_30.balance +
  open.days_31_60.balance +
  open.days_61_90.balance +
  open.days_over_90.balance;

/**
 * The newest row of each branch. A new day has none in its first minutes, so what is counted
 * as a day ends comes from the day before.
 */
export function newestOf(days: readonly DayFigures[]): DayFigures[] {
  const newest = new Map<string, DayFigures>();
  for (const day of days)
    if (day.date >= (newest.get(day.branchId)?.date ?? '')) newest.set(day.branchId, day);
  return [...newest.values()];
}

/** Some branches over some days. */
const VALUE: Record<KpiCode, (days: readonly DayFigures[]) => number | null> = {
  occupancy: (days) => {
    const last = newestOf(days);
    return shareOf(
      sumOf(last, (day) => day.enrolled),
      sumOf(last, (day) => day.capacity),
    );
  },
  // No branch has a calendar of working days: nobody came, so it was closed.
  attendance: (days) => {
    const open = days.filter(({ present }) => present > 0);
    return shareOf(
      sumOf(open, (day) => day.present),
      sumOf(open, (day) => day.enrolled),
    );
  },
  revenue: (days) =>
    days.length === 0 ? null : sumOf(days, ({ issued, credited }) => issued - credited),
  collection: (days) => {
    const last = newestOf(days);
    return shareOf(
      sumOf(last, ({ cycle }) => cycle.paid),
      sumOf(last, ({ cycle }) => cycle.billed),
    );
  },
  outstanding: (days) => (days.length === 0 ? null : sumOf(newestOf(days), overdueOf)),
  engagement: (days) =>
    shareOf(
      sumOf(days, (day) => day.reportsOpened),
      sumOf(days, (day) => day.reportsPublished),
    ),
};

export const kpiOf = (code: KpiCode, days: readonly DayFigures[]): number | null =>
  VALUE[code](days);

/** Amounts. The others are shares. */
export const IN_MONEY: readonly KpiCode[] = ['revenue', 'outstanding'];
/** The accountant sees these and no others, and a branch manager all but these. */
export const ABOUT_MONEY: readonly KpiCode[] = ['revenue', 'collection', 'outstanding'];
