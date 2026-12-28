'use client';

import { attendanceReviewRequestSchema, type RequestBodyOf } from '@kf/contracts';
import { formatDateTime } from '@kf/i18n';
import { Badge, Button, toast } from '@kf/ui';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Ban, Eye } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useState, type ReactNode } from 'react';
import { Card } from '@/components/children/section';
import { Failure } from '@/components/forms/parts';
import { PagedList } from '@/components/paged-list';
import { Sheet } from '@/components/sheet';
import { useApi } from '@/lib/api/provider';
import { useForm } from '@/lib/use-form';
import {
  attendanceKey,
  useBranchZone,
  useMoments,
  useRefreshAttendance,
  type ReviewItem,
} from './data';
import { DayHeading, Entries, Movement } from './entries';
import { EntryFields, ReasonField, shapeEntry, withPerson } from './entry-form';

type Decision = 'accept' | 'amend' | 'reject';

const EVERY_MS = 60_000;

/** SYNC-005: what the devices recorded and the server would not decide alone, oldest first. */
export function ReviewQueue() {
  const t = useTranslations('attendanceAdmin');
  const api = useApi();
  const query = useInfiniteQuery({
    queryKey: attendanceKey('reviews'),
    queryFn: ({ signal, pageParam }) =>
      api.request('get', '/attendance-reviews', { signal, query: { cursor: pageParam } }),
    initialPageParam: null as string | null,
    getNextPageParam: ({ meta }) => meta.next_cursor,
    refetchInterval: EVERY_MS,
  });
  return (
    <>
      <p className="mb-6 text-secondary">{t('reviewIntro')}</p>
      <PagedList query={query} empty={t('reviewEmpty')}>
        {(item) => <Waiting key={item.event.id} item={item} />}
      </PagedList>
    </>
  );
}

const REASONS = {
  PICKUP_NOT_AUTHORIZED: 'whyPickup',
  ATTENDANCE_SEQUENCE_CONFLICT: 'whySequence',
  SYNC_CLOCK_SKEW: 'whyClock',
  STATE_TRANSITION_INVALID: 'whyClosed',
  VAL_PICKUP_PERSON_REQUIRED: 'whyNobody',
  PERMISSION_DENIED: 'whyRecorder',
} as const;

function Waiting({ item: { event, day } }: { item: ReviewItem }) {
  const t = useTranslations('attendanceAdmin');
  const locale = useLocale();
  const zone = useBranchZone();
  const moment = useMoments(day);
  const [decision, setDecision] = useState<Decision | null>(null);
  const { blocked_at_gate: blocked } = event;
  const why = blocked
    ? 'whyBlocked'
    : (REASONS[event.review_code as keyof typeof REASONS] ?? 'whyOther');
  // No button stands out: the screen must not suggest an answer about where a child is.
  const choose = (value: Decision, label: string) => (
    <Button
      variant="secondary"
      aria-label={t('decisionFor', { decision: label, name: day.child.name[locale] })}
      onClick={() => setDecision(value)}
    >
      {label}
    </Button>
  );
  return (
    <Card>
      <DayHeading day={day}>
        <Badge tone={blocked ? 'danger' : 'warning'} icon={blocked ? Ban : Eye}>
          {t('needsDecision')}
        </Badge>
      </DayHeading>
      <p className="font-medium">{t(why)}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Side title={t('fromDevice')}>
          <Movement
            direction={event.direction}
            at={moment(event.occurred_at)}
            person={event.pickup_person}
          />
          {event.review_code === 'SYNC_CLOCK_SKEW' ? (
            <p className="text-body-sm">
              {t('deviceClock', {
                time: formatDateTime(event.device_recorded_at, locale, {
                  timeZone: zone(day.branch_id),
                }),
              })}
            </p>
          ) : null}
          <p className="text-body-sm text-secondary">
            {t('recordedBy', { name: event.recorded_by.display_name })}
          </p>
          {event.device_id ? (
            <p className="text-body-sm text-secondary">
              {/* Devices have no names yet. The end of the id tells two tablets apart. */}
              {t('device')} <code dir="ltr">{event.device_id.slice(-6)}</code>
            </p>
          ) : null}
          {event.note ? <p dir="auto">{event.note}</p> : null}
        </Side>
        <Side title={t('onServer')}>
          <Entries day={day} />
        </Side>
      </div>
      <div className="flex flex-wrap gap-3 border-t border-default pt-4">
        {blocked ? null : choose('accept', t('accept'))}
        {blocked ? null : choose('amend', t('amend'))}
        {choose('reject', t(blocked ? 'close' : 'reject'))}
      </div>
      {decision ? (
        <DecisionSheet
          item={{ event, day }}
          decision={decision}
          onClose={() => setDecision(null)}
        />
      ) : null}
    </Card>
  );
}

const Side = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="flex flex-col gap-2 rounded-md bg-sunken p-3">
    <h4 className="text-body-sm font-semibold text-secondary">{title}</h4>
    {children}
  </section>
);

function DecisionSheet({
  item: { event, day },
  decision,
  onClose,
}: {
  item: ReviewItem;
  decision: Decision;
  onClose: () => void;
}) {
  const t = useTranslations('attendanceAdmin');
  const tCommon = useTranslations('common');
  const locale = useLocale();
  const api = useApi();
  const refresh = useRefreshAttendance();
  const timeZone = useBranchZone()(day.branch_id);
  const close = () => {
    // Also after a failure: someone else may have decided first.
    void refresh();
    onClose();
  };
  const form = useForm({
    schema: withPerson(attendanceReviewRequestSchema),
    shape: shapeEntry({ decision }, timeZone, event.occurred_at),
    send: (body: RequestBodyOf<'/attendance-events/{id}/review', 'post'>) =>
      api.request('post', '/attendance-events/{id}/review', { params: { id: event.id }, body }),
    onDone: () => {
      toast.success(tCommon('saved'));
      close();
    },
  });
  const key = decision === 'reject' && event.blocked_at_gate ? 'close' : decision;
  return (
    <Sheet title={t(`${key}Title`, { name: day.child.name[locale] })} onClose={close}>
      <form {...form.handlers} noValidate className="flex flex-col gap-4">
        <Failure error={form.failure} />
        <p>{t(`${key}Body`)}</p>
        {decision === 'amend' ? (
          <EntryFields
            form={form}
            childId={day.child.id}
            timeZone={timeZone}
            values={{
              direction: event.direction,
              at: event.occurred_at,
              person: event.pickup_person,
            }}
          />
        ) : null}
        <ReasonField form={form} />
        <Button type="submit" loading={form.pending} className="mt-2">
          {t(key)}
        </Button>
      </form>
    </Sheet>
  );
}
