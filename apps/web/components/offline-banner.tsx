'use client';

import { CloudUpload, WifiOff } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useQueueState } from '@/lib/offline/provider';
import { pendingCount } from '@/lib/offline/queue';
import { useOnline } from '@/lib/use-online';

/**
 * Design §05: a persistent amber strip with the queued count. It also stays
 * while a failed sync waits for its next attempt. The live region is always
 * present, because screen readers ignore one that appears with its text.
 */
export function OfflineBanner() {
  const t = useTranslations('offline');
  const online = useOnline();
  const count = useQueueState(pendingCount);
  const retrying = useQueueState(({ sync }) => sync === 'retrying');
  const Icon = online ? CloudUpload : WifiOff;
  return (
    <div role="status" data-testid="offline-banner">
      {!online || retrying ? (
        <p className="flex flex-wrap items-center gap-2 bg-warning-100 px-4 py-2 text-body-sm font-medium text-primary">
          <Icon aria-hidden className="size-5 shrink-0 text-warning-600" />
          <span>{t(online ? 'retrying' : 'banner')}</span>
          {count > 0 ? <span>{t('queued', { count })}</span> : null}
        </p>
      ) : null}
    </div>
  );
}
