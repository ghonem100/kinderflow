'use client';

import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useStore } from 'zustand';
import { useApi } from '../api/provider';
import type { Api } from '../api/client';
import { authState } from '../auth/session';
import { QueueContext } from '../offline/provider';
import { createWriteQueue, finalResult } from '../offline/queue';
import { browserSession } from '../session';
import { ROLE_ACCESS, isRole } from '../surfaces';
import { attendanceApi } from './api';
import { createRecorder, type Recorder } from './record';
import { createRoster, type Roster, type RosterState, type RosterSurface } from './roster';
import { childNow, type ChildNow } from './view';
import type { RosterChild, RosterToday } from './types';

interface Attendance {
  readonly roster: Roster;
  readonly record: Recorder;
}

const AttendanceContext = createContext<Attendance | null>(null);

function useAttendance(): Attendance {
  const attendance = useContext(AttendanceContext);
  if (!attendance) throw new Error('Attendance hooks must be used inside AttendanceProvider');
  return attendance;
}

export const useRoster = <T,>(select: (state: RosterState) => T): T =>
  useStore(useAttendance().roster.store, select);
export const useRosterActions = (): Pick<Roster, 'refresh' | 'choose'> => useAttendance().roster;
export const useRecorder = (): Recorder => useAttendance().record;

const FALLBACK_ZONE = 'Africa/Cairo';
export const useTimeZone = (): string =>
  useRoster(({ header }) => header?.branch.timezone ?? FALLBACK_ZONE);

/** Whether a child is in, counting what this device recorded and has not sent yet. */
export function usePresence(): (child: RosterChild) => ChildNow {
  const queue = useContext(QueueContext);
  if (!queue) throw new Error('usePresence must be used inside AttendanceProvider');
  const events = useStore(queue.store, (state) => state.events);
  const timeZone = useTimeZone();
  return (child) => childNow(child, events, timeZone);
}

/** The branches of the person's own grants on this surface. Null: their classrooms decide. */
async function branchesOf(surface: RosterSurface, api: Api): Promise<readonly string[] | null> {
  const user = authState.getState().user ?? (await api.request('get', '/auth/me')).data;
  const grants = user.roles.filter(
    ({ role }) => isRole(role) && ROLE_ACCESS[role].some((entry) => entry.surface === surface),
  );
  const ids = [...new Set(grants.flatMap(({ branch_id }) => branch_id ?? []))];
  if (ids.length > 0) return ids;
  if (!grants.some(({ scope }) => scope === 'tenant')) return null;
  const { data } = await api.request('get', '/branches', { query: { limit: 100 } });
  return data.map(({ id }) => id);
}

/** The roster, the write queue and the way to record events, for the teacher and gate surfaces. */
export function AttendanceProvider({
  surface,
  children,
}: {
  surface: RosterSurface;
  children: ReactNode;
}) {
  const api = useApi();
  // The client changes with the language; the queue and the roster outlive that.
  const [current] = useState<{ api: Api }>(() => ({ api }));
  useEffect(() => {
    current.api = api;
  }, [api, current]);

  const { queue, attendance } = useMemo(() => {
    const calls = attendanceApi(() => current.api);
    const currentUser = () => browserSession()?.userId ?? null;
    const roster = createRoster({
      surface,
      currentUser,
      branches: () => branchesOf(surface, current.api),
      load: calls.syncState,
    });
    const queue = createWriteQueue({
      name: surface,
      send: calls.sync,
      currentUser,
      onAnswers: (answers) =>
        roster.applyToday(
          new Map(
            answers.flatMap(({ event, result }) => {
              const { endpoint, payload, deviceRecordedAt, clientEventId } = event;
              if (endpoint !== 'attendance-events') return [];
              if (finalResult(result) === 'PENDING_REVIEW' || result.result === 'REJECTED')
                return [];
              const id = result.server_event_id ?? clientEventId;
              const today = todayAfter(payload, id, deviceRecordedAt);
              return today ? [[payload.child_id as string, today] as const] : [];
            }),
          ),
        ),
    });
    const record = createRecorder({ queue, roster, send: calls.record });
    return { queue, attendance: { roster, record } };
  }, [surface, current]);

  useEffect(() => {
    const stops = [queue.start(), attendance.roster.start()];
    // Fewer events than before: the server answered, so the roster may have moved on.
    let count = 0;
    const unsubscribe = queue.store.subscribe(({ events }) => {
      if (events.length < count) void attendance.roster.refresh();
      count = events.length;
    });
    return () => {
      unsubscribe();
      for (const stop of stops) stop();
    };
  }, [queue, attendance]);

  return (
    <QueueContext value={queue}>
      <AttendanceContext value={attendance}>{children}</AttendanceContext>
    </QueueContext>
  );
}

function todayAfter(
  { direction, blocked_at_gate: blocked }: Readonly<Record<string, unknown>>,
  id: string,
  at: string,
): RosterToday | null {
  if (blocked || (direction !== 'CHECK_IN' && direction !== 'CHECK_OUT')) return null;
  return {
    state: direction === 'CHECK_IN' ? 'present' : 'left',
    last_event: { event_id: id, direction, occurred_at: at },
  };
}
