'use client';

import { Skeleton } from '@kf/ui';
import { useTranslations } from 'next-intl';
import { AlertsStrip } from '@/components/analytics/alerts';
import { useOverview, useScope } from '@/components/analytics/data';
import { BranchComparison } from '@/components/analytics/figures';
import { Freshness } from '@/components/analytics/filters';
import { KpiRow } from '@/components/analytics/kpis';
import { ApiErrorCard } from '@/components/api-error-card';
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
      <Figures />
    </div>
  );
}

/** The figures of a branch, without money (Design §06). */
function Figures() {
  const t = useTranslations('analytics');
  const scope = useScope();
  const { data: overview, error, refetch } = useOverview(scope);
  return (
    <div className="flex flex-col gap-4">
      <div>
        <h2 className="text-h2 font-semibold">{t('thisMonth')}</h2>
        {overview ? <Freshness projectedAt={overview.projected_at} /> : null}
      </div>
      {error && !overview ? (
        <ApiErrorCard error={error} onRetry={() => void refetch()} />
      ) : (
        <>
          <KpiRow
            overview={overview}
            hrefOf={(code) => scope.href('/console/analytics', code)}
            expected={3}
          />
          {overview ? (
            <>
              <AlertsStrip alerts={overview.alerts} currency={overview.currency} />
              <BranchComparison
                overview={overview}
                hrefOf={(branch) => `/console/analytics?${new URLSearchParams({ branch })}`}
              />
            </>
          ) : null}
        </>
      )}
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
