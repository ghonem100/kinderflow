'use client';

import { Badge, StatusBadge } from '@kf/ui';
import { Clock, FilePen } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { usePlaces } from '@/components/children/data';
import { recordHref } from '@/lib/surfaces';
import { useMoments, type Day, type Direction, type Entry, type Person } from './data';

/** One arrival or departure, as the device or the server has it. */
export function Movement({
  direction,
  at,
  person,
}: {
  direction: Direction;
  at: string;
  person: Person | null;
}) {
  const t = useTranslations('attendanceAdmin');
  const locale = useLocale();
  return (
    <span className="flex flex-wrap items-center gap-2">
      <StatusBadge of="AttendanceDirection" value={direction} locale={locale} />
      <span className="tabular font-semibold">{at}</span>
      {person ? (
        <span>{t(person.id ? 'with' : 'withUnlisted', { name: person.full_name })}</span>
      ) : null}
    </span>
  );
}

/** What counts on a day, in order. */
export function Entries({ day, actions }: { day: Day; actions?: (entry: Entry) => ReactNode }) {
  const t = useTranslations('attendanceAdmin');
  const moment = useMoments(day);
  if (day.entries.length === 0) return <p className="text-secondary">{t('noEntries')}</p>;
  return (
    <ul className="flex flex-col gap-3">
      {day.entries.map((entry) => (
        <li key={entry.id} className="flex flex-wrap items-center justify-between gap-2">
          <span className="flex flex-wrap items-center gap-2">
            <Movement
              direction={entry.direction}
              at={moment(entry.occurred_at)}
              person={entry.pickup_person}
            />
            {entry.late_by_minutes ? (
              <Badge tone="warning" icon={Clock}>
                {t('lateBy', { minutes: entry.late_by_minutes })}
              </Badge>
            ) : null}
            {entry.is_amended ? (
              <Badge tone="info" icon={FilePen}>
                {t('amended')}
              </Badge>
            ) : null}
          </span>
          {actions?.(entry)}
        </li>
      ))}
    </ul>
  );
}

/** Whose day it is, and where. */
export function DayHeading({ day, children }: { day: Day; children?: ReactNode }) {
  const locale = useLocale();
  const { branches, branchName, classroomName } = usePlaces();
  return (
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div>
        <h3 className="text-h3 font-semibold">
          <Link
            href={recordHref('console', 'children', day.child.id)}
            className="focus-ring rounded-sm text-primary-600 underline underline-offset-4"
          >
            <bdi>{day.child.name[locale]}</bdi>
          </Link>
        </h3>
        <p className="text-body-sm text-secondary">
          {[
            ...(branches && branches.length > 1 ? [branchName(day.branch_id)] : []),
            classroomName(day.classroom_id),
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>
      </div>
      {children}
    </div>
  );
}
