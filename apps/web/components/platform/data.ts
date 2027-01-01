'use client';

import type { components } from '@kf/contracts';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNow } from '@/components/attendance/parts';
import { readAll } from '@/components/children/data';
import { useApi } from '@/lib/api/provider';
import { queryKey, resourceKey } from '@/lib/api/query';

type Schemas = components['schemas'];
export type TenantDetail = Schemas['PlatformTenantDetail'];
export type TenantHealth = Schemas['TenantHealth'];
export type Owner = Schemas['PlatformOwner'];
export type Grant = Schemas['BreakGlassGrant'];
export type Flag = Schemas['PlatformFlag'];
export type TenantExport = Schemas['TenantExport'];

export type Resource = 'tenants' | 'health' | 'flags' | 'grants' | 'tenant-exports';
const key = (resource: Resource, params: Readonly<Record<string, unknown>> = {}) =>
  queryKey('platform', resource, params);

export function useRefresh() {
  const queries = useQueryClient();
  return (resource: Resource) =>
    queries.invalidateQueries({ queryKey: resourceKey('platform', resource) });
}

export function useTenant(id: string) {
  const api = useApi();
  return useQuery({
    queryKey: key('tenants', { id }),
    queryFn: ({ signal }) =>
      api.request('get', '/platform/tenants/{id}', { params: { id }, signal }),
    select: ({ data }) => data,
  });
}

export function useSetup(id: string) {
  const api = useApi();
  return useQuery({
    queryKey: key('tenants', { id, setup: true }),
    queryFn: ({ signal }) =>
      api.request('get', '/platform/tenants/{id}/setup', { params: { id }, signal }),
    select: ({ data }) => data,
  });
}

export function useOwners(id: string) {
  const api = useApi();
  return useQuery({
    queryKey: key('tenants', { id, owners: true }),
    queryFn: ({ signal }) =>
      api.request('get', '/platform/tenants/{id}/owners', { params: { id }, signal }),
    select: ({ data }) => data,
  });
}

/** Every nursery, for a field that chooses one. */
export function useTenantNames() {
  const api = useApi();
  return useQuery({
    queryKey: key('tenants', { all: true }),
    queryFn: ({ signal }) =>
      readAll((cursor) =>
        api.request('get', '/platform/tenants', { signal, query: { limit: 100, cursor } }),
      ),
  });
}

export function useHealth() {
  const api = useApi();
  return useInfiniteQuery({
    queryKey: key('health'),
    queryFn: ({ signal, pageParam }) =>
      api.request('get', '/platform/health', { signal, query: { cursor: pageParam } }),
    initialPageParam: null as string | null,
    getNextPageParam: ({ meta }) => meta.next_cursor,
    refetchInterval: 60_000,
  });
}

export function useFlags() {
  const api = useApi();
  return useQuery({
    queryKey: key('flags'),
    queryFn: ({ signal }) => api.request('get', '/platform/feature-flags', { signal }),
    select: ({ data }) => data,
  });
}

export function useGrants() {
  const api = useApi();
  return useInfiniteQuery({
    queryKey: key('grants', { list: true }),
    queryFn: ({ signal, pageParam }) =>
      api.request('get', '/platform/break-glass', { signal, query: { cursor: pageParam } }),
    initialPageParam: null as string | null,
    getNextPageParam: ({ meta }) => meta.next_cursor,
    refetchInterval: 60_000,
  });
}

/** The grant of this person for one nursery, or null. */
export function useMyGrant(tenantId: string) {
  const api = useApi();
  return useQuery({
    queryKey: key('grants', { tenant: tenantId }),
    queryFn: ({ signal }) =>
      api.request('get', '/platform/break-glass', {
        signal,
        query: { 'filter[tenant_id]': tenantId, 'filter[status]': 'active' },
      }),
    select: ({ data, meta }) => ({
      grant: data.find(({ is_mine }) => is_mine) ?? null,
      serverTime: meta.server_time,
    }),
  });
}

export function useGrant(id: string) {
  const api = useApi();
  return useQuery({
    queryKey: key('grants', { id }),
    queryFn: ({ signal }) =>
      api.request('get', '/platform/break-glass/{id}', { params: { id }, signal }),
    refetchInterval: 60_000,
  });
}

export function useTenantExports(tenantId: string) {
  const api = useApi();
  return useInfiniteQuery({
    queryKey: key('tenant-exports', { tenantId }),
    queryFn: ({ signal, pageParam }) =>
      api.request('get', '/platform/tenants/{id}/exports', {
        params: { id: tenantId },
        signal,
        query: { cursor: pageParam },
      }),
    initialPageParam: null as string | null,
    getNextPageParam: ({ meta }) => meta.next_cursor,
    refetchInterval: ({ state }) =>
      state.data?.pages.some(({ data }) => data.some(({ status }) => status === 'pending'))
        ? 5_000
        : false,
  });
}

/**
 * How long a grant still runs, by the clock of the server: the clock of the
 * device may be wrong. `askedAt` is when the answer with `serverTime` arrived.
 */
export function useTimeLeft(grant: Grant, serverTime: string, askedAt: number): number {
  const now = useNow(1_000);
  if (grant.status !== 'active') return 0;
  const server = Date.parse(serverTime) + Math.max(0, now - askedAt);
  return Math.max(0, Date.parse(grant.expires_at) - server);
}

/** `1:04:09`, or `4:09` in the last hour. */
export function clockOf(ms: number): string {
  const seconds = Math.ceil(ms / 1_000);
  const two = (value: number) => String(value).padStart(2, '0');
  const [hours, minutes] = [Math.floor(seconds / 3_600), Math.floor(seconds / 60) % 60];
  return hours > 0
    ? `${hours}:${two(minutes)}:${two(seconds % 60)}`
    : `${minutes}:${two(seconds % 60)}`;
}
