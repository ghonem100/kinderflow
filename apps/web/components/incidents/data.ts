'use client';

import type { components } from '@kf/contracts';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { useBranchZone } from '@/components/attendance/manager/data';
import { useViewer } from '@/components/roles';
import { useApi } from '@/lib/api/provider';
import { queryKey, resourceKey } from '@/lib/api/query';

type Schemas = components['schemas'];
export type Incident = Schemas['Incident'];
export type IncidentReview = Schemas['IncidentReview'];
export const TYPES = [
  'FALL',
  'INJURY',
  'BITE',
  'ALLERGY',
  'ILLNESS',
  'BEHAVIOR',
  'OTHER',
] as const satisfies readonly Schemas['IncidentType'][];
export const SEVERITIES = [
  'MINOR',
  'SERIOUS',
] as const satisfies readonly Schemas['IncidentSeverity'][];

const RESOURCE = 'incidents';
const REFRESH_MS = 60_000;
/** The family is told by the worker, moments after the approval. */
const TELLING_MS = 3_000;

export interface IncidentFilter {
  readonly 'filter[waiting]'?: true;
  readonly 'filter[unacknowledged]'?: true;
  readonly 'filter[child_id]'?: string;
}

/** Health data of a child, so it is never kept on the device. */
export function useIncidents(filter: IncidentFilter) {
  const api = useApi();
  const { surface } = useViewer();
  return useInfiniteQuery({
    queryKey: queryKey(surface, RESOURCE, { ...filter }),
    queryFn: ({ signal, pageParam }) =>
      api.request('get', '/incidents', { signal, query: { ...filter, cursor: pageParam } }),
    initialPageParam: null as string | null,
    getNextPageParam: ({ meta }) => meta.next_cursor,
    refetchInterval: REFRESH_MS,
  });
}

export function useIncident(id: string) {
  const api = useApi();
  const { surface } = useViewer();
  const queries = useQueryClient();
  const key = queryKey(surface, RESOURCE, { id });
  return {
    query: useQuery({
      queryKey: key,
      queryFn: ({ signal }) => api.request('get', '/incidents/{id}', { params: { id }, signal }),
      select: ({ data }) => data,
      refetchInterval: ({ state }) =>
        state.data?.data.status === 'APPROVED' ? TELLING_MS : REFRESH_MS,
    }),
    /** Every change answers with the whole record, and can move it between the lists. */
    put: (answer: { data: Incident }) => {
      queries.setQueryData(key, answer);
      return queries.invalidateQueries({
        queryKey: resourceKey(surface, RESOURCE),
        predicate: ({ queryKey: other }) => JSON.stringify(other) !== JSON.stringify(key),
      });
    },
  };
}

export function useRefreshIncidents() {
  const { surface } = useViewer();
  const queries = useQueryClient();
  return () => queries.invalidateQueries({ queryKey: resourceKey(surface, RESOURCE) });
}

export const isWaiting = ({ status }: Incident): boolean =>
  status === 'FILED' || status === 'UNDER_REVIEW';

/** BR-14: a serious incident is closed only after a guardian was reached by phone. */
export const needsCall = ({ severity, review }: Incident): boolean =>
  severity === 'SERIOUS' && !review?.contacts.some(({ outcome }) => outcome === 'REACHED');

const HOUR_MS = 3_600_000;
/** After this long a waiting incident is marked as late. The documents name no limit. */
export const REVIEW_WITHIN_MS = { MINOR: 24 * HOUR_MS, SERIOUS: HOUR_MS } as const;

/** The clock of the branch, or of the nursery's country for a family. */
export function useIncidentZone(): (incident: Incident) => string {
  const zone = useBranchZone();
  return ({ review }) => zone(review?.branch_id);
}
