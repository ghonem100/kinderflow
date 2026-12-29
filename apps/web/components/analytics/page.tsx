'use client';

import { formatDay, formatDayShort } from '@kf/i18n';
import { useLocale, useTranslations } from 'next-intl';
import { usePercent } from '@/components/billing/data';
import { Figure } from '@/components/charts/figure';
import { LineChart } from '@/components/charts/line-chart';
import { shareScale } from '@/components/charts/scale';
import { Loaded } from '@/components/children/section';
import { DataTable } from '@/components/data-table';
import { useViewer } from '@/components/roles';
import { lastKnown, useOverview, useScope, type Kpi } from './data';
import { AttendanceFigure, EngagementFigure, OccupancyFigure, RevenueFigure } from './figures';
import { Freshness, ScopeFilters } from './filters';

/** Two years, which is what the API keeps in one answer. */
const MONTHS = 24;

export function AnalyticsPage() {
  const t = useTranslations();
  const { is } = useViewer();
  const scope = useScope();
  const query = useOverview(scope);
  const kpi = (code: Kpi['code']) => query.data?.kpis.find((entry) => entry.code === code);
  const occupancy = kpi('occupancy');
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-h1 font-semibold">{t('sections.analytics')}</h1>
        {query.data ? <Freshness projectedAt={query.data.projected_at} /> : null}
      </div>
      <ScopeFilters scope={scope} />
      <Loaded query={query}>
        {(overview) => (
          <>
            <OccupancyFigure overview={overview} />
            {occupancy ? <OccupancyTrend kpi={occupancy} /> : null}
          </>
        )}
      </Loaded>
      <AttendanceFigure scope={scope} />
      <EngagementFigure scope={scope} target={kpi('engagement')?.target ?? null} />
      {is('OWNER') ? <RevenueFigure branch={scope.branch} months={MONTHS} /> : null}
    </div>
  );
}

function OccupancyTrend({ kpi: { series, target } }: { kpi: Kpi }) {
  const t = useTranslations('analytics');
  const locale = useLocale();
  const percent = usePercent();
  const last = lastKnown(series, ({ value }) => value);
  const values = series.map(({ value }) => value);
  if (!last) return null;
  return (
    <Figure
      title={t('occupancy.trend')}
      table={
        <DataTable
          caption={t('occupancy.trend')}
          rows={[...series].reverse()}
          rowKey={({ date }) => date}
          columns={[
            { id: 'day', label: t('day'), cell: ({ date }) => formatDay(date, locale) },
            {
              id: 'share',
              label: t('kpis.occupancy'),
              numeric: true,
              cell: ({ value }) => (value === null ? '–' : percent(value)),
            },
          ]}
        />
      }
    >
      <LineChart
        summary={t('occupancy.summary', {
          day: formatDay(last.date, locale),
          share: percent(last.value ?? 0),
        })}
        entries={series.map(({ date }) => ({
          label: formatDay(date, locale),
          short: formatDayShort(date, locale),
        }))}
        series={[{ name: t('kpis.occupancy'), values }]}
        scale={shareScale(values)}
        format={percent}
        target={
          target === null ? null : { label: t('target', { share: percent(target) }), value: target }
        }
        none={t('noFigure')}
      />
    </Figure>
  );
}
