'use client';

import { DEFAULT_TIME_ZONE, formatDateTime, formatTime } from '@kf/i18n';
import { Button, Skeleton, buttonVariants, cn } from '@kf/ui';
import { useMutation } from '@tanstack/react-query';
import {
  Banknote,
  Bell,
  CheckCheck,
  Clock,
  Download,
  FileText,
  Hourglass,
  LogIn,
  LogOut,
  Megaphone,
  MessageCircle,
  Pill,
  Receipt,
  ReceiptText,
  Settings2,
  ShieldAlert,
  TriangleAlert,
  type LucideIcon,
} from 'lucide-react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { ApiErrorCard } from '@/components/api-error-card';
import { reportHref, useDayTitle } from '@/components/family/day-title';
import { Failure } from '@/components/forms/parts';
import { dayIn } from '@/lib/attendance/view';
import { chooseChild } from '@/lib/family/child';
import { recordHref, type Surface } from '@/lib/surfaces';
import { useAcknowledge, useInbox, useMarkRead, useSafetyAlerts, type Notification } from './data';

/** The events with a text of their own. Any other gets a general one. */
const ABOUT_CHILD = {
  ReportPublished: FileText,
  ChildCheckedIn: LogIn,
  ChildCheckedOut: LogOut,
  LatePickupFlagged: Clock,
  MedicationAdministered: Pill,
  UnauthorizedPickupAttempted: ShieldAlert,
  MessageSent: MessageCircle,
  IncidentFiled: TriangleAlert,
  IncidentApproved: TriangleAlert,
  IncidentAcknowledged: CheckCheck,
  InvoiceIssued: Receipt,
  InvoiceOverdue: Hourglass,
  CreditIssued: ReceiptText,
} as const satisfies Record<string, LucideIcon>;
const ABOUT_WORK = {
  DataExported: Download,
  BreakGlassAccessed: ShieldAlert,
  TenantExportCompleted: ShieldAlert,
  AnnouncementPublished: Megaphone,
  PaymentRecorded: Banknote,
} as const satisfies Record<string, LucideIcon>;
const isIn = <T extends object>(table: T, type: string): type is Extract<keyof T, string> =>
  Object.hasOwn(table, type);

const waits = ({ category, acknowledged_at }: Notification): boolean =>
  category === 'SAFETY' && acknowledged_at === null;

/**
 * Everything the nursery told this person, by day (Design §05). Opening the page
 * counts as reading it, except for a safety alert: that one stays on top until the
 * person says that they saw it.
 */
export function Inbox({ surface }: { surface: Surface }) {
  const t = useTranslations();
  const dayTitle = useDayTitle();
  const { data, error, refetch, hasNextPage, isFetchingNextPage, fetchNextPage } =
    useInbox(surface);
  const alerts = useSafetyAlerts(surface);
  const markRead = useMarkRead(surface);
  const acknowledge = useAcknowledge(surface);
  const title = useRef<HTMLHeadingElement>(null);
  const all = data?.pages.flatMap((page) => page.data);
  const rows = all?.filter((row) => !waits(row));
  // An old alert may be pages away, so they are asked for on their own too.
  const pinned = [
    ...new Map(
      [...(alerts.data ?? []), ...(all ?? [])].filter(waits).map((row) => [row.id, row]),
    ).values(),
  ];
  // What was unread when it came stays marked while the page is open.
  const [fresh, setFresh] = useState<ReadonlySet<string>>(new Set());
  const told = useRef(new Set<string>());

  useEffect(() => {
    const ids = (rows ?? [])
      .filter(({ id, read_at }) => read_at === null && !told.current.has(id))
      .map(({ id }) => id);
    if (ids.length === 0) return;
    ids.forEach((id) => told.current.add(id));
    setFresh((before) => new Set([...before, ...ids]));
    // The API takes a hundred. When it fails they stay unread, and the next visit tries again.
    for (let at = 0; at < ids.length; at += 100) {
      markRead(ids.slice(at, at + 100)).catch(() => undefined);
    }
    // `rows` and `markRead` are new on every render; the data is what changes.
  }, [data]);

  const days = new Map<string, Notification[]>();
  for (const row of rows ?? []) {
    const day = dayIn(DEFAULT_TIME_ZONE, row.created_at);
    days.set(day, [...(days.get(day) ?? []), row]);
  }
  return (
    <div className="mx-auto w-full max-w-form">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h1 ref={title} tabIndex={-1} className="text-h1 font-semibold outline-none">
          {t('shell.notifications')}
        </h1>
        <Link
          href={`/${surface}/preferences`}
          className="focus-ring inline-flex min-h-touch items-center gap-2 rounded-md font-medium text-primary-600"
        >
          <Settings2 aria-hidden className="size-5" />
          {t('notifications.toPreferences')}
        </Link>
      </div>
      {/* A teacher has no tab for these two (Design §06), so the way to them is here. */}
      {surface === 'teacher' ? (
        <div className="mb-6 flex flex-col gap-3">
          {(
            [
              ['messages', MessageCircle, 'toMessages'],
              ['announcements', Megaphone, 'toAnnouncements'],
            ] as const
          ).map(([section, Icon, label]) => (
            <Link
              key={section}
              href={`/teacher/${section}`}
              className={cn(buttonVariants({ variant: 'secondary' }), 'min-h-touch-lg w-full')}
            >
              <Icon aria-hidden className="size-5" />
              {t(`notifications.${label}`)}
            </Link>
          ))}
        </div>
      ) : null}
      {pinned.length > 0 ? (
        <section aria-labelledby="safety-alerts" className="mb-6">
          <h2 id="safety-alerts" className="mb-3 text-h3 font-semibold text-danger-600">
            {t('notifications.safety')}
          </h2>
          <ul className="flex flex-col gap-3">
            {pinned.map((row) => (
              <Alert
                key={row.id}
                row={row}
                surface={surface}
                acknowledge={() => acknowledge(row.id)}
                // The alert leaves with its button, so the focus needs a place.
                onDone={() => title.current?.focus()}
              />
            ))}
          </ul>
        </section>
      ) : null}
      {error ? (
        <div className="mb-4">
          <ApiErrorCard error={error} onRetry={() => void refetch()} />
        </div>
      ) : null}
      {rows ? (
        rows.length === 0 && pinned.length === 0 ? (
          <p className="text-secondary">{t('notifications.empty')}</p>
        ) : (
          <div className="flex flex-col gap-6">
            {[...days].map(([day, list]) => (
              <section key={day} aria-labelledby={`day-${day}`}>
                <h2 id={`day-${day}`} className="mb-3 text-h3 font-semibold">
                  {dayTitle(day, DEFAULT_TIME_ZONE)}
                </h2>
                <ul className="flex flex-col gap-3">
                  {list.map((row) => (
                    <Row key={row.id} row={row} surface={surface} fresh={fresh.has(row.id)} />
                  ))}
                </ul>
              </section>
            ))}
          </div>
        )
      ) : error ? null : (
        <Skeleton className="h-kiosk-action w-full" />
      )}
      {hasNextPage ? (
        <Button
          variant="secondary"
          className="mt-4"
          loading={isFetchingNextPage}
          onClick={() => void fetchNextPage()}
        >
          {t('common.more')}
        </Button>
      ) : null}
    </div>
  );
}

function hrefOf({ type, child, data }: Notification, surface: Surface): string | null {
  if (typeof data.incident_id === 'string')
    return recordHref(surface, 'incidents', data.incident_id);
  if (typeof data.conversation_id === 'string')
    return recordHref(surface, 'messages', data.conversation_id);
  if (typeof data.announcement_id === 'string')
    return recordHref(surface, 'announcements', data.announcement_id);
  if (typeof data.payment_id === 'string') return recordHref(surface, 'payments', data.payment_id);
  if (typeof data.invoice_id === 'string') return recordHref(surface, 'invoices', data.invoice_id);
  if (!child) return null;
  // Staff find the pickup list and the phone numbers in the child's record.
  if (surface !== 'parent') return recordHref(surface, 'children', child.id);
  return type === 'ReportPublished' && typeof data.date === 'string'
    ? reportHref(child.id, data.date)
    : '/parent';
}

/** The text in the reader's language, and where it leads. */
function Text({ row, surface }: { row: Notification; surface: Surface }) {
  const t = useTranslations('notifications');
  const locale = useLocale();
  const { type, child, data } = row;
  // The nursery may have taken the child from this person's list: then no name is known.
  const text =
    isIn(ABOUT_CHILD, type) && child
      ? t(
          type === 'InvoiceOverdue' && data.is_reminder === true
            ? 'text.InvoiceReminder'
            : `text.${type}`,
          { name: child.name[locale] },
        )
      : isIn(ABOUT_WORK, type)
        ? t(`text.${type}`)
        : t('general');
  const href = hrefOf(row, surface);
  return href ? (
    <Link
      href={href}
      onClick={() => {
        if (surface === 'parent' && child) chooseChild(child.id);
      }}
      className="focus-ring rounded-sm font-medium after:absolute after:inset-0"
    >
      {text}
    </Link>
  ) : (
    <p className="font-medium">{text}</p>
  );
}

function Alert({
  row,
  surface,
  acknowledge,
  onDone,
}: {
  row: Notification;
  surface: Surface;
  acknowledge: () => Promise<void>;
  onDone: () => void;
}) {
  const t = useTranslations('notifications');
  const locale = useLocale();
  const seen = useMutation({ mutationFn: acknowledge, onSuccess: onDone });
  return (
    <li className="flex flex-col gap-3 rounded-lg border border-danger-600 bg-danger-100 p-4 shadow-1">
      <div className="relative flex items-start gap-3">
        <ShieldAlert aria-hidden className="mt-1 size-5 shrink-0 text-danger-600" />
        <div className="min-w-0 flex-1">
          <Text row={row} surface={surface} />
          <p className="text-body-sm">{formatDateTime(row.created_at, locale)}</p>
        </div>
      </div>
      <Failure error={seen.error} />
      <Button
        variant="secondary"
        className="self-start"
        loading={seen.isPending}
        onClick={() => seen.mutate()}
      >
        {t('acknowledge')}
      </Button>
    </li>
  );
}

function Row({ row, surface, fresh }: { row: Notification; surface: Surface; fresh: boolean }) {
  const t = useTranslations('notifications');
  const locale = useLocale();
  const { type, category, created_at } = row;
  const Icon = isIn(ABOUT_CHILD, type)
    ? ABOUT_CHILD[type]
    : isIn(ABOUT_WORK, type)
      ? ABOUT_WORK[type]
      : Bell;
  return (
    <li
      className={cn(
        'relative flex items-start gap-3 rounded-lg border p-4 shadow-1',
        fresh ? 'border-primary-600 bg-primary-100' : 'border-default bg-surface',
      )}
    >
      <Icon
        aria-hidden
        className={cn(
          'mt-1 size-5 shrink-0',
          category === 'SAFETY' ? 'text-danger-600' : 'text-primary-600',
        )}
      />
      <div className="min-w-0 flex-1">
        {fresh ? <span className="sr-only">{t('new')} </span> : null}
        <Text row={row} surface={surface} />
        <p className="text-body-sm text-secondary">{formatTime(created_at, locale)}</p>
      </div>
    </li>
  );
}
