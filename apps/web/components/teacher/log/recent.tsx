'use client';

import { Badge, Button } from '@kf/ui';
import { CloudUpload, List } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { useDayLog, useRefreshAfterSync } from '@/components/activity/data';
import { useDescribe } from '@/components/activity/describe';
import { useClock, useNow } from '@/components/attendance/parts';
import type { Payload } from '@/lib/activity/entry';
import { useTimeZone } from '@/lib/attendance/provider';
import type { RosterChild } from '@/lib/attendance/types';
import { dayIn } from '@/lib/attendance/view';
import { useQueueState } from '@/lib/offline/provider';
import { DayLog } from './day-log';

const SHOWN = 2;

interface Line {
  readonly key: string;
  readonly at: string;
  readonly type: string;
  readonly payload: Payload;
  readonly names: readonly string[];
  readonly waiting: boolean;
}

/** One save is one line, however many children it was for. */
function gather(lines: readonly Line[]): Line[] {
  const groups = new Map<string, Line>();
  for (const line of lines) {
    const key = [line.waiting, line.at, line.type, JSON.stringify(line.payload)].join();
    const known = groups.get(key);
    groups.set(key, known ? { ...known, names: [...known.names, ...line.names] } : line);
  }
  return [...groups.values()];
}

/** What was logged last, first what this device has not sent yet. */
export function Recent({ roomId, roster }: { roomId: string; roster: readonly RosterChild[] }) {
  const t = useTranslations();
  const locale = useLocale();
  const clock = useClock();
  const describe = useDescribe(clock);
  const today = dayIn(useTimeZone(), useNow());
  const events = useQueueState((state) => state.events);
  const { data: entries = [] } = useDayLog(roomId, today);
  const [open, setOpen] = useState(false);
  useRefreshAfterSync();

  const here = new Set(roster.map(({ id }) => id));
  const waiting = events
    .filter(
      ({ endpoint, status, payload }) =>
        endpoint === 'activity-entries' &&
        status === 'queued' &&
        here.has(payload.child_id as string),
    )
    .reverse()
    .map((event): Line => {
      const { type, payload } = event.payload as { type: string; payload: Payload };
      return {
        key: event.clientEventId,
        at: event.deviceRecordedAt,
        type,
        payload,
        names: event.subject ? [event.subject.name[locale]] : [],
        waiting: true,
      };
    });
  const held = new Set(waiting.map(({ key }) => key));
  const sent = entries
    .filter(({ client_event_id }) => !held.has(client_event_id))
    .map((entry): Line => ({
      key: entry.id,
      at: entry.occurred_at,
      type: entry.type,
      payload: entry.payload,
      names: [entry.child.name[locale]],
      waiting: false,
    }));
  const lines = gather([...waiting, ...sent]);

  if (lines.length === 0) return null;
  return (
    <>
      <ul aria-label={t('log.recent')} className="flex flex-col gap-2">
        {lines.slice(0, SHOWN).map(({ key, type, payload, names, waiting: waits }) => (
          <li
            key={key}
            className="flex items-center justify-between gap-3 rounded-md border border-default bg-surface px-3 py-2"
          >
            <span className="min-w-0">
              <span className="block truncate font-medium">{describe(type, payload).title}</span>
              <span className="block truncate text-body-sm text-secondary">
                {names.join(locale === 'ar' ? '، ' : ', ')}
              </span>
            </span>
            {waits ? (
              <Badge tone="warning" icon={CloudUpload} className="shrink-0">
                {t('attendance.waiting')}
              </Badge>
            ) : null}
          </li>
        ))}
      </ul>
      {entries.length > 0 ? (
        <Button
          variant="ghost"
          icon={<List />}
          className="min-h-touch-lg self-start"
          onClick={() => setOpen(true)}
        >
          {t('log.dayLog')}
        </Button>
      ) : null}
      {open ? <DayLog roomId={roomId} date={today} onClose={() => setOpen(false)} /> : null}
    </>
  );
}
