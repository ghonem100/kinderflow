'use client';

import { formatDateTime } from '@kf/i18n';
import { Button, Skeleton, cn } from '@kf/ui';
import {
  Bell,
  Clock,
  FileText,
  LogIn,
  LogOut,
  Pill,
  ShieldAlert,
  type LucideIcon,
} from 'lucide-react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { ApiErrorCard } from '@/components/api-error-card';
import { reportHref } from '@/components/family/day-title';
import { chooseChild } from '@/lib/family/child';
import { useInbox, useMarkRead, type Notification } from './data';

/** The events with a text of their own. Any other gets a general one. */
const KNOWN = {
  ReportPublished: FileText,
  ChildCheckedIn: LogIn,
  ChildCheckedOut: LogOut,
  LatePickupFlagged: Clock,
  MedicationAdministered: Pill,
  UnauthorizedPickupAttempted: ShieldAlert,
} as const satisfies Record<string, LucideIcon>;
type Known = keyof typeof KNOWN;
const isKnown = (type: string): type is Known => type in KNOWN;

/** Everything the nursery told this parent. Opening the page counts as reading it. */
export function Inbox() {
  const t = useTranslations();
  const { data, error, refetch, hasNextPage, isFetchingNextPage, fetchNextPage } = useInbox();
  const markRead = useMarkRead();
  const rows = data?.pages.flatMap((page) => page.data);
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

  return (
    <div className="mx-auto w-full max-w-form">
      <h1 className="mb-4 text-h1 font-semibold">{t('shell.notifications')}</h1>
      {error ? (
        <div className="mb-4">
          <ApiErrorCard error={error} onRetry={() => void refetch()} />
        </div>
      ) : null}
      {rows ? (
        rows.length === 0 ? (
          <p className="text-secondary">{t('notifications.empty')}</p>
        ) : (
          <ul className="flex flex-col gap-3">
            {rows.map((row) => (
              <Row key={row.id} row={row} fresh={fresh.has(row.id)} />
            ))}
          </ul>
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

function hrefOf({ type, child, data }: Notification): string | null {
  if (!child) return null;
  return type === 'ReportPublished' && typeof data.date === 'string'
    ? reportHref(child.id, data.date)
    : '/parent';
}

function Row({ row, fresh }: { row: Notification; fresh: boolean }) {
  const t = useTranslations('notifications');
  const locale = useLocale();
  const { type, child, category, created_at } = row;
  const Icon = isKnown(type) ? KNOWN[type] : Bell;
  // The nursery may have taken the child from this parent's list: then no name is known.
  const text =
    isKnown(type) && child ? t(`text.${type}`, { name: child.name[locale] }) : t('general');
  const href = hrefOf(row);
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
        {href && child ? (
          <Link
            href={href}
            onClick={() => chooseChild(child.id)}
            className="focus-ring rounded-sm font-medium after:absolute after:inset-0"
          >
            {text}
          </Link>
        ) : (
          <p className="font-medium">{text}</p>
        )}
        <p className="text-body-sm text-secondary">{formatDateTime(created_at, locale)}</p>
      </div>
    </li>
  );
}
