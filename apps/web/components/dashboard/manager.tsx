'use client';

import { Skeleton } from '@kf/ui';
import { useTranslations } from 'next-intl';
import { useApprovals, waitingIn } from '@/components/approvals/data';
import { ApprovalSummary } from '@/components/approvals/summary';
import { TextLink } from '@/components/billing/parts';
import { PresenceToday } from './today';

/** The branch manager's first page: what waits for a decision, then the day (KF-S7-FE-004). */
export function ManagerDashboard() {
  const t = useTranslations();
  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-h1 font-semibold">{t('sections.dashboard')}</h1>
      <WaitingForYou />
      <PresenceToday />
    </div>
  );
}

function WaitingForYou() {
  const t = useTranslations('approvals');
  const waiting = waitingIn(useApprovals());
  const known = waiting.every(({ count }) => count !== null);
  const failed = waiting.some((entry) => entry.failed);
  return (
    <section aria-labelledby="waiting">
      <h2 id="waiting" className="mb-3 text-h2 font-semibold">
        {t('waiting')}
      </h2>
      <ApprovalSummary waiting={waiting} />
      {failed ? (
        // Silence would read as "nothing waits". The inbox says which list failed, and tries again.
        <p role="alert" className="mt-3">
          {t('incomplete')} <TextLink href="/console/approvals">{t('openInbox')}</TextLink>
        </p>
      ) : known ? (
        waiting.every(({ count }) => count === 0) ? (
          <p className="text-secondary">{t('empty')}</p>
        ) : null
      ) : (
        <Skeleton className="mt-3 h-touch w-full" />
      )}
    </section>
  );
}
