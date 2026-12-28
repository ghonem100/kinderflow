'use client';

import { formatDateTime } from '@kf/i18n';
import { Badge, Button, Input, cn } from '@kf/ui';
import { Ban, TriangleAlert } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useRef, useState } from 'react';
import { OutcomeMessage, useNow } from '@/components/attendance/parts';
import { RosterPhoto } from '@/components/attendance/photo';
import { useRecorder, useRoster, useTimeZone } from '@/lib/attendance/provider';
import type { Outcome } from '@/lib/attendance/record';
import { isStale } from '@/lib/attendance/roster';
import type { RosterChild, RosterPickup } from '@/lib/attendance/types';
import { mayCollect } from '@/lib/attendance/view';
import { BackButton } from './back-button';
import type { StepProps } from './gate';

/** Two rows on a tablet on its side. */
const PER_PAGE = 6;

/** BR-01: who collects the child. Nothing on this screen lets staff overrule the list. */
export function CheckOut({ child, onBack, onDone, onDenied }: StepProps & { child: RosterChild }) {
  const t = useTranslations();
  const locale = useLocale();
  const timeZone = useTimeZone();
  const record = useRecorder();
  const now = useNow();
  const [chosen, setChosen] = useState<string | null>(null);
  const [page, setPage] = useState(0);
  const [stranger, setStranger] = useState(false);
  const [pending, setPending] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);

  const name = child.name[locale];
  const allowed = (pickup: RosterPickup) => mayCollect(pickup, timeZone, now);
  // Those who may collect come first.
  const people = [...child.pickups].sort((a, b) => Number(allowed(b)) - Number(allowed(a)));
  const pages = Math.ceil(people.length / PER_PAGE);
  // Looked up again each time: a refresh may have taken the permission away.
  const person = people.find((pickup) => pickup.id === chosen && allowed(pickup)) ?? null;

  const refuse = (presented: string | null) => {
    setChosen(null);
    onDenied({ child: name, person: presented });
  };

  const submit = async (input: { pickup: RosterPickup } | { blocked: true; person: string }) => {
    setPending(true);
    setOutcome(null);
    const blocked = 'blocked' in input;
    const result = await record({
      child: { id: child.id, name: child.name },
      direction: 'CHECK_OUT',
      ...(blocked
        ? { blocked: true, ...(input.person ? { presentedPerson: input.person } : {}) }
        : { pickupId: input.pickup.id }),
    });
    setPending(false);
    if (blocked) {
      // Whatever the server said, this person was refused.
      setStranger(false);
      return refuse(input.person || null);
    }
    switch (result.kind) {
      case 'denied':
        return refuse(input.pickup.full_name);
      case 'recorded':
      case 'waiting': {
        const late = result.kind === 'recorded' && result.receipt.is_late_pickup;
        const note = late
          ? 'attendance.late'
          : result.kind === 'waiting'
            ? 'attendance.saved'
            : null;
        return onDone({
          text: t('attendance.checkedOut', { name }),
          tone: late ? 'warning' : 'success',
          ...(note ? { note: t(note) } : {}),
        });
      }
      default:
        return setOutcome(result);
    }
  };

  if (stranger) {
    return (
      <Stranger
        pending={pending}
        onBack={() => setStranger(false)}
        onReport={(typed) => void submit({ blocked: true, person: typed })}
      />
    );
  }

  return (
    <section className="flex flex-1 flex-col gap-4">
      <div className="flex items-center gap-4">
        <BackButton onBack={onBack} />
        <RosterPhoto mediaId={child.photo_media_id} name={name} size="row" />
        <h1 className="line-clamp-2 text-h1 font-semibold">{t('gate.whoCollects', { name })}</h1>
      </div>
      <StaleWarning now={now} />
      <OutcomeMessage outcome={outcome} />
      {people.some(allowed) ? null : <p className="text-h3 font-medium">{t('gate.noPickups')}</p>}
      <ul className="grid gap-4 md:grid-cols-3">
        {people.slice(page * PER_PAGE, (page + 1) * PER_PAGE).map((pickup) => (
          <li key={pickup.id} className="flex">
            <Person
              pickup={pickup}
              usable={allowed(pickup)}
              chosen={pickup.id === chosen}
              onChoose={() => setChosen(pickup.id)}
            />
          </li>
        ))}
      </ul>
      <div className="mt-auto flex items-center gap-4">
        <Button
          variant="secondary"
          className="min-h-kiosk-action rounded-xl"
          onClick={() => setStranger(true)}
        >
          {t('gate.someoneElse')}
        </Button>
        {pages > 1 ? (
          <Button
            variant="secondary"
            className="min-h-kiosk-action rounded-xl"
            onClick={() => setPage((page + 1) % pages)}
          >
            {t('gate.morePeople')}
          </Button>
        ) : null}
        <Button
          variant="kiosk"
          loading={pending}
          disabled={!person}
          className="min-h-kiosk-action flex-1"
          onClick={() => {
            if (person) void submit({ pickup: person });
          }}
        >
          {person ? t('gate.handOver', { name: person.full_name }) : t('gate.handOverChoose')}
        </Button>
      </div>
    </section>
  );
}

function Person({
  pickup,
  usable,
  chosen,
  onChoose,
}: {
  pickup: RosterPickup;
  usable: boolean;
  chosen: boolean;
  onChoose: () => void;
}) {
  const t = useTranslations('gate');
  const pending = pickup.status === 'pending_approval';
  return (
    <button
      type="button"
      aria-pressed={chosen}
      disabled={!usable}
      onClick={onChoose}
      className={cn(
        'focus-ring flex min-h-touch-lg w-full items-center gap-4 rounded-lg border bg-surface p-3 text-start shadow-1',
        chosen ? 'border-primary-600 bg-primary-100' : 'border-default',
        !usable && 'bg-sunken shadow-none',
      )}
    >
      <RosterPhoto
        mediaId={pickup.photo_media_id}
        name={pickup.full_name}
        size="card"
        onTint={chosen}
      />
      <span className="flex min-w-0 flex-col items-start gap-1">
        <bdi className="line-clamp-2 text-h3 font-semibold">{pickup.full_name}</bdi>
        <bdi className="text-secondary">{pickup.relationship}</bdi>
        {pickup.national_id_masked ? (
          <bdi dir="ltr" className="tabular text-secondary">
            {pickup.national_id_masked}
          </bdi>
        ) : null}
        {!pickup.photo_media_id && pickup.identity_descriptor ? (
          <bdi className="line-clamp-2 text-body-sm">{pickup.identity_descriptor}</bdi>
        ) : null}
        {usable ? null : (
          <Badge tone="danger" icon={Ban}>
            {t(pending ? 'pickupPending' : 'pickupExpired')}
          </Badge>
        )}
      </span>
    </button>
  );
}

/** GATE-005: the device's copy of the list is old, so the list alone is not enough. */
function StaleWarning({ now }: { now: number }) {
  const t = useTranslations('gate');
  const locale = useLocale();
  const timeZone = useTimeZone();
  const stale = useRoster((state) => isStale(state, now));
  const confirmedAt = useRoster(({ header }) => header?.confirmedAt);
  return (
    <div role="alert">
      {stale ? (
        <div className="flex items-start gap-3 rounded-lg border border-warning-600 bg-warning-100 p-4">
          <TriangleAlert aria-hidden className="size-6 shrink-0 text-warning-600" />
          <div>
            <p className="text-h3 font-semibold">{t('staleTitle')}</p>
            <p>
              {confirmedAt === undefined
                ? t('staleNever')
                : t('staleBody', {
                    time: formatDateTime(new Date(confirmedAt), locale, { timeZone }),
                  })}
            </p>
          </div>
        </div>
      ) : null}
    </div>
  );
}

/** One step before the alarm: it goes to the parents too, so a slip must not set it off. */
function Stranger({
  pending,
  onBack,
  onReport,
}: {
  pending: boolean;
  onBack: () => void;
  onReport: (name: string) => void;
}) {
  const t = useTranslations('gate');
  const field = useRef<HTMLInputElement>(null);
  return (
    <form
      className="mx-auto flex w-full max-w-form flex-1 flex-col gap-6"
      onSubmit={(event) => {
        event.preventDefault();
        if (!pending) onReport(field.current?.value.trim() ?? '');
      }}
    >
      <BackButton onBack={onBack} />
      <h1 className="text-h1 font-semibold">{t('strangerTitle')}</h1>
      <p className="text-h3">{t('strangerBody')}</p>
      <Input
        ref={field}
        label={t('strangerName')}
        name="presented_person"
        maxLength={200}
        autoComplete="off"
        dir="auto"
        className="[&_input]:min-h-touch-lg"
      />
      <Button
        type="submit"
        variant="destructive"
        loading={pending}
        className="min-h-kiosk-action rounded-xl text-h3 font-semibold"
      >
        {t('strangerReport')}
      </Button>
    </form>
  );
}
