'use client';

import { formatNumber } from '@kf/i18n';
import { Badge, Input, Select, StatusBadge, buttonVariants } from '@kf/ui';
import { ChevronRight, ClipboardList, Undo2 } from 'lucide-react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { useState, type ReactNode } from 'react';
import { ApiErrorCard } from '@/components/api-error-card';
import { useBranchZone } from '@/components/attendance/manager/data';
import { RosterReady } from '@/components/attendance/parts';
import { usePlaces } from '@/components/children/data';
import { Loaded } from '@/components/children/section';
import { useViewer } from '@/components/roles';
import { useMissing } from '@/components/teacher/care';
import { RoomPicker } from '@/components/teacher/room-picker';
import { useTimeZone } from '@/lib/attendance/provider';
import { useRoom } from '@/lib/attendance/room';
import { dayIn } from '@/lib/attendance/view';
import { recordHref } from '@/lib/surfaces';
import { useReportQueue, type ReportSummary } from './data';

/** The day and classroom stay chosen while the reports are opened one after another. */
const last: { date: string | null; classroomId: string | null } = { date: null, classroomId: null };

export function TeacherQueue() {
  const t = useTranslations('sections');
  return (
    <>
      <h1 className="mb-4 text-h1 font-semibold">{t('reports')}</h1>
      <RosterReady>
        <TeacherRoom />
      </RosterReady>
    </>
  );
}

function TeacherRoom() {
  const t = useTranslations('today');
  const { room } = useRoom();
  const timeZone = useTimeZone();
  if (!room) return <p className="text-secondary">{t('emptyHint')}</p>;
  return <Queue classroomId={room.id} timeZone={timeZone} picker={<RoomPicker />} />;
}

export function ManagerQueue() {
  const t = useTranslations();
  const locale = useLocale();
  const { classrooms, error, retry } = usePlaces();
  const zone = useBranchZone();
  const [asked, setAsked] = useState(last.classroomId);
  const room = classrooms?.find(({ id }) => id === asked) ?? classrooms?.[0];
  return (
    <>
      <h1 className="mb-4 text-h1 font-semibold">{t('sections.reports')}</h1>
      {error ? <ApiErrorCard error={error} onRetry={retry} /> : null}
      {classrooms && !room ? <p className="text-secondary">{t('reports.noClassrooms')}</p> : null}
      {classrooms && room ? (
        <Queue
          classroomId={room.id}
          timeZone={zone(room.branch_id)}
          picker={
            <Select
              label={t('today.classroom')}
              value={room.id}
              onChange={({ target }) => {
                last.classroomId = target.value;
                setAsked(target.value);
              }}
            >
              {classrooms.map(({ id, name }) => (
                <option key={id} value={id}>
                  {name[locale]}
                </option>
              ))}
            </Select>
          }
        />
      ) : null}
    </>
  );
}

const ORDER = ['PENDING_REVIEW', 'DRAFTING', 'EMPTY', 'APPROVED', 'PUBLISHED'] as const;
const done = ({ status }: ReportSummary) => status === 'APPROVED' || status === 'PUBLISHED';

/**
 * One day of a classroom. There is no "approve all": every report is opened and
 * read before it can be approved (Design §08, UXD-04).
 */
function Queue({
  classroomId,
  timeZone,
  picker,
}: {
  classroomId: string;
  timeZone: string;
  picker: ReactNode;
}) {
  const t = useTranslations('reports');
  const locale = useLocale();
  const { surface } = useViewer();
  const [asked, setAsked] = useState(last.date);
  const today = dayIn(timeZone, Date.now());
  const date = asked ?? today;
  const query = useReportQueue(classroomId, date);
  return (
    <div className="flex max-w-content flex-col gap-4">
      <div className="flex flex-wrap items-end gap-4">
        {picker}
        <Input
          label={t('date')}
          type="date"
          value={date}
          max={today}
          onChange={({ target }) => {
            // Today is not remembered as a date, or it would still stand there tomorrow.
            last.date = target.value && target.value !== today ? target.value : null;
            setAsked(last.date);
          }}
        />
      </div>
      <Loaded query={query}>
        {(rows) =>
          rows.length === 0 ? (
            <div>
              <p className="text-h3 font-medium">{t('empty')}</p>
              {surface === 'teacher' && date === today ? (
                <Link
                  href="/teacher/log"
                  className={`mt-4 ${buttonVariants({ variant: 'primary' })}`}
                >
                  {t('goLog')}
                </Link>
              ) : null}
            </div>
          ) : (
            <>
              <p role="status" className="font-medium">
                {t('progress', {
                  done: formatNumber(rows.filter(done).length, locale),
                  total: formatNumber(rows.length, locale),
                })}
              </p>
              <ul className="grid gap-3 lg:grid-cols-2">
                {[...rows]
                  .sort(
                    (a, b) =>
                      ORDER.indexOf(a.status) - ORDER.indexOf(b.status) ||
                      a.child.name[locale].localeCompare(b.child.name[locale], locale),
                  )
                  .map((row) => (
                    <Row key={row.id} row={row} href={recordHref(surface, 'reports', row.id)} />
                  ))}
              </ul>
            </>
          )
        }
      </Loaded>
    </div>
  );
}

function Row({ row, href }: { row: ReportSummary; href: string }) {
  const t = useTranslations('reports');
  const locale = useLocale();
  const describeMissing = useMissing();
  const { missing, activity_count } = row.coverage;
  const sentBack = row.status === 'DRAFTING' && row.review_note !== null;
  return (
    <li className="relative flex min-h-touch-lg items-center gap-3 rounded-lg border border-default bg-surface p-4 shadow-1">
      <div className="flex min-w-0 flex-1 flex-col items-start gap-2">
        <Link
          href={href}
          className="focus-ring rounded-sm text-h3 font-semibold after:absolute after:inset-0"
        >
          <bdi>{row.child.name[locale]}</bdi>
        </Link>
        <span className="flex flex-wrap gap-2">
          {sentBack ? (
            <Badge tone="warning" icon={Undo2}>
              {t('sentBack')}
            </Badge>
          ) : (
            <StatusBadge of="ReportStatus" value={row.status} locale={locale} />
          )}
          {done(row) || missing.length === 0 ? null : (
            <Badge icon={ClipboardList}>{describeMissing(missing)}</Badge>
          )}
        </span>
        <span className="text-body-sm text-secondary">
          {t('basedOn', { count: activity_count })}
        </span>
      </div>
      <ChevronRight aria-hidden className="size-5 shrink-0 text-secondary rtl:rotate-180" />
    </li>
  );
}
