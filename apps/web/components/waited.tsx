'use client';

import { Badge } from '@kf/ui';
import { Hourglass, TriangleAlert } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useNow } from '@/components/attendance/parts';

/** "2 hours ago", for whatever waits for somebody. */
export function useWaited(): (since: string) => { readonly ms: number; readonly text: string } {
  const t = useTranslations('incidents');
  const now = useNow(60_000);
  return (since) => {
    const ms = Math.max(0, now - Date.parse(since));
    const minutes = Math.floor(ms / 60_000);
    const hours = Math.floor(minutes / 60);
    const text =
      hours >= 48
        ? t('ageDays', { count: Math.floor(hours / 24) })
        : hours > 0
          ? t('ageHours', { count: hours })
          : t('ageMinutes', { count: minutes });
    return { ms, text };
  };
}

/** How long an entry has been waiting. With `within`, whether that is too long. */
export function Waited({ since, within }: { since: string; within?: number }) {
  const t = useTranslations('incidents');
  const { ms, text } = useWaited()(since);
  return within !== undefined && ms > within ? (
    <Badge tone="danger" icon={TriangleAlert}>
      {t('late', { age: text })}
    </Badge>
  ) : (
    <Badge icon={Hourglass}>{text}</Badge>
  );
}
