'use client';

import type { components } from '@kf/contracts';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useApi } from '@/lib/api/provider';
import { queryKey } from '@/lib/api/query';

export type FeedDay = components['schemas']['FeedDay'];

const REFRESH_MS = 60_000;
/** A week of days is what fits a few screens. */
const DAYS = 7;

/**
 * A child's days. Health data (doses) and signed photo links are in it, so it is
 * never kept on the device.
 */
export function useFeed(childId: string) {
  const api = useApi();
  return useInfiniteQuery({
    queryKey: queryKey('parent', 'feed', { childId }),
    queryFn: ({ signal, pageParam }) =>
      api.request('get', '/children/{id}/feed', {
        params: { id: childId },
        query: { cursor: pageParam, limit: DAYS },
        signal,
      }),
    initialPageParam: null as string | null,
    getNextPageParam: ({ meta }) => meta.next_cursor,
    refetchInterval: REFRESH_MS,
  });
}

export function useArchive(childId: string) {
  const api = useApi();
  return useInfiniteQuery({
    queryKey: queryKey('parent', 'reports', { childId }),
    queryFn: ({ signal, pageParam }) =>
      api.request('get', '/children/{id}/daily-reports', {
        params: { id: childId },
        query: { cursor: pageParam },
        signal,
      }),
    initialPageParam: null as string | null,
    getNextPageParam: ({ meta }) => meta.next_cursor,
  });
}

export function useDayReport(childId: string, date: string) {
  const api = useApi();
  return useQuery({
    queryKey: queryKey('parent', 'reports', { childId, date }),
    queryFn: ({ signal }) =>
      api.request('get', '/children/{id}/daily-reports/{date}', {
        params: { id: childId, date },
        signal,
      }),
    select: ({ data }) => data,
  });
}
