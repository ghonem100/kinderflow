'use client';

import { formatTime } from '@kf/i18n';
import { Badge, Button, Skeleton } from '@kf/ui';
import { useQuery } from '@tanstack/react-query';
import { CircleCheck, CircleDashed, CloudUpload, House } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useState, type ReactNode } from 'react';
import { AlertChips } from '@/components/children/alerts';
import { useApi } from '@/lib/api/provider';
import { STALE_TIME, queryKey } from '@/lib/api/query';
import { useRoster, useRosterActions, useTimeZone } from '@/lib/attendance/provider';
import type { Outcome } from '@/lib/attendance/record';
import type { ChildAlert } from '@/lib/attendance/types';
import type { ChildNow } from '@/lib/attendance/view';
import { errorMessageKey } from '@/lib/api/error';
import { useOnline } from '@/lib/use-online';

/** The time, renewed often enough for a limit that is counted in minutes. */
export function useNow(everyMs = 15_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(timer);
  }, [everyMs]);
  return now;
}

export function useClock(): (moment: string | number) => string {
  const locale = useLocale();
  const timeZone = useTimeZone();
  return (moment) => formatTime(new Date(moment), locale, { timeZone });
}

export function useClassroomName(): (id: string | null) => string {
  const t = useTranslations('attendance');
  const locale = useLocale();
  const classrooms = useRoster(({ header }) => header?.classrooms);
  return (id) => classrooms?.find((room) => room.id === id)?.name[locale] ?? t('noClassroom');
}

const STATES = {
  present: { tone: 'success', icon: CircleCheck, time: 'since' },
  absent: { tone: 'neutral', icon: CircleDashed, time: null },
  left: { tone: 'info', icon: House, time: 'leftAt' },
} as const;

export function PresenceBadge({ now }: { now: ChildNow }) {
  const t = useTranslations('attendance');
  const clock = useClock();
  const { tone, icon, time } = STATES[now.state];
  return (
    <span className="flex flex-wrap gap-2">
      <Badge tone={tone} icon={icon}>
        {[t(now.state), time && now.at ? t(time, { time: clock(now.at) }) : null]
          .filter(Boolean)
          .join(' ')}
      </Badge>
      {now.waiting ? (
        <Badge tone="warning" icon={CloudUpload}>
          {t('waiting')}
        </Badge>
      ) : null}
    </span>
  );
}

/** BR-05: the alerts, and the tick that says someone read them. */
export function Acknowledge({
  alerts,
  value,
  onChange,
}: {
  alerts: readonly ChildAlert[];
  value: boolean;
  onChange: (value: boolean) => void;
}) {
  const t = useTranslations('attendance');
  if (alerts.length === 0) return null;
  return (
    <div className="flex flex-col gap-3 rounded-md border border-danger-600 bg-surface p-4">
      <AlertChips alerts={alerts} />
      <label className="flex min-h-touch-lg items-center gap-3 font-medium">
        <input
          type="checkbox"
          checked={value}
          onChange={(event) => onChange(event.target.checked)}
          className="focus-ring size-8 shrink-0 accent-primary-600"
        />
        {t('acknowledge')}
      </label>
    </div>
  );
}

/** Why an event was not recorded, beside the button that tried. */
export function OutcomeMessage({ outcome }: { outcome: Outcome | null }) {
  const t = useTranslations();
  const clock = useClock();
  const text = (() => {
    if (outcome?.kind === 'failed') return t(errorMessageKey(outcome.error));
    if (outcome?.kind !== 'conflict') return null;
    const { existing } = outcome;
    if (!existing) return t('attendance.conflict');
    return t(
      existing.direction === 'CHECK_IN' ? 'attendance.conflictIn' : 'attendance.conflictOut',
      { time: clock(existing.occurred_at) },
    );
  })();
  return (
    <div role="alert">
      {text ? <p className="rounded-md bg-warning-100 p-4 font-medium">{text}</p> : null}
    </div>
  );
}

/** The roster's children, or what stands in for them until the first answer. */
export function RosterReady({ children }: { children: ReactNode }) {
  const t = useTranslations('attendance');
  const online = useOnline();
  const { refresh } = useRosterActions();
  const status = useRoster((state) => state.status);
  const error = useRoster((state) => state.error);
  const choices = useRoster((state) => state.choices);

  if (choices) return <ChooseBranch ids={choices} />;
  if (status === 'ready') return children;
  if (!online || error) {
    return (
      <div role="alert" className="flex flex-col items-start gap-4">
        <p className="text-h3 font-medium">{t(online ? 'loadFailed' : 'loadOffline')}</p>
        <Button className="min-h-touch-lg" onClick={() => void refresh()}>
          {t('retry')}
        </Button>
      </div>
    );
  }
  return (
    <div role="status" aria-label={t('loading')} className="flex flex-col gap-4">
      <Skeleton className="h-kiosk-action w-full" />
      <Skeleton className="h-kiosk-action w-full" />
    </div>
  );
}

function ChooseBranch({ ids }: { ids: readonly string[] }) {
  const t = useTranslations('attendance');
  const locale = useLocale();
  const api = useApi();
  const { choose } = useRosterActions();
  const { data } = useQuery({
    queryKey: queryKey('gate', 'branches'),
    queryFn: ({ signal }) => api.request('get', '/branches', { signal, query: { limit: 100 } }),
    staleTime: STALE_TIME.settings,
  });
  return (
    <section className="m-auto flex w-full max-w-sheet flex-col gap-4">
      <h1 className="text-h1 font-semibold">{t('chooseBranch')}</h1>
      {data?.data
        .filter(({ id }) => ids.includes(id))
        .map(({ id, name }) => (
          <Button key={id} variant="kiosk" onClick={() => void choose(id)}>
            <bdi>{name[locale]}</bdi>
          </Button>
        ))}
    </section>
  );
}
