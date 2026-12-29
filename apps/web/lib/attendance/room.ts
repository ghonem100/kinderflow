'use client';

import { useLocale } from 'next-intl';
import { useMemo } from 'react';
import { useStore } from 'zustand';
import { createStore } from 'zustand/vanilla';
import { useRoster } from './provider';
import type { RosterChild } from './types';

/** The classroom a teacher of several looks at. It stays the same from page to page. */
const asked = createStore<{ readonly id: string | null }>(() => ({ id: null }));

export function useRoom() {
  const locale = useLocale();
  const classrooms = useRoster(({ header }) => header?.classrooms) ?? [];
  const everyone = useRoster((state) => state.children);
  const id = useStore(asked, (state) => state.id);
  // A classroom may be taken from the teacher while this page is open.
  const room = classrooms.find((entry) => entry.id === id) ?? classrooms[0];
  const roomId = room?.id;
  const children = useMemo<readonly RosterChild[]>(
    () =>
      [...everyone.values()]
        .filter(({ classroom_id }) => !roomId || classroom_id === roomId)
        // By name only: a child who arrives must not move under the teacher's thumb.
        .sort((a, b) => a.name[locale].localeCompare(b.name[locale], locale)),
    [everyone, roomId, locale],
  );
  return { classrooms, room, children, choose: (next: string) => asked.setState({ id: next }) };
}
