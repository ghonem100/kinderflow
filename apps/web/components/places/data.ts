'use client';

import type { components } from '@kf/contracts';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useViewer } from '@/components/roles';
import { useApi } from '@/lib/api/provider';
import { queryKey, resourceKey } from '@/lib/api/query';

type Schemas = components['schemas'];
export type Branch = Schemas['Branch'];
export type Classroom = Schemas['Classroom'];
export type Roster = Schemas['ClassroomRoster'];

/** The keys start like those of `usePlaces`, so a change shows in every list and field. */
export function useRefreshPlaces() {
  const queries = useQueryClient();
  const { surface } = useViewer();
  return () =>
    Promise.all(
      ['branches', 'classrooms'].map((resource) =>
        queries.invalidateQueries({ queryKey: resourceKey(surface, resource) }),
      ),
    );
}

export function useBranch(id: string) {
  const api = useApi();
  const { surface } = useViewer();
  return useQuery({
    queryKey: queryKey(surface, 'branches', { id }),
    queryFn: ({ signal }) => api.request('get', '/branches/{id}', { params: { id }, signal }),
    select: ({ data }) => data,
  });
}

export function useClassroom(id: string) {
  const api = useApi();
  const { surface } = useViewer();
  return useQuery({
    queryKey: queryKey(surface, 'classrooms', { id }),
    queryFn: ({ signal }) => api.request('get', '/classrooms/{id}', { params: { id }, signal }),
    select: ({ data }) => data,
  });
}

/** Holds health alerts, so it is never kept on the device. */
export function useClassroomRoster(id: string) {
  const api = useApi();
  const { surface } = useViewer();
  return useQuery({
    queryKey: queryKey(surface, 'classrooms', { id, roster: true }),
    queryFn: ({ signal }) =>
      api.request('get', '/classrooms/{id}/roster', { params: { id }, signal }),
    select: ({ data }) => data,
  });
}
