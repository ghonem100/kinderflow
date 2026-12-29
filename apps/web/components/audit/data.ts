'use client';

import type { components } from '@kf/contracts';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { readAll } from '@/components/children/data';
import { useViewer } from '@/components/roles';
import { useApi } from '@/lib/api/provider';
import { STALE_TIME, queryKey } from '@/lib/api/query';
import { fromLocalInput } from '@/lib/attendance/view';

export type AuditEntry = components['schemas']['AuditEntry'];

export const AUDIT_FILTERS = ['about', 'action', 'who', 'from', 'to'] as const;
export type AuditFilters = Readonly<Record<(typeof AUDIT_FILTERS)[number], string>>;

/** Days are the nursery's. One page covers every branch, so there is one clock. */
export const AUDIT_ZONE = 'Africa/Cairo';
/** An open end still needs a time on both sides of the slash. */
const EARLIEST = '2020-01-01';
const LATEST = '2099-12-31';

/** The days of the filter as two moments: the first included, the second not. */
export function rangeOf({ from, to }: Pick<AuditFilters, 'from' | 'to'>): string | null {
  if (!from && !to) return null;
  const next = new Date(`${to || LATEST}T00:00:00Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  const start = (day: string) => fromLocalInput(`${day}T00:00`, AUDIT_ZONE);
  return `${start(from || EARLIEST)}/${start(next.toISOString().slice(0, 10))}`;
}

export const daysAreOrdered = ({ from, to }: Pick<AuditFilters, 'from' | 'to'>): boolean =>
  !from || !to || from <= to;

/**
 * Reading the log is written to the log (RBAC §6), so nothing here asks again by
 * itself: only a filter, "more" and "refresh" send a request.
 */
export function useAuditLog(filters: AuditFilters) {
  const api = useApi();
  const { surface } = useViewer();
  return useInfiniteQuery({
    queryKey: queryKey(surface, 'audit-log', { ...filters }),
    queryFn: ({ signal, pageParam }) =>
      api.request('get', '/audit-log', {
        signal,
        query: {
          cursor: pageParam,
          'filter[entity_type]': filters.about || null,
          'filter[action]': filters.action || null,
          'filter[actor_id]': filters.who || null,
          'filter[range]': rangeOf(filters),
        },
      }),
    initialPageParam: null as string | null,
    getNextPageParam: ({ meta }) => meta.next_cursor,
    enabled: daysAreOrdered(filters),
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
}

/** The people to filter by. An accountant may list only themselves, and gets no such filter. */
export function useStaff() {
  const api = useApi();
  const { surface, can } = useViewer();
  return useQuery({
    queryKey: queryKey(surface, 'users', { all: true }),
    queryFn: ({ signal }) =>
      readAll((cursor) => api.request('get', '/users', { signal, query: { limit: 100, cursor } })),
    enabled: can('user:update'),
    staleTime: STALE_TIME.settings,
  });
}
