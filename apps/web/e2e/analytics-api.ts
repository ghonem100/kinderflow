/** A nursery of two branches with figures for every day, as `/analytics` answers. */
import type { components } from '@kf/contracts';
import { BRANCH, OTHER_BRANCH, type Call } from './children-api';

type Schemas = components['schemas'];
type Kpi = Schemas['Kpi'];

const DAY_MS = 86_400_000;
const dayOf = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const daysBetween = (from: string, to: string) =>
  Array.from({ length: (Date.parse(to) - Date.parse(from)) / DAY_MS + 1 }, (_, index) =>
    dayOf(Date.parse(from) + index * DAY_MS),
  );
/** Friday and Saturday. */
/** Moves up and down a little, and is the same in every run. */
const wave = (index: number, base: number, size: number) =>
  Math.round(base + size * Math.sin(index * 1.3) + (size / 2) * Math.cos(index / 2));

const MONEY: readonly Kpi['code'][] = ['revenue', 'collection', 'outstanding'];

const kpi = (
  code: Kpi['code'],
  unit: Kpi['unit'],
  value: number,
  previous: number | null,
  target: number | null,
  series: Kpi['series'],
): Kpi => ({ code, unit, value, previous, target, series });

const branch = (
  branch_id: string,
  ar: string,
  en: string,
  figures: Omit<Schemas['BranchFigures'], 'branch_id' | 'name'>,
): Schemas['BranchFigures'] => ({ branch_id, name: { ar, en }, ...figures });

export const ALERTS: Schemas['Alert'][] = [
  {
    rule: 'incident_unacknowledged',
    severity: 'critical',
    branch_id: BRANCH,
    value: null,
    threshold: 24,
    count: 1,
    since: '2026-12-18T09:00:00Z',
    link: { section: 'incidents', filter: { unacknowledged: 'true' } },
  },
  {
    rule: 'overdue_beyond_threshold',
    severity: 'warning',
    branch_id: null,
    value: 1_250_000,
    threshold: 30,
    count: 4,
    since: null,
    link: { section: 'invoices', filter: { overdue_bucket: 'days_31_60' } },
  },
];

interface Options {
  /** What a branch manager gets holds nothing about money. */
  readonly money?: boolean;
  readonly projectedAt?: string | null;
  readonly alerts?: Schemas['Alert'][];
}

/** Answers `/analytics/*` reads, and nothing else. */
export function analyticsAnswer(
  { method, path, query }: Call,
  {
    money = true,
    projectedAt = new Date(Date.now() - 4 * 60_000).toISOString(),
    alerts = ALERTS,
  }: Options = {},
): { json: unknown } | undefined {
  if (method !== 'GET' || !path.startsWith('/analytics/')) return undefined;
  const only = query.get('filter[branch_id]');
  const to = query.get('filter[to]') ?? dayOf(Date.now());
  const from = query.get('filter[from]') ?? `${to.slice(0, 7)}-01`;
  const days = daysBetween(from, to);
  /** Never the first day, or a month that begins on a weekend has nothing to draw yet. */
  const isClosed = (date: string) => date !== from && [5, 6].includes(new Date(date).getUTCDay());
  const series = (base: number, size: number, everyDay = false) =>
    days.map((date, index) => ({
      date,
      value: !everyDay && isClosed(date) ? null : wave(index, base, size),
    }));
  switch (path) {
    case '/analytics/overview': {
      const all = [
        kpi('occupancy', 'basis_points', 8_640, 8_420, 8_500, series(8_550, 90, true)),
        kpi('attendance', 'basis_points', 9_130, 9_350, null, series(9_100, 300)),
        kpi('revenue', 'minor', 48_250_000, 44_100_000, null, series(1_600_000, 400_000, true)),
        kpi('collection', 'basis_points', 8_870, 8_870, 9_500, series(7_000, 900, true)),
        kpi('outstanding', 'minor', 6_430_000, 5_120_000, null, series(6_000_000, 500_000, true)),
        kpi('engagement', 'basis_points', 7_420, null, 7_000, series(7_300, 500)),
      ];
      const branches = [
        branch(BRANCH, 'مدينة نصر', 'Nasr City', {
          children: 72,
          capacity: 80,
          occupancy_bp: 9_000,
          attendance_bp: 9_320,
          engagement_bp: 7_810,
          incidents: 3,
          revenue_minor: money ? 31_000_000 : null,
          collection_bp: money ? 9_240 : null,
          overdue_minor: money ? 1_980_000 : null,
        }),
        branch(OTHER_BRANCH, 'المعادي', 'Maadi', {
          children: 37,
          capacity: 50,
          occupancy_bp: 7_400,
          attendance_bp: 8_760,
          engagement_bp: 6_650,
          incidents: 0,
          revenue_minor: money ? 17_250_000 : null,
          collection_bp: money ? 8_210 : null,
          overdue_minor: money ? 4_450_000 : null,
        }),
      ].filter(({ branch_id }) => !only || branch_id === only);
      const overview: Schemas['AnalyticsOverview'] = {
        projected_at: projectedAt,
        from,
        to,
        previous_from: dayOf(Date.parse(from) - days.length * DAY_MS),
        previous_to: dayOf(Date.parse(from) - DAY_MS),
        branch_id: only,
        currency: 'EGP',
        kpis: all.filter(({ code }) => money || !MONEY.includes(code)),
        branches,
        alerts,
      };
      return { json: { data: overview } };
    }
    case '/analytics/attendance-trends': {
      const trend: Schemas['AttendanceTrends'] = {
        projected_at: projectedAt,
        days: days.map((date, index) => {
          const present = isClosed(date) ? 0 : Math.min(109, wave(index, 88, 18));
          const rate_bp = isClosed(date) ? null : Math.round((present / 109) * 10_000);
          return { date, present, expected: 109, rate_bp };
        }),
      };
      return { json: { data: trend } };
    }
    case '/analytics/engagement': {
      const trend: Schemas['EngagementTrends'] = {
        projected_at: projectedAt,
        days: days.map((date, index) => {
          const published = isClosed(date) ? 0 : 90;
          const opened_same_day = isClosed(date) ? 0 : wave(index, 66, 9);
          const rate_bp = published ? Math.round((opened_same_day / published) * 10_000) : null;
          return { date, published, opened_same_day, rate_bp };
        }),
      };
      return { json: { data: trend } };
    }
    case '/analytics/revenue-trends': {
      const count = Number(query.get('filter[months]') ?? 12);
      const now = new Date();
      const trend: Schemas['RevenueTrends'] = {
        projected_at: projectedAt,
        currency: 'EGP',
        months: Array.from({ length: count }, (_, index) => ({
          month: dayOf(
            Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - (count - 1 - index), 1),
          ).slice(0, 7),
          revenue_minor: wave(index, 40_000_000 + index * 700_000, 3_000_000),
          collected_minor: wave(index + 1, 36_000_000 + index * 600_000, 3_500_000),
        })),
      };
      return { json: { data: trend } };
    }
    case '/analytics/aging': {
      const buckets = [
        ['not_due', 41, 12_300_000],
        ['days_1_30', 12, 3_600_000],
        ['days_31_60', 4, 1_580_000],
        ['days_61_90', 2, 750_000],
        ['days_over_90', 1, 500_000],
      ] as const;
      const aging: Schemas['AnalyticsAging'] = {
        projected_at: projectedAt,
        as_of: to,
        currency: 'EGP',
        buckets: buckets.map(([bucket, invoices, balance_minor]) => ({
          bucket,
          invoices,
          balance_minor,
        })),
        branches: [],
        total_minor: 18_730_000,
        overdue_minor: 6_430_000,
      };
      return { json: { data: aging } };
    }
    default:
      return undefined;
  }
}
