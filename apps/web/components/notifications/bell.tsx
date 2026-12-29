'use client';

import { formatNumber } from '@kf/i18n';
import { Bell } from 'lucide-react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import type { Surface } from '@/lib/surfaces';
import { useUnreadCount } from './data';

/** A number on the corner of an icon. Whoever renders it says the number in words. */
export function CountBadge({ count }: { count: number }) {
  const locale = useLocale();
  return count > 0 ? (
    <span
      aria-hidden
      className="absolute end-0 top-0 min-w-5 rounded-full bg-danger-600 px-1 text-center text-caption font-semibold text-inverse"
    >
      {count > 9 ? '9+' : formatNumber(count, locale)}
    </span>
  ) : null;
}

/** The way to the inbox, with the number of unread notifications (Design §18). */
export function NotificationBell({ surface }: { surface: Surface }) {
  const t = useTranslations('notifications');
  const unread = useUnreadCount(surface);
  return (
    <Link
      href={`/${surface}/inbox`}
      className="focus-ring relative flex size-touch shrink-0 items-center justify-center rounded-md"
    >
      <Bell aria-hidden className="size-5" />
      <CountBadge count={unread} />
      <span className="sr-only">{t('bell', { count: unread })}</span>
    </Link>
  );
}
