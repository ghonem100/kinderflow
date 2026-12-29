'use client';

import type { components } from '@kf/contracts';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useViewer } from '@/components/roles';
import { useApi } from '@/lib/api/provider';
import { queryKey, resourceKey } from '@/lib/api/query';

type Schemas = components['schemas'];
export type DailyReport = Schemas['DailyReport'];
export type ReportSummary = Schemas['DailyReportSummary'];
export type PublishedReport = Schemas['PublishedReport'];
export type ReportContent = Schemas['ReportContent'];
export type MediaRef = Schemas['MediaRef'];

/** Drafts are written while the page is open. */
const REFRESH_MS = 60_000;

export function useReportQueue(classroomId: string | undefined, date: string) {
  const api = useApi();
  const { surface } = useViewer();
  return useQuery({
    queryKey: queryKey(surface, 'reports', { classroomId, date }),
    // A classroom fits in one page.
    queryFn: ({ signal }) =>
      api.request('get', '/daily-reports', {
        signal,
        query: { 'filter[date]': date, 'filter[classroom_id]': classroomId, limit: 100 },
      }),
    select: ({ data }) => data,
    enabled: classroomId !== undefined,
    refetchInterval: REFRESH_MS,
  });
}

export function useReport(id: string) {
  const api = useApi();
  const { surface } = useViewer();
  const queries = useQueryClient();
  const key = queryKey(surface, 'reports', { id });
  return {
    query: useQuery({
      queryKey: key,
      queryFn: ({ signal }) =>
        api.request('get', '/daily-reports/{id}', { params: { id }, signal }),
      select: ({ data }) => data,
    }),
    /** Every change answers with the whole report. */
    put: (answer: { data: DailyReport }) => {
      queries.setQueryData(key, answer);
      return queries.invalidateQueries({
        queryKey: resourceKey(surface, 'reports'),
        predicate: ({ queryKey: other }) => JSON.stringify(other) !== JSON.stringify(key),
      });
    },
  };
}
