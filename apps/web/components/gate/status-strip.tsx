'use client';

import { Badge } from '@kf/ui';
import { CloudUpload } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { OnlineStatus } from '@/components/online-status';
import { useQueueState } from '@/lib/offline/provider';
import { pendingCount } from '@/lib/offline/queue';
import { GateClock } from './clock';

/** What staff can see without touching anything: the time, the connection, and what waits. */
export function StatusStrip() {
  const t = useTranslations('offline');
  const waiting = useQueueState(pendingCount);
  return (
    <>
      <GateClock />
      <OnlineStatus />
      {waiting > 0 ? (
        <Badge tone="warning" icon={CloudUpload}>
          {t('queued', { count: waiting })}
        </Badge>
      ) : null}
    </>
  );
}
