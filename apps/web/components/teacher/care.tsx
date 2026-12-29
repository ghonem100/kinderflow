'use client';

import { Badge, Button } from '@kf/ui';
import { useMutation } from '@tanstack/react-query';
import { CircleCheck, Clock, Pill, TriangleAlert } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import {
  useCareDue,
  useRefreshActivities,
  type CareDue,
  type DueMedication,
} from '@/components/activity/data';
import { useClock, useNow } from '@/components/attendance/parts';
import { Failure } from '@/components/forms/parts';
import { Confirm } from '@/components/sheet';
import { ApiError } from '@/lib/api/error';
import { useApi } from '@/lib/api/provider';
import { useTimeZone } from '@/lib/attendance/provider';
import { toLocalInput } from '@/lib/attendance/view';
import { useOnline } from '@/lib/use-online';

const STATES = {
  DUE: { tone: 'warning', icon: Clock },
  UPCOMING: { tone: 'neutral', icon: Clock },
  GIVEN: { tone: 'success', icon: CircleCheck },
  MISSED: { tone: 'danger', icon: TriangleAlert },
} as const;
const ORDER = ['DUE', 'MISSED', 'UPCOMING', 'GIVEN'] as const;

/** Today's medicines, what to give now first (Design §07). The list is never kept on the device. */
export function Medications({ roomId }: { roomId: string }) {
  const t = useTranslations('care');
  const online = useOnline();
  const { data, error } = useCareDue(roomId);
  const [giving, setGiving] = useState<DueMedication | null>(null);

  if (!online || (error && !data)) {
    return (
      <p role="status" className="rounded-md bg-warning-100 p-3 font-medium">
        {t(online ? 'loadFailed' : 'offline')}
      </p>
    );
  }
  if (!data || data.medications.length === 0) return null;
  const doses = [...data.medications].sort(
    (a, b) =>
      ORDER.indexOf(a.state) - ORDER.indexOf(b.state) ||
      a.window_start.localeCompare(b.window_start),
  );
  return (
    <section
      aria-labelledby="medications"
      className="rounded-lg border border-default bg-surface p-4 shadow-1"
    >
      <h3 id="medications" className="flex items-center gap-2 text-h3 font-semibold">
        <Pill aria-hidden className="size-5" />
        {t('title')}
      </h3>
      <ul className="mt-2 flex flex-col divide-y divide-default">
        {doses.map((dose) => (
          <Dose key={dose.authorization_id} dose={dose} onGive={() => setGiving(dose)} />
        ))}
      </ul>
      {giving ? <Give dose={giving} onClose={() => setGiving(null)} /> : null}
    </section>
  );
}

function Dose({ dose, onGive }: { dose: DueMedication; onGive: () => void }) {
  const t = useTranslations('care');
  const locale = useLocale();
  const clock = useClock();
  const { tone, icon } = STATES[dose.state];
  const name = dose.child.name[locale];
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 py-3">
      <div className="min-w-0">
        <p className="font-semibold">
          <bdi>{name}</bdi>
        </p>
        <p>
          <bdi>{dose.medication_name}</bdi> · <bdi>{dose.dose}</bdi> · <bdi>{dose.route}</bdi>
        </p>
        <Badge tone={tone} icon={icon} className="mt-1">
          {t(`state.${dose.state}`, {
            from: dose.window_start,
            to: dose.window_end,
            at: dose.given_at ? clock(dose.given_at) : '',
          })}
        </Badge>
        {dose.state === 'MISSED' ? <p className="mt-1 text-body-sm">{t('missedHint')}</p> : null}
      </div>
      {dose.state === 'DUE' ? (
        <Button
          className="min-h-touch-lg"
          aria-label={t('giveTo', { name, medication: dose.medication_name })}
          onClick={onGive}
        >
          {t('give')}
        </Button>
      ) : null}
    </li>
  );
}

const REASONS = [
  'not_approved',
  'revoked',
  'outside_dates',
  'outside_window',
  'already_given',
] as const;

/** Why the server refused the dose, or null when it was something else. */
const reasonOf = (error: Error | null) =>
  error instanceof ApiError && error.code === 'MED_AUTH_INVALID'
    ? (REASONS.find((reason) => error.problem?.errors?.some(({ code }) => code === reason)) ?? null)
    : null;

/** The second tap. The record is final, so it says once more who gets what. */
function Give({ dose, onClose }: { dose: DueMedication; onClose: () => void }) {
  const t = useTranslations('care');
  const locale = useLocale();
  const api = useApi();
  const refresh = useRefreshActivities();
  // One id for this dose, so that a second press after a lost answer is the same dose.
  const [id] = useState(() => crypto.randomUUID());
  const give = useMutation({
    mutationFn: () =>
      api.request('post', '/medication-administrations', {
        idempotencyKey: id,
        body: { client_event_id: id, authorization_id: dose.authorization_id },
      }),
    onSuccess: onClose,
    onSettled: () => refresh(),
  });
  const reason = reasonOf(give.error);
  return (
    <Confirm
      destructive={false}
      title={t('confirmTitle', { name: dose.child.name[locale] })}
      body={
        <>
          <span className="block text-h3 font-semibold text-primary">
            <bdi>{dose.medication_name}</bdi>
          </span>
          <span className="block text-h3 text-primary">
            <bdi>{dose.dose}</bdi> · <bdi>{dose.route}</bdi>
          </span>
          {dose.instructions ? (
            <span dir="auto" className="mt-2 block text-primary">
              {dose.instructions}
            </span>
          ) : null}
          <span className="mt-2 block">{t('final')}</span>
        </>
      }
      action={t('confirm')}
      pending={give.isPending}
      failure={
        <Failure
          error={give.error}
          message={
            reason
              ? t(`refused.${reason}`, { from: dose.window_start, to: dose.window_end })
              : undefined
          }
        />
      }
      onConfirm={() => give.mutate()}
      onClose={onClose}
    />
  );
}

type Missing = CareDue['gaps'][number]['missing'];

/** In the morning nobody has eaten or slept, and a reminder on every child helps nobody. */
const GAPS_FROM = '12:00';

/** What today lacks for each child, or nothing before noon. */
export function useGaps(roomId: string | undefined): (childId: string) => Missing {
  const { data } = useCareDue(roomId);
  const time = toLocalInput(new Date(useNow()).toISOString(), useTimeZone()).slice(11);
  return (childId) =>
    time < GAPS_FROM ? [] : (data?.gaps.find(({ child }) => child.id === childId)?.missing ?? []);
}

/** "Not logged yet: nap, mood". */
export function useMissing(): (missing: Missing) => string {
  const t = useTranslations();
  const locale = useLocale();
  return (missing) =>
    t('care.missing', {
      list: missing.map((type) => t(`log.types.${type}`)).join(locale === 'ar' ? '، ' : ', '),
    });
}
