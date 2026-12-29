'use client';

import type { components } from '@kf/contracts';
import { useQuery } from '@tanstack/react-query';
import { useAddressFilters } from '@/components/billing/data';
import { today } from '@/components/children/data';
import { useViewer } from '@/components/roles';
import { useApi } from '@/lib/api/provider';
import { queryKey } from '@/lib/api/query';

type Schemas = components['schemas'];
export type Overview = Schemas['AnalyticsOverview'];
export type Kpi = Schemas['Kpi'];
export type KpiCode = Schemas['KpiCode'];
export type BranchFigures = Schemas['BranchFigures'];
export type Alert = Schemas['Alert'];

export const RANGES = ['month', 'lastMonth', 'days30', 'days90'] as const;
export type Range = (typeof RANGES)[number];
const DAY_MS = 86_400_000;

/** The first and the last day of a range, counted from a calendar day. */
export function daysOf(range: Range, day: string): { from: string; to: string } {
  const shifted = (days: number) =>
    new Date(Date.parse(`${day}T00:00:00Z`) - days * DAY_MS).toISOString().slice(0, 10);
  if (range === 'days30') return { from: shifted(29), to: day };
  if (range === 'days90') return { from: shifted(89), to: day };
  if (range === 'month') return { from: `${day.slice(0, 7)}-01`, to: day };
  const last = shifted(Number(day.slice(8)));
  return { from: `${last.slice(0, 7)}-01`, to: last };
}

/** What the figures are about. It is in the address, so a link keeps it. */
export function useScope() {
  const { values, change } = useAddressFilters(['range', 'branch']);
  const range = RANGES.find((entry) => entry === values.range) ?? 'month';
  const { branch } = values;
  const href = (path: string, hash = '') => {
    const query = new URLSearchParams({
      ...(range === 'month' ? {} : { range }),
      ...(branch ? { branch } : {}),
    }).toString();
    return `${path}${query ? `?${query}` : ''}${hash && `#${hash}`}`;
  };
  return { range, branch, change, href };
}
export type Scope = Pick<ReturnType<typeof useScope>, 'range' | 'branch'>;

/** The server keeps an answer for a minute, so asking earlier brings nothing. */
const FRESH = { staleTime: 60_000, refetchInterval: 5 * 60_000 } as const;
const RESOURCE = 'analytics';

function useFilters({ range, branch }: Scope) {
  const { from, to } = daysOf(range, today());
  return { 'filter[branch_id]': branch || null, 'filter[from]': from, 'filter[to]': to };
}

export function useOverview(scope: Scope) {
  const api = useApi();
  const { surface } = useViewer();
  const query = useFilters(scope);
  return useQuery({
    ...FRESH,
    queryKey: queryKey(surface, RESOURCE, { of: 'overview', ...query }),
    queryFn: ({ signal }) => api.request('get', '/analytics/overview', { signal, query }),
    select: ({ data }) => data,
  });
}

export function useAttendanceTrends(scope: Scope) {
  const api = useApi();
  const { surface } = useViewer();
  const query = useFilters(scope);
  return useQuery({
    ...FRESH,
    queryKey: queryKey(surface, RESOURCE, { of: 'attendance', ...query }),
    queryFn: ({ signal }) => api.request('get', '/analytics/attendance-trends', { signal, query }),
    select: ({ data }) => data,
  });
}

export function useEngagement(scope: Scope) {
  const api = useApi();
  const { surface } = useViewer();
  const query = useFilters(scope);
  return useQuery({
    ...FRESH,
    queryKey: queryKey(surface, RESOURCE, { of: 'engagement', ...query }),
    queryFn: ({ signal }) => api.request('get', '/analytics/engagement', { signal, query }),
    select: ({ data }) => data,
  });
}

export function useRevenueTrends(branch: string, months: number) {
  const api = useApi();
  const { surface } = useViewer();
  return useQuery({
    ...FRESH,
    queryKey: queryKey(surface, RESOURCE, { of: 'revenue', branch, months }),
    queryFn: ({ signal }) =>
      api.request('get', '/analytics/revenue-trends', {
        signal,
        query: { 'filter[branch_id]': branch || null, 'filter[months]': months },
      }),
    select: ({ data }) => data,
  });
}

export function useOpenBalances(branch: string) {
  const api = useApi();
  const { surface } = useViewer();
  return useQuery({
    ...FRESH,
    queryKey: queryKey(surface, RESOURCE, { of: 'aging', branch }),
    queryFn: ({ signal }) =>
      api.request('get', '/analytics/aging', {
        signal,
        query: { 'filter[branch_id]': branch || null },
      }),
    select: ({ data }) => data,
  });
}

/** The latest entry that has a figure. */
export const lastKnown = <T>(
  entries: readonly T[],
  value: (entry: T) => number | null,
): T | undefined => [...entries].reverse().find((entry) => value(entry) !== null);
