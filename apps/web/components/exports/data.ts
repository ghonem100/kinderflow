'use client';

import type { components } from '@kf/contracts';
import { useInfiniteQuery } from '@tanstack/react-query';
import { useViewer } from '@/components/roles';
import { useApi } from '@/lib/api/provider';
import { queryKey } from '@/lib/api/query';

export type DataExport = components['schemas']['DataExport'];

/** The API takes 92 days at most, both ends included. */
export const MAX_DAYS = 92;
export const daysIn = (from: string, to: string): number =>
  Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1;

/** Newest first. While one is being made, asks again until it is there. */
export function useExports() {
  const api = useApi();
  const { surface } = useViewer();
  return useInfiniteQuery({
    queryKey: queryKey(surface, 'exports'),
    queryFn: ({ signal, pageParam }) =>
      api.request('get', '/analytics/exports', { signal, query: { cursor: pageParam } }),
    initialPageParam: null as string | null,
    getNextPageParam: ({ meta }) => meta.next_cursor,
    refetchInterval: ({ state }) =>
      state.data?.pages.some(({ data }) => data.some(({ status }) => status === 'pending'))
        ? 5_000
        : false,
  });
}
