'use client';

import { formatDate, formatNumber } from '@kf/i18n';
import { Badge, buttonVariants, cn } from '@kf/ui';
import { CircleCheck, ClipboardList, CloudUpload, TriangleAlert, X } from 'lucide-react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { CheckInCard } from '@/components/attendance/check-in-card';
import { PresenceBadge, RosterReady, useClock, useNow } from '@/components/attendance/parts';
import { RosterPhoto } from '@/components/attendance/photo';
import { AlertBadge, AlertChips } from '@/components/children/alerts';
import { Medications, useGaps, useMissing } from '@/components/teacher/care';
import { RoomPicker } from '@/components/teacher/room-picker';
import { logFor } from '@/lib/activity/preselect';
import { usePresence, useRoster, useTimeZone } from '@/lib/attendance/provider';
import { useRoom } from '@/lib/attendance/room';
import type { RosterChild } from '@/lib/attendance/types';
import { useQueueState } from '@/lib/offline/provider';
import { pendingCount } from '@/lib/offline/queue';
import { recordHref } from '@/lib/surfaces';
import { useOnline } from '@/lib/use-online';

/** The classroom today: who is in, and check-in for whoever did not pass the gate (Design §08). */
export function Today() {
  const t = useTranslations('sections');
  return (
    <>
      <h1 className="sr-only">{t('today')}</h1>
      <RosterReady>
        <Classroom />
      </RosterReady>
    </>
  );
}

function Classroom() {
  const t = useTranslations('today');
  const locale = useLocale();
  const { room, children } = useRoom();
  const gaps = useGaps(room?.id);
  const [open, setOpen] = useState<string | null>(null);
  const [done, setDone] = useState<{ name: string; waiting: boolean } | null>(null);
  const grid = useRef<HTMLUListElement>(null);

  const child = children.find(({ id }) => id === open);

  const close = () => {
    setOpen(null);
    grid.current?.querySelector<HTMLElement>(`[data-child="${open}"]`)?.focus();
  };

  return (
    <div className="mx-auto flex w-full max-w-content flex-col gap-4 md:flex-row md:items-start md:gap-6">
      <section className="flex min-w-0 flex-1 flex-col gap-4">
        <RoomPicker onChange={() => setOpen(null)} />
        <Summary roster={children} />
        <Link
          href="/teacher/incidents"
          className={cn(buttonVariants({ variant: 'secondary' }), 'self-start')}
        >
          <TriangleAlert aria-hidden className="me-2 size-5" />
          {t('incidents')}
        </Link>
        {room ? <Medications key={room.id} roomId={room.id} /> : null}
        <p role="status" className={done ? 'flex flex-wrap items-center gap-2 font-medium' : ''}>
          {done ? (
            <>
              <CircleCheck aria-hidden className="size-6 shrink-0 text-success-600" />
              {t(done.waiting ? 'doneWaiting' : 'done', { name: done.name })}
            </>
          ) : null}
        </p>
        {children.length === 0 ? (
          <div>
            <p className="text-h3 font-medium">{t('empty')}</p>
            <p className="mt-1 text-secondary">{t('emptyHint')}</p>
          </div>
        ) : (
          <ul
            ref={grid}
            className={cn(
              'grid grid-cols-2 gap-3 sm:grid-cols-3',
              child ? 'xl:grid-cols-4' : 'lg:grid-cols-4 xl:grid-cols-5',
            )}
          >
            {children.map((entry) => (
              <li key={entry.id} className="flex">
                <Tile
                  child={entry}
                  missing={gaps(entry.id)}
                  open={entry.id === open}
                  onOpen={() => {
                    setDone(null);
                    setOpen(entry.id);
                  }}
                />
              </li>
            ))}
          </ul>
        )}
      </section>
      {child ? (
        <Detail
          key={child.id}
          child={child}
          onClose={close}
          onDone={(waiting) => {
            setDone({ name: child.name[locale], waiting });
            close();
          }}
        />
      ) : null}
    </div>
  );
}

/** Design §18: the day, how many are in, and whether everything here has reached the server. */
function Summary({ roster }: { roster: readonly RosterChild[] }) {
  const t = useTranslations();
  const locale = useLocale();
  const timeZone = useTimeZone();
  const clock = useClock();
  const now = useNow();
  const online = useOnline();
  const presence = usePresence();
  const waiting = useQueueState(pendingCount);
  const confirmedAt = useRoster(({ header }) => header?.confirmedAt);
  const present = roster.filter((child) => presence(child).state === 'present').length;
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-lg border border-default bg-surface p-4 shadow-1">
      <div>
        <p className="text-h2 font-semibold">
          {t('today.present', {
            present: formatNumber(present, locale),
            total: formatNumber(roster.length, locale),
          })}
        </p>
        <p className="text-body-sm text-secondary">
          {formatDate(new Date(now), locale, { timeZone })}
        </p>
      </div>
      {waiting > 0 ? (
        <Badge tone="warning" icon={CloudUpload}>
          {t('offline.queued', { count: waiting })}
        </Badge>
      ) : confirmedAt === undefined ? null : online ? (
        <Badge tone="success" icon={CircleCheck}>
          {t('today.synced')}
        </Badge>
      ) : (
        <span className="text-body-sm text-secondary">
          {t('today.asOf', { time: clock(confirmedAt) })}
        </span>
      )}
    </div>
  );
}

function Tile({
  child,
  missing,
  open,
  onOpen,
}: {
  child: RosterChild;
  missing: ReturnType<ReturnType<typeof useGaps>>;
  open: boolean;
  onOpen: () => void;
}) {
  const describeMissing = useMissing();
  const locale = useLocale();
  const presence = usePresence()(child);
  const name = child.name[locale];
  return (
    <button
      type="button"
      data-child={child.id}
      aria-expanded={open}
      onClick={onOpen}
      className={cn(
        'focus-ring flex min-h-kiosk-action w-full flex-col items-center gap-2 rounded-lg border p-3 text-center shadow-1 active:bg-sunken',
        open ? 'border-primary-600 bg-primary-100' : 'border-default bg-surface',
      )}
    >
      <RosterPhoto mediaId={child.photo_media_id} name={name} onTint={open} />
      <bdi className="line-clamp-2 font-semibold">{name}</bdi>
      <span className="mt-auto flex flex-wrap justify-center gap-1">
        <PresenceBadge now={presence} />
        {child.alerts.map((alert) => (
          <AlertBadge key={alert.id} alert={alert} />
        ))}
        {missing.length > 0 ? <Badge icon={ClipboardList}>{describeMissing(missing)}</Badge> : null}
      </span>
    </button>
  );
}

/**
 * Beside the grid on a tablet, over the lower part of the screen on a phone, so
 * that the button is under the thumb.
 */
function Detail({
  child,
  onClose,
  onDone,
}: {
  child: RosterChild;
  onClose: () => void;
  onDone: (waiting: boolean) => void;
}) {
  const t = useTranslations('today');
  const locale = useLocale();
  const online = useOnline();
  const presence = usePresence()(child);
  // Fixed when the child is chosen: a refresh must not swap the panel under a finger.
  const [canCheckIn] = useState(presence.state !== 'present');
  const panel = useRef<HTMLElement>(null);
  const name = child.name[locale];

  useEffect(() => panel.current?.focus(), []);

  return (
    <>
      <div
        aria-hidden
        className="fixed inset-0 z-modal bg-neutral-950/50 md:hidden"
        onClick={onClose}
      />
      <aside
        ref={panel}
        tabIndex={-1}
        aria-label={name}
        onKeyDown={({ key }) => {
          if (key === 'Escape') onClose();
        }}
        className="fixed inset-x-0 bottom-0 z-modal flex max-h-dvh flex-col gap-4 overflow-y-auto rounded-t-xl bg-surface p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] shadow-3 outline-none md:sticky md:top-16 md:z-base md:w-1/2 md:max-w-sheet md:shrink-0 md:rounded-xl md:border md:border-default md:p-6 md:shadow-1"
      >
        <button
          type="button"
          aria-label={t('close')}
          onClick={onClose}
          className="focus-ring flex size-touch-lg shrink-0 items-center justify-center self-end rounded-md"
        >
          <X aria-hidden className="size-6" />
        </button>
        {canCheckIn ? (
          <CheckInCard
            child={child}
            photo="card"
            onDone={({ kind }) => onDone(kind === 'waiting')}
          />
        ) : (
          <>
            <div className="flex items-center gap-4">
              <RosterPhoto mediaId={child.photo_media_id} name={name} size="card" />
              <div className="flex min-w-0 flex-col items-start gap-2">
                <h2 className="line-clamp-2 text-h1 font-bold">
                  <bdi>{name}</bdi>
                </h2>
                <PresenceBadge now={presence} />
              </div>
            </div>
            <AlertChips alerts={child.alerts} />
            <Link
              href="/teacher/log"
              onClick={() => logFor(child.id)}
              className={cn(buttonVariants({ variant: 'primary' }), 'min-h-touch-lg')}
            >
              {t('logActivity')}
            </Link>
            <p className="text-secondary">{t('pickupAtGate')}</p>
          </>
        )}
        {online ? (
          <Link
            href={recordHref('teacher', 'children', child.id)}
            className="focus-ring flex min-h-touch-lg items-center justify-center rounded-md font-medium text-primary-600 underline underline-offset-4"
          >
            {t('openRecord')}
          </Link>
        ) : null}
      </aside>
    </>
  );
}
