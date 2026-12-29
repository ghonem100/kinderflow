'use client';

import type { components } from '@kf/contracts';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { useViewer } from '@/components/roles';
import { useApi } from '@/lib/api/provider';
import { queryKey, resourceKey } from '@/lib/api/query';

type Schemas = components['schemas'];
export type Conversation = Schemas['Conversation'];
export type Message = Schemas['Message'];
export type MessageContact = Schemas['MessageContact'];

const RESOURCE = 'conversations';
const MESSAGES = 'messages';
const REFRESH_MS = 60_000;
/** An open conversation. Push may be off, and an iPhone shows none for a page (TD-02). */
const OPEN_REFRESH_MS = 10_000;

export function useConversations() {
  const api = useApi();
  const { surface } = useViewer();
  return useInfiniteQuery({
    queryKey: queryKey(surface, RESOURCE, { list: true }),
    queryFn: ({ signal, pageParam }) =>
      api.request('get', '/conversations', { signal, query: { cursor: pageParam } }),
    initialPageParam: null as string | null,
    getNextPageParam: ({ meta }) => meta.next_cursor,
    refetchInterval: REFRESH_MS,
  });
}

/** Asked for again every minute, because the quiet hours and an escalation begin and end by themselves. */
export function useConversation(id: string) {
  const api = useApi();
  const { surface } = useViewer();
  return useQuery({
    queryKey: queryKey(surface, RESOURCE, { id }),
    queryFn: ({ signal }) => api.request('get', '/conversations/{id}', { params: { id }, signal }),
    select: ({ data }) => data,
    refetchInterval: REFRESH_MS,
  });
}

/**
 * The messages, newest first. The API records every view of someone who takes no part
 * (SEC-MSG-001), so for them the page asks once and does not refresh by itself.
 */
export function useMessages({ id, content_access }: Conversation) {
  const api = useApi();
  const { surface } = useViewer();
  const live = content_access === 'participant';
  return useInfiniteQuery({
    queryKey: queryKey(surface, MESSAGES, { id }),
    queryFn: ({ signal, pageParam }) =>
      api.request('get', '/conversations/{id}/messages', {
        params: { id },
        query: { cursor: pageParam },
        signal,
      }),
    initialPageParam: null as string | null,
    getNextPageParam: ({ meta }) => meta.next_cursor,
    refetchInterval: live ? OPEN_REFRESH_MS : false,
    refetchOnWindowFocus: live,
    refetchOnReconnect: live,
    // Nothing of a private conversation stays in memory after its page.
    gcTime: 0,
  });
}

export function useRefreshMessages() {
  const { surface } = useViewer();
  const queries = useQueryClient();
  return () =>
    Promise.all(
      [RESOURCE, MESSAGES].map((resource) =>
        queries.invalidateQueries({ queryKey: resourceKey(surface, resource) }),
      ),
    );
}

/** Whom this person may write to about a child (KF-S5-COMM-002). */
export function useContacts(childId: string) {
  const api = useApi();
  const { surface } = useViewer();
  return useQuery({
    queryKey: queryKey(surface, 'message-contacts', { childId }),
    queryFn: ({ signal }) =>
      api.request('get', '/children/{id}/message-contacts', { params: { id: childId }, signal }),
    select: ({ data }) => data,
  });
}
