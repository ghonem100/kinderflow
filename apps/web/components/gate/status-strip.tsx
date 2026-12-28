'use client';

import { Badge } from '@kf/ui';
import { CloudUpload } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { OnlineStatus } from '@/components/online-status';
import { usePresence, useRoster } from '@/lib/attendance/provider';
import { useQueueState } from '@/lib/offline/provider';
import { pendingCount } from '@/lib/offline/queue';
import { GateClock } from './clock';

/** What staff see without touching anything: where, when, the connection, who is in, what waits. */
export function StatusStrip() {
  const t = useTranslations();
  const locale = useLocale();
  const waiting = useQueueState(pendingCount);
  const branch = useRoster(({ header }) => header?.branch);
  const children = useRoster((state) => state.children);
  const presence = usePresence();
  const present = [...children.values()].filter((child) => presence(child).state === 'present');
  return (
    <>
      {branch ? <bdi className="truncate text-h3 font-semibold">{branch.name[locale]}</bdi> : null}
      <GateClock />
      <OnlineStatus />
      {branch ? (
        <span className="text-h3 font-semibold whitespace-nowrap">
          {t('attendance.presentCount', { count: present.length })}
        </span>
      ) : null}
      {waiting > 0 ? (
        <Badge tone="warning" icon={CloudUpload}>
          {t('offline.queued', { count: waiting })}
        </Badge>
      ) : null}
    </>
  );
}
