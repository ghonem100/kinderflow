'use client';

import type { components } from '@kf/contracts';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { useApi } from '@/lib/api/provider';
import { STALE_TIME, queryKey, resourceKey } from '@/lib/api/query';
import { useViewer } from '@/components/roles';

type Schemas = components['schemas'];
export type Child = Schemas['Child'];
export type ChildFull = Schemas['ChildFull'];
export type ChildAlert = Schemas['ChildAlert'];
export type ChildGuardian = Schemas['ChildGuardian'];
export type MedicalRecord = Schemas['MedicalRecord'];
export type ConsentSet = Schemas['ConsentSet'];
export type ChildDocument = Schemas['ChildDocument'];
export type AuthorizedPickup = Schemas['AuthorizedPickup'];

/** `If-Match` takes the version in double quotes (API Contract §1). */
export const versionTag = (version: number): string => `"${version}"`;

/** The parts of a child's record, each its own request and permission. */
type Part =
  'record' | 'guardians' | 'pickups' | 'medical' | 'medications' | 'consents' | 'documents';

export function useChildKeys(id: string) {
  const { surface } = useViewer();
  const queries = useQueryClient();
  return {
    key: (part: Part, params: Readonly<Record<string, unknown>> = {}) =>
      queryKey(surface, 'child', { id, part, ...params }),
    /** Everything shown about children, since one change often shows in several places. */
    refresh: () =>
      Promise.all(
        ['child', 'children', 'approvals'].map((resource) =>
          queries.invalidateQueries({ queryKey: resourceKey(surface, resource) }),
        ),
      ),
  };
}

export function useChild(id: string) {
  const api = useApi();
  const { key } = useChildKeys(id);
  return useQuery({
    queryKey: key('record'),
    queryFn: ({ signal }) => api.request('get', '/children/{id}', { params: { id }, signal }),
    select: ({ data }) => data,
  });
}

export function useGuardians(id: string) {
  const api = useApi();
  const { key } = useChildKeys(id);
  return useQuery({
    queryKey: key('guardians'),
    queryFn: ({ signal }) =>
      api.request('get', '/children/{id}/guardians', { params: { id }, signal }),
    select: ({ data }) => data,
  });
}

const PAGE = 100;

/** Reads every page. For short lists only: a nursery has few branches and classrooms. */
export async function readAll<T>(
  read: (cursor: string | null) => Promise<{
    data: T[];
    meta: { next_cursor: string | null };
  }>,
): Promise<T[]> {
  const rows: T[] = [];
  let cursor: string | null = null;
  do {
    const page = await read(cursor);
    rows.push(...page.data);
    cursor = page.meta.next_cursor;
  } while (cursor);
  return rows;
}

/** The branches and classrooms the person may see, and their names. */
export function usePlaces() {
  const api = useApi();
  const locale = useLocale();
  const { surface, can } = useViewer();
  const branches = useQuery({
    queryKey: queryKey(surface, 'branches', { all: true }),
    queryFn: ({ signal }) =>
      readAll((cursor) =>
        api.request('get', '/branches', { signal, query: { limit: PAGE, cursor } }),
      ),
    enabled: can('branch:read'),
    staleTime: STALE_TIME.settings,
  });
  const classrooms = useQuery({
    queryKey: queryKey(surface, 'classrooms', { all: true }),
    queryFn: ({ signal }) =>
      readAll((cursor) =>
        api.request('get', '/classrooms', { signal, query: { limit: PAGE, cursor } }),
      ),
    // A family's answer carries the names, and a parent may not read the list.
    enabled: surface !== 'parent',
    staleTime: STALE_TIME.settings,
  });
  const nameIn = (rows: readonly { id: string; name: Schemas['LocalizedText'] }[] | undefined) => {
    const names = new Map(rows?.map((row) => [row.id, row.name[locale]]));
    return (id: string | null) => (id ? (names.get(id) ?? '…') : null);
  };
  return {
    branches: branches.data,
    classrooms: classrooms.data,
    error: branches.error ?? classrooms.error,
    retry: () => void Promise.all([branches.refetch(), classrooms.refetch()]),
    branchName: nameIn(branches.data),
    classroomName: nameIn(classrooms.data),
  };
}

/** Where a child is. A family's answer carries the names; staff look them up. */
export function usePlaceOf(child: Child) {
  const locale = useLocale();
  const { branchName, classroomName } = usePlaces();
  return child.view === 'family'
    ? { branch: child.branch_name[locale], classroom: child.classroom_name?.[locale] ?? null }
    : { branch: branchName(child.branch_id), classroom: classroomName(child.classroom_id) };
}

/** A calendar day as `YYYY-MM-DD`, where the nursery is. */
export const today = (): string =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date());

/** Whole years and months between two calendar days. */
export function ageOn(born: string, day: string): { years: number; months: number } {
  const [y = 0, m = 0, d = 0] = born.split('-').map(Number);
  const [year = 0, month = 0, date = 0] = day.split('-').map(Number);
  const total = Math.max(0, (year - y) * 12 + (month - m) - (date < d ? 1 : 0));
  return { years: Math.floor(total / 12), months: total % 12 };
}

/** "3 years, 2 months", from months. */
export function useMonths() {
  const t = useTranslations('children');
  return (total: number): string => {
    const [years, months] = [Math.floor(total / 12), total % 12];
    if (years === 0) return t('ageMonths', { months });
    if (months === 0) return t('ageYears', { years });
    return t('ageBoth', { years: t('ageYears', { years }), months: t('ageMonths', { months }) });
  };
}

export function useAge() {
  const text = useMonths();
  return (born: string): string => {
    const { years, months } = ageOn(born, today());
    return text(years * 12 + months);
  };
}
