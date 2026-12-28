'use client';

import { attendanceRejectRequestSchema, type RequestBodyOf } from '@kf/contracts';
import { formatDateTime } from '@kf/i18n';
import { Button, StatusBadge, toast } from '@kf/ui';
import { useInfiniteQuery, useMutation } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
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
  type AmendmentItem,
} from './data';
import { DayHeading, Entries, Movement } from './entries';
import { ReasonField } from './entry-form';

/** Corrections that other staff asked for. None of them counts before it is approved. */
export function Requests() {
  const t = useTranslations('attendanceAdmin');
  const api = useApi();
  const query = useInfiniteQuery({
    queryKey: attendanceKey('amendments'),
    queryFn: ({ signal, pageParam }) =>
      api.request('get', '/attendance-amendments', {
        signal,
        query: { 'filter[status]': 'PENDING', cursor: pageParam },
      }),
    initialPageParam: null as string | null,
    getNextPageParam: ({ meta }) => meta.next_cursor,
  });
  return (
    <>
      <p className="mb-6 text-secondary">{t('requestsIntro')}</p>
      <PagedList query={query} empty={t('requestsEmpty')}>
        {(item) => <Request key={item.amendment.id} item={item} />}
      </PagedList>
    </>
  );
}

function Request({ item: { amendment, day } }: { item: AmendmentItem }) {
  const t = useTranslations('attendanceAdmin');
  const locale = useLocale();
  const api = useApi();
  const refresh = useRefreshAttendance();
  const zone = useBranchZone();
  const moment = useMoments(day);
  const [refusing, setRefusing] = useState(false);
  const approve = useMutation({
    mutationFn: () =>
      api.request('post', '/attendance-amendments/{id}/approve', { params: { id: amendment.id } }),
    onSettled: () => refresh(),
  });
  const target = day.entries.find(({ id }) => id === amendment.entry_id);
  const name = day.child.name[locale];
  return (
    <Card>
      <DayHeading day={day}>
        <StatusBadge of="AttendanceAmendmentKind" value={amendment.kind} locale={locale} />
      </DayHeading>
      {target ? (
        <p className="flex flex-wrap items-center gap-2">
          <span className="text-secondary">{t('now')}</span>
          <Movement
            direction={target.direction}
            at={moment(target.occurred_at)}
            person={target.pickup_person}
          />
        </p>
      ) : (
        <Entries day={day} />
      )}
      {amendment.direction && amendment.occurred_at ? (
        <p className="flex flex-wrap items-center gap-2">
          <span className="text-secondary">{t('asked')}</span>
          <Movement
            direction={amendment.direction}
            at={moment(amendment.occurred_at)}
            person={amendment.pickup_person}
          />
        </p>
      ) : (
        <p>{t('askedVoid')}</p>
      )}
      <blockquote dir="auto" className="rounded-md bg-sunken p-3">
        {amendment.reason}
      </blockquote>
      <p className="text-body-sm text-secondary">
        {t('requestedBy', {
          name: amendment.requested_by.display_name,
          time: formatDateTime(amendment.created_at, locale, { timeZone: zone(day.branch_id) }),
        })}
      </p>
      <Failure error={approve.error} />
      <div className="flex flex-wrap gap-3 border-t border-default pt-4">
        <Button
          loading={approve.isPending}
          aria-label={t('decisionFor', { decision: t('approve'), name })}
          onClick={() => approve.mutate()}
        >
          {t('approve')}
        </Button>
        <Button
          variant="secondary"
          aria-label={t('decisionFor', { decision: t('refuse'), name })}
          onClick={() => setRefusing(true)}
        >
          {t('refuse')}
        </Button>
      </div>
      {refusing ? (
        <RefuseSheet id={amendment.id} name={name} onClose={() => setRefusing(false)} />
      ) : null}
    </Card>
  );
}

function RefuseSheet({ id, name, onClose }: { id: string; name: string; onClose: () => void }) {
  const t = useTranslations('attendanceAdmin');
  const tCommon = useTranslations('common');
  const api = useApi();
  const refresh = useRefreshAttendance();
  const close = () => {
    void refresh();
    onClose();
  };
  const form = useForm({
    schema: attendanceRejectRequestSchema,
    send: (body: RequestBodyOf<'/attendance-amendments/{id}/reject', 'post'>) =>
      api.request('post', '/attendance-amendments/{id}/reject', { params: { id }, body }),
    onDone: () => {
      toast.success(tCommon('saved'));
      close();
    },
  });
  return (
    <Sheet title={t('refuseTitle', { name })} onClose={close}>
      <form {...form.handlers} noValidate className="flex flex-col gap-4">
        <Failure error={form.failure} />
        <p>{t('refuseBody')}</p>
        <ReasonField form={form} />
        <Button type="submit" loading={form.pending} className="mt-2">
          {t('refuse')}
        </Button>
      </form>
    </Sheet>
  );
}
