'use client';

import { buttonVariants } from '@kf/ui';
import { FileDown } from 'lucide-react';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { AlertsStrip } from '@/components/analytics/alerts';
import { useOverview, useScope, type KpiCode, type Overview } from '@/components/analytics/data';
import {
  AgingFigure,
  AttendanceFigure,
  BranchComparison,
  OccupancyFigure,
  RevenueFigure,
} from '@/components/analytics/figures';
import { Freshness, ScopeFilters } from '@/components/analytics/filters';
import { KpiRow } from '@/components/analytics/kpis';
import { ApiErrorCard } from '@/components/api-error-card';
import { Panel, TextLink } from '@/components/billing/parts';
import { AiQuota, useAiUsage } from '@/components/settings/ai';

/** The owner's first page (Design §10 and §18, KF-S7-FE-001). */
export function OwnerDashboard() {
  const t = useTranslations();
  const scope = useScope();
  const query = useOverview(scope);
  const { data: overview, error, refetch } = query;
  const hrefOf = (code: KpiCode, { to, branch_id }: Overview): string => {
    const branch = branch_id ? { branch: branch_id } : {};
    // The collection is that of the cycle of the last day.
    if (code === 'collection') {
      return `/console/invoices?${new URLSearchParams({ cycle: to.slice(0, 7), ...branch })}`;
    }
    return code === 'outstanding' ? '/console/aging' : scope.href('/console/analytics', code);
  };
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-h1 font-semibold">{t('sections.dashboard')}</h1>
          {overview ? <Freshness projectedAt={overview.projected_at} /> : null}
        </div>
        <Link
          href="/console/exports"
          className={buttonVariants({ variant: 'secondary', className: 'gap-2' })}
        >
          <FileDown aria-hidden className="size-5" />
          {t('sections.exports')}
        </Link>
      </div>
      <ScopeFilters scope={scope} />
      {error && !overview ? (
        <ApiErrorCard error={error} onRetry={() => void refetch()} />
      ) : (
        <>
          <KpiRow overview={overview} hrefOf={hrefOf} expected={6} />
          {overview ? <AlertsStrip alerts={overview.alerts} currency={overview.currency} /> : null}
        </>
      )}
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <RevenueFigure branch={scope.branch} months={12} />
        {overview ? <OccupancyFigure overview={overview} /> : null}
        <AgingFigure branch={scope.branch} />
        <AttendanceFigure scope={scope} />
      </div>
      {overview ? (
        <BranchComparison
          overview={overview}
          hrefOf={(branch) => `/console?${new URLSearchParams({ branch })}`}
        />
      ) : null}
      <AiToday />
    </div>
  );
}

/** What the drafts use today. Not there while the platform has no AI. */
function AiToday() {
  const t = useTranslations();
  const { data } = useAiUsage();
  if (!data) return null;
  return (
    <Panel title={t('ai.title')} className="max-w-form">
      <AiQuota usage={data} />
      <TextLink href="/console/settings">{t('sections.settings')}</TextLink>
    </Panel>
  );
}
