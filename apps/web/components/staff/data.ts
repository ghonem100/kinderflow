'use client';

import type { StaffRole, components } from '@kf/contracts';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { usePlaces } from '@/components/children/data';
import { useViewer } from '@/components/roles';
import { ApiError } from '@/lib/api/error';
import { useApi } from '@/lib/api/provider';
import { STALE_TIME, queryKey, resourceKey } from '@/lib/api/query';

type Schemas = components['schemas'];
export type User = Schemas['User'];
export type RoleAssignment = Schemas['RoleAssignment'];
export type UserSession = Schemas['UserSession'];

/** What a role is bound to (RBAC §2.3). The API refuses any other place. */
export const PLACE_OF: Readonly<Record<StaffRole, 'branch' | 'classroom' | null>> = {
  OWNER: null,
  BRANCH_MANAGER: 'branch',
  ACCOUNTANT: null,
  RECEPTIONIST: 'branch',
  TEACHER: 'classroom',
};
export const isStaffRole = (role: string): role is StaffRole => role in PLACE_OF;

export function useUserKeys(id: string) {
  const { surface } = useViewer();
  const queries = useQueryClient();
  return {
    key: (part: 'record' | 'sessions') => queryKey(surface, 'users', { id, part }),
    /** Everything about people, and the classrooms, which name their teachers. */
    refresh: () =>
      Promise.all(
        ['users', 'classrooms'].map((resource) =>
          queries.invalidateQueries({ queryKey: resourceKey(surface, resource) }),
        ),
      ),
  };
}

export function useUser(id: string) {
  const api = useApi();
  const { key } = useUserKeys(id);
  return useQuery({
    queryKey: key('record'),
    queryFn: ({ signal }) => api.request('get', '/users/{id}', { params: { id }, signal }),
    select: ({ data }) => data,
  });
}

export function useSessions(id: string) {
  const api = useApi();
  const { key } = useUserKeys(id);
  return useQuery({
    queryKey: key('sessions'),
    queryFn: ({ signal }) => api.request('get', '/users/{id}/sessions', { params: { id }, signal }),
    select: ({ data }) => data,
  });
}

/** The roles that this person may give. The API decides, and says so in `assignable`. */
export function useAssignableRoles(): readonly StaffRole[] | undefined {
  const api = useApi();
  const { surface, can } = useViewer();
  return useQuery({
    queryKey: queryKey(surface, 'roles'),
    queryFn: ({ signal }) => api.request('get', '/roles', { signal }),
    select: ({ data }) =>
      data
        .filter(({ assignable }) => assignable)
        .map(({ role }) => role)
        .filter(isStaffRole),
    enabled: can('role:read'),
    staleTime: STALE_TIME.settings,
  }).data;
}

/**
 * Whether this person may change that one. A manager sees every colleague of the
 * branch and manages those whose roles are all ones that a manager may give.
 */
export function useManages() {
  const { is } = useViewer();
  const assignable = useAssignableRoles();
  return ({ roles }: User): boolean =>
    is('OWNER') ||
    roles.every(({ role }) => (assignable as readonly string[] | undefined)?.includes(role));
}

/** "Teacher: Sparrows, Nasr City". */
export function useRoleText() {
  const t = useTranslations('staff');
  const locale = useLocale();
  const { branches, classrooms } = usePlaces();
  const role = (code: string) => {
    const key = `roles.${code}` as Parameters<typeof t.has>[0];
    return t.has(key) ? t(key as never) : code;
  };
  const place = ({ branch_id, classroom_id }: RoleAssignment): string | null => {
    if (!branch_id && !classroom_id) return null;
    if (!branches || !classrooms) return '…';
    const room = classrooms.find(({ id }) => id === classroom_id);
    const branch = branches.find(({ id }) => id === (branch_id ?? room?.branch_id));
    const names = [room, branch].flatMap((found) => (found ? [found.name[locale]] : []));
    // Someone can also work in a branch that this manager does not see.
    return names.length > 0 ? names.join(t('comma')) : t('elsewhere');
  };
  return { role, place };
}

export const invitationIsOver = ({ status, invitation_expires_at: until }: User): boolean =>
  status === 'INVITED' && (until === null || Date.parse(until) <= Date.now());

/** What a refusal means on these pages, where the general text says too little. */
export function useStaffRefusal() {
  const t = useTranslations('staff.refused');
  return (
    error: Error | null,
    texts: Partial<
      Record<
        'DUPLICATE_RESOURCE' | 'STATE_TRANSITION_INVALID',
        'emailTaken' | 'hasRole' | 'lastOwner' | 'placeClosed'
      >
    >,
  ): string | undefined => {
    const text =
      error instanceof ApiError && error.code ? texts[error.code as keyof typeof texts] : undefined;
    return text && t(text);
  };
}
