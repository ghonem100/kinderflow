'use client';

import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { useStore } from 'zustand';
import { useApi } from '@/lib/api/provider';
import { STALE_TIME, queryKey } from '@/lib/api/query';
import { adopt, authState, followSignOut } from '@/lib/auth/session';
import { browserSession, encodeSession } from '@/lib/session';
import { accessFor, type Surface } from '@/lib/surfaces';
import { ReloginDialog } from './relogin-dialog';

/**
 * Checks the shell on screen against `/auth/me` and follows a change: new roles
 * draw the navigation again, and a surface that is no longer theirs is left.
 */
export function SessionKeeper({ surface }: { surface: Surface }) {
  const api = useApi();
  const router = useRouter();
  const expired = useStore(authState, (state) => state.expired);
  const { data } = useQuery({
    queryKey: queryKey(surface, 'me'),
    queryFn: ({ signal }) => api.request('get', '/auth/me', { signal }),
    staleTime: STALE_TIME.settings,
  });
  const user = data?.data;

  useEffect(() => followSignOut(), []);

  useEffect(() => {
    if (!user) return;
    const shown = browserSession();
    void adopt(user).then((session) => {
      if (!session || !accessFor(session.roles, surface)) window.location.replace('/');
      else if (!shown || encodeSession(shown) !== encodeSession(session)) router.refresh();
    });
  }, [user, surface, router]);

  return expired ? <ReloginDialog /> : null;
}
