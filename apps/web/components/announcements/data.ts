'use client';

import type { components } from '@kf/contracts';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { usePlaces } from '@/components/children/data';
import { useViewer } from '@/components/roles';
import { useApi } from '@/lib/api/provider';
import { queryKey, resourceKey } from '@/lib/api/query';

type Schemas = components['schemas'];
export type Announcement = Schemas['Announcement'];
type Language = 'ar' | 'en';

const RESOURCE = 'announcements';

export function useAnnouncements(status?: Announcement['status']) {
  const api = useApi();
  const { surface } = useViewer();
  return useInfiniteQuery({
    queryKey: queryKey(surface, RESOURCE, { status }),
    queryFn: ({ signal, pageParam }) =>
      api.request('get', '/announcements', {
        signal,
        query: { 'filter[status]': status, cursor: pageParam },
      }),
    initialPageParam: null as string | null,
    getNextPageParam: ({ meta }) => meta.next_cursor,
  });
}

export function useAnnouncement(id: string) {
  const api = useApi();
  const { surface } = useViewer();
  return useQuery({
    queryKey: queryKey(surface, RESOURCE, { id }),
    queryFn: ({ signal }) => api.request('get', '/announcements/{id}', { params: { id }, signal }),
    select: ({ data }) => data,
  });
}

export function useRefreshAnnouncements() {
  const { surface } = useViewer();
  const queries = useQueryClient();
  return () => queries.invalidateQueries({ queryKey: resourceKey(surface, RESOURCE) });
}

/** The reader's language, or the other one when it is not written. */
export function useShown(): (content: Announcement['content']) => {
  readonly language: Language;
  readonly title: string;
  readonly body: string;
} {
  const locale = useLocale();
  return (content) => {
    const language = content[locale] ? locale : locale === 'ar' ? 'en' : 'ar';
    return { language, ...(content[language] ?? { title: '', body: '' }) };
  };
}

export const directionOf = (language: Language) => (language === 'ar' ? 'rtl' : 'ltr');

/** "Families of Sparrows · Nasr City". */
export function useAudience(): (audience: Announcement['audience']) => string {
  const t = useTranslations('announcements');
  const { branchName, classroomName } = usePlaces();
  return ({ branch_id, classroom_id }) => {
    const place = [classroomName(classroom_id), branchName(branch_id)].filter(
      (name) => name && name !== '…',
    );
    return branch_id || classroom_id
      ? t('familiesOf', { place: place.join(' · ') || '…' })
      : t('everyone');
  };
}
