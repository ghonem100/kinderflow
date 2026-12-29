'use client';

import { formatDateTime } from '@kf/i18n';
import { Button } from '@kf/ui';
import { useLocale, useTranslations } from 'next-intl';
import { useStore } from 'zustand';
import { useNow } from '@/components/attendance/parts';
import { endNaps, isForgotten, naps } from '@/lib/activity/naps';
import { useTimeZone } from '@/lib/attendance/provider';
import type { RosterChild } from '@/lib/attendance/types';

/** Naps of an earlier day that nobody ended. The app does not guess when the child woke. */
export function ForgottenNaps({ roster }: { roster: readonly RosterChild[] }) {
  const t = useTranslations('log');
  const locale = useLocale();
  const timeZone = useTimeZone();
  const now = useNow();
  const left = useStore(naps).flatMap((nap) => {
    const child = roster.find(({ id }) => id === nap.childId);
    return child && isForgotten(nap, timeZone, now) ? [{ child, nap }] : [];
  });
  if (left.length === 0) return null;
  return (
    <div role="alert" className="rounded-md bg-warning-100 p-3">
      <p className="font-medium">{t('forgottenTitle')}</p>
      <ul>
        {left.map(({ child, nap }) => (
          <li key={child.id} className="flex items-center justify-between gap-3">
            <span>
              {t('forgotten', {
                name: child.name[locale],
                time: formatDateTime(nap.startedAt, locale, { timeZone }),
              })}
            </span>
            <Button variant="ghost" className="min-h-touch-lg" onClick={() => endNaps([child.id])}>
              {t('forget')}
            </Button>
          </li>
        ))}
      </ul>
    </div>
  );
}
