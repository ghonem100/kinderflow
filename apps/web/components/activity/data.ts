'use client';

import type { components } from '@kf/contracts';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { useApi } from '@/lib/api/provider';
import { queryKey, resourceKey } from '@/lib/api/query';
import { useQueueState } from '@/lib/offline/provider';

type Schemas = components['schemas'];
export type ActivityEntry = Schemas['ActivityEntry'];
export type CareDue = Schemas['CareDue'];
export type DueMedication = Schemas['DueMedication'];

const REFRESH_MS = 60_000;

/** An entry changes what is due and what a report says, so all of it is asked for again. */
export function useRefreshActivities() {
  const queries = useQueryClient();
  return () =>
    Promise.all(
      ['activities', 'care', 'reports'].map((resource) =>
        queries.invalidateQueries({ queryKey: resourceKey('teacher', resource) }),
      ),
    );
}

/** Asks again once entries of this device have reached the server. */
export function useRefreshAfterSync() {
  const refresh = useRefreshActivities();
  const waiting = useQueueState(
    ({ events }) =>
      events.filter(
        ({ endpoint, status }) => endpoint === 'activity-entries' && status === 'queued',
      ).length,
  );
  const before = useRef(waiting);
  useEffect(() => {
    if (waiting < before.current) void refresh();
    before.current = waiting;
    // `refresh` is new on every render and always does the same.
  }, [waiting]);
}

/** Today's entries of a classroom, newest first. */
export function useDayLog(roomId: string, date: string) {
  const api = useApi();
  return useQuery({
    queryKey: queryKey('teacher', 'activities', { roomId, date }),
    queryFn: ({ signal }) =>
      api.request('get', '/classrooms/{id}/activity-entries', {
        params: { id: roomId },
        query: { 'filter[date]': date, limit: 100 },
        signal,
      }),
    select: ({ data }) => data,
    refetchInterval: REFRESH_MS,
    meta: { offline: true },
  });
}

/** Medication and gaps of today. Health data, so it is never kept on the device. */
export function useCareDue(roomId: string | undefined) {
  const api = useApi();
  return useQuery({
    queryKey: queryKey('teacher', 'care', { roomId }),
    queryFn: ({ signal }) =>
      api.request('get', '/classrooms/{id}/care-due', { params: { id: roomId ?? '' }, signal }),
    select: ({ data }) => data,
    enabled: roomId !== undefined,
    refetchInterval: REFRESH_MS,
  });
}
