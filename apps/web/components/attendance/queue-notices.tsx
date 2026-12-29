'use client';

import { Button } from '@kf/ui';
import { TriangleAlert } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { useDescribe } from '@/components/activity/describe';
import { useQueueState, useWriteQueue } from '@/lib/offline/provider';
import { overdue, type QueuedEvent } from '@/lib/offline/queue';
import { useClock, useNow } from './parts';

const NAMES_SHOWN = 5;

/**
 * What the queue cannot settle by itself. Nothing here goes away on its own: an
 * event leaves the device when the server has it or when a person says so.
 */
export function QueueNotices() {
  const t = useTranslations('attendance');
  const locale = useLocale();
  const now = useNow();
  const state = useQueueState((current) => current);
  const names = [
    ...new Map(
      overdue(state, now).flatMap(({ subject }) =>
        subject ? [[subject.id, subject.name[locale]] as const] : [],
      ),
    ).values(),
  ];
  const late = overdue(state, now).length > 0;
  const answered = state.events.find(({ status }) => status !== 'queued');
  const list = names.slice(0, NAMES_SHOWN).join(locale === 'ar' ? '، ' : ', ');

  return (
    <div role="alert">
      {late ? (
        <div className="flex items-start gap-3 border-b border-danger-600 bg-danger-100 px-4 py-3">
          <TriangleAlert aria-hidden className="size-6 shrink-0 text-danger-600" />
          <div>
            <p className="font-semibold">{t('overdueTitle')}</p>
            <p>
              {names.length > NAMES_SHOWN
                ? t('overdueSome', { names: list, count: names.length - NAMES_SHOWN })
                : list}
            </p>
          </div>
        </div>
      ) : null}
      {answered ? <Answered key={answered.clientEventId} event={answered} /> : null}
    </div>
  );
}

/** One event at a time: the next one shows once this one is dealt with. */
function Answered({ event }: { event: QueuedEvent }) {
  const t = useTranslations('attendance');
  const locale = useLocale();
  const clock = useClock();
  const describe = useDescribe(clock);
  const queue = useWriteQueue();
  const [sure, setSure] = useState(false);
  const { clientEventId: id, endpoint, status, payload, subject, deviceRecordedAt } = event;
  const rejected = status === 'rejected';
  const whom = { name: subject?.name[locale] ?? '', time: clock(deviceRecordedAt) };
  const about =
    endpoint === 'activity-entries'
      ? t('rejectedActivity', {
          ...whom,
          what: describe(payload.type as string, payload.payload as Record<string, unknown>).title,
        })
      : t(payload.direction === 'CHECK_OUT' ? 'rejectedOut' : 'rejectedIn', whom);
  return (
    <div className="flex flex-wrap items-center gap-3 border-b border-warning-600 bg-warning-100 px-4 py-3">
      <TriangleAlert aria-hidden className="size-6 shrink-0 text-warning-600" />
      <div className="flex-1">
        <p className="font-semibold">{t(rejected ? 'rejectedTitle' : 'reviewTitle')}</p>
        <p>{about}</p>
      </div>
      {rejected ? (
        <>
          <Button className="min-h-touch-lg" onClick={() => void queue.retry(id)}>
            {t('retry')}
          </Button>
          <Button
            variant="secondary"
            className="min-h-touch-lg"
            onClick={() => (sure ? void queue.dismiss(id) : setSure(true))}
          >
            {t(sure ? 'dismissConfirm' : 'dismiss')}
          </Button>
        </>
      ) : (
        <Button className="min-h-touch-lg" onClick={() => void queue.dismiss(id)}>
          {t('understood')}
        </Button>
      )}
    </div>
  );
}
