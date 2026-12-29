'use client';

import type { components } from '@kf/contracts';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { useApi } from '@/lib/api/provider';
import { queryKey, resourceKey } from '@/lib/api/query';
import type { Surface } from '@/lib/surfaces';

export type Notification = components['schemas']['Notification'];

const REFRESH_MS = 60_000;

/**
 * How many are unread. Asked for every minute and when the app comes back to the
 * front: an iPhone shows no push for a page, so this is what people there rely on (TD-02).
 */
export function useUnreadCount(surface: Surface): number {
  const api = useApi();
  const { data } = useQuery({
    queryKey: queryKey(surface, 'notifications', { count: true }),
    queryFn: ({ signal }) =>
      api.request('get', '/notifications', {
        query: { 'filter[unread]': true, limit: 1 },
        signal,
      }),
    select: ({ meta }) => meta.unread_count,
    refetchInterval: REFRESH_MS,
  });
  return data ?? 0;
}

export function useInbox(surface: Surface) {
  const api = useApi();
  return useInfiniteQuery({
    queryKey: queryKey(surface, 'notifications', { list: true }),
    queryFn: ({ signal, pageParam }) =>
      api.request('get', '/notifications', { query: { cursor: pageParam }, signal }),
    initialPageParam: null as string | null,
    getNextPageParam: ({ meta }) => meta.next_cursor,
    refetchInterval: REFRESH_MS,
  });
}

/** Safety alerts that nobody confirmed yet, wherever they are in the list. */
export function useSafetyAlerts(surface: Surface) {
  const api = useApi();
  return useQuery({
    queryKey: queryKey(surface, 'notifications', { alerts: true }),
    queryFn: ({ signal }) =>
      api.request('get', '/notifications', {
        query: { 'filter[unacknowledged]': true, limit: 100 },
        signal,
      }),
    select: ({ data }) => data,
    refetchInterval: REFRESH_MS,
  });
}

export function useMarkRead(surface: Surface) {
  const api = useApi();
  const queries = useQueryClient();
  return async (ids: string[]) => {
    await api.request('post', '/notifications/mark-read', { body: { ids } });
    await queries.invalidateQueries({ queryKey: resourceKey(surface, 'notifications') });
  };
}

export function useAcknowledge(surface: Surface) {
  const api = useApi();
  const queries = useQueryClient();
  return async (id: string) => {
    await api.request('post', '/notifications/{id}/acknowledge', { params: { id } });
    await queries.invalidateQueries({ queryKey: resourceKey(surface, 'notifications') });
  };
}
