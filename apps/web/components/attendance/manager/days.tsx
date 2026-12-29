'use client';

import { attendanceAmendmentCreateRequestSchema, type RequestBodyOf } from '@kf/contracts';
import { Badge, Button, Input, Select, StatusBadge, toast } from '@kf/ui';
import { useInfiniteQuery } from '@tanstack/react-query';
import { TriangleAlert } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { usePlaces } from '@/components/children/data';
import { Action } from '@/components/children/guardians';
import { Card } from '@/components/children/section';
import { Checkbox, Failure } from '@/components/forms/parts';
import { PagedList } from '@/components/paged-list';
import { Sheet } from '@/components/sheet';
import { useApi } from '@/lib/api/provider';
import { dayIn, fromLocalInput } from '@/lib/attendance/view';
import { useForm } from '@/lib/use-form';
import { attendanceKey, useBranchZone, useRefreshAttendance, type Day, type Entry } from './data';
import { DayHeading, Entries } from './entries';
import { EntryFields, ReasonField, shapeEntry, withPerson } from './entry-form';

/** Attendance of one branch on one day, and its corrections (BR-12). */
export function Days() {
  const t = useTranslations('attendanceAdmin');
  const locale = useLocale();
  const api = useApi();
  const { branches } = usePlaces();
  const zone = useBranchZone();
  const [askedBranch, setBranch] = useState<string | null>(null);
  const [askedDate, setDate] = useState('');
  const [missingOnly, setMissingOnly] = useState(false);
  const branch = askedBranch ?? branches?.[0]?.id;
  const today = dayIn(zone(branch), Date.now());
  const date = askedDate || today;
  const query = useInfiniteQuery({
    queryKey: attendanceKey('days', { branch, date, missingOnly }),
    queryFn: ({ signal, pageParam }) =>
      api.request('get', '/attendance-days', {
        signal,
        query: {
          cursor: pageParam,
          'filter[date]': date,
          'filter[branch_id]': branch,
          ...(missingOnly ? { 'filter[needs_review]': true } : {}),
        },
      }),
    initialPageParam: null as string | null,
    getNextPageParam: ({ meta }) => meta.next_cursor,
    enabled: branch !== undefined,
  });
  return (
    <>
      <div className="mb-6 flex flex-wrap items-end gap-4">
        <Input
          label={t('date')}
          type="date"
          value={date}
          max={today}
          onChange={({ target }) => setDate(target.value)}
        />
        {branches && branches.length > 1 ? (
          <Select
            label={t('branch')}
            value={branch}
            onChange={({ target }) => setBranch(target.value)}
          >
            {branches.map(({ id, name }) => (
              <option key={id} value={id}>
                {name[locale]}
              </option>
            ))}
          </Select>
        ) : null}
        <Checkbox
          label={t('missingOnly')}
          checked={missingOnly}
          onChange={({ target }) => setMissingOnly(target.checked)}
        />
      </div>
      <PagedList query={query} empty={t('daysEmpty')}>
        {(day) => <DayCard key={day.id} day={day} />}
      </PagedList>
    </>
  );
}

type Change = { kind: 'ADD' } | { kind: 'CORRECT' | 'VOID'; entry: Entry };

function DayCard({ day }: { day: Day }) {
  const t = useTranslations('attendanceAdmin');
  const locale = useLocale();
  const [change, setChange] = useState<Change | null>(null);
  return (
    <Card>
      <DayHeading day={day}>
        {day.needs_review ? (
          <Badge tone="warning" icon={TriangleAlert}>
            {t('missingOut')}
          </Badge>
        ) : (
          <StatusBadge of="AttendanceDayStatus" value={day.status} locale={locale} />
        )}
      </DayHeading>
      <Entries
        day={day}
        actions={(entry) => (
          <span className="flex">
            <Action onClick={() => setChange({ kind: 'CORRECT', entry })}>{t('correct')}</Action>
            <Action onClick={() => setChange({ kind: 'VOID', entry })}>{t('void')}</Action>
          </span>
        )}
      />
      <div className="mt-auto border-t border-default pt-3">
        <Button variant="secondary" onClick={() => setChange({ kind: 'ADD' })}>
          {t('addEntry')}
        </Button>
      </div>
      {change ? <ChangeSheet day={day} change={change} onClose={() => setChange(null)} /> : null}
    </Card>
  );
}

const TEXT = { ADD: 'add', CORRECT: 'correct', VOID: 'void' } as const;

function ChangeSheet({ day, change, onClose }: { day: Day; change: Change; onClose: () => void }) {
  const t = useTranslations('attendanceAdmin');
  const tCommon = useTranslations('common');
  const locale = useLocale();
  const api = useApi();
  const refresh = useRefreshAttendance();
  const timeZone = useBranchZone()(day.branch_id);
  const entry = 'entry' in change ? change.entry : null;
  const [opened] = useState(() => new Date().toISOString());
  const close = () => {
    void refresh();
    onClose();
  };
  // A past day opens at noon of that day, not at this hour of today.
  const now = dayIn(timeZone, opened) === day.date;
  const start =
    entry?.occurred_at ?? (now ? opened : fromLocalInput(`${day.date}T12:00`, timeZone));
  const form = useForm({
    schema: withPerson(attendanceAmendmentCreateRequestSchema),
    shape: shapeEntry(
      { kind: change.kind, ...(entry ? { entry_id: entry.id } : {}) },
      timeZone,
      start,
    ),
    send: (body: RequestBodyOf<'/attendance-days/{id}/amendments', 'post'>) =>
      api.request('post', '/attendance-days/{id}/amendments', { params: { id: day.id }, body }),
    onDone: () => {
      toast.success(tCommon('saved'));
      close();
    },
  });
  const text = TEXT[change.kind];
  return (
    <Sheet title={t(`${text}Title`, { name: day.child.name[locale] })} onClose={close}>
      <form {...form.handlers} noValidate className="flex flex-col gap-4">
        <Failure error={form.failure} />
        <p>{t(`${text}Body`)}</p>
        {change.kind === 'VOID' ? null : (
          <EntryFields
            form={form}
            childId={day.child.id}
            timeZone={timeZone}
            values={{
              direction: entry?.direction ?? (day.state === 'present' ? 'CHECK_OUT' : 'CHECK_IN'),
              at: start,
              person: entry?.pickup_person ?? null,
            }}
          />
        )}
        <ReasonField form={form} />
        <Button type="submit" loading={form.pending} className="mt-2">
          {t(change.kind === 'VOID' ? 'void' : 'record')}
        </Button>
      </form>
    </Sheet>
  );
}
