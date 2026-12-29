'use client';

import { formatNumber } from '@kf/i18n';
import { Bell } from 'lucide-react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { useUnreadCount } from './data';

/** The way to the inbox, with the number of unread notifications (Design §18). */
export function NotificationBell() {
  const t = useTranslations('notifications');
  const locale = useLocale();
  const unread = useUnreadCount();
  return (
    <Link
      href="/parent/inbox"
      aria-label={t('bell', { count: unread })}
      className="focus-ring relative flex size-touch items-center justify-center rounded-md"
    >
      <Bell aria-hidden className="size-5" />
      {unread > 0 ? (
        <span
          aria-hidden
          className="absolute end-0 top-0 min-w-5 rounded-full bg-danger-600 px-1 text-center text-caption font-semibold text-inverse"
        >
          {unread > 9 ? '9+' : formatNumber(unread, locale)}
        </span>
      ) : null}
    </Link>
  );
}
