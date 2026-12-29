'use client';

import {
  formatDay,
  formatDayShort,
  formatMoney,
  formatMoneyShort,
  formatMonth,
  formatMonthShort,
  formatNumber,
} from '@kf/i18n';
import { Select, cn } from '@kf/ui';
import { useLocale, useTranslations } from 'next-intl';
import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { usePercent } from '@/components/billing/data';
import { TextLink } from '@/components/billing/parts';
import { AGE_LOOKS, Bars, StackedBar } from '@/components/charts/bars';
import { Figure } from '@/components/charts/figure';
import { Heatmap } from '@/components/charts/heatmap';
import { LineChart } from '@/components/charts/line-chart';
import { amountScale, shareScale } from '@/components/charts/scale';
import { Loaded } from '@/components/children/section';
import { DataTable, type Column } from '@/components/data-table';
import { Money } from '@/components/money';
import {
  lastKnown,
  useAttendanceTrends,
  useEngagement,
  useOpenBalances,
  useRevenueTrends,
  type BranchFigures,
  type Overview,
  type Scope,
} from './data';

interface PanelProps {
  readonly className?: string;
  readonly footer?: ReactNode;
}

const Nothing = () => {
  const t = useTranslations('analytics');
  return <p className="text-secondary">{t('nothingYet')}</p>;
};

/** What was issued and what was collected, month by month. */
export function RevenueFigure({
  branch,
  months,
  ...panel
}: PanelProps & { branch: string; months: number }) {
  const t = useTranslations('analytics');
  const locale = useLocale();
  const query = useRevenueTrends(branch, months);
  const currency = query.data?.currency ?? 'EGP';
  const rows = query.data?.months ?? [];
  const money = (amount_minor: number) => formatMoney({ amount_minor, currency }, locale);
  const last = rows.at(-1);
  return (
    <Figure
      id="revenue"
      title={t('revenue.title')}
      note={t('revenue.note', { months: formatNumber(months, locale) })}
      table={
        <DataTable
          caption={t('revenue.title')}
          rows={[...rows].reverse()}
          rowKey={({ month }) => month}
          columns={[
            { id: 'month', label: t('month'), cell: ({ month }) => formatMonth(month, locale) },
            {
              id: 'issued',
              label: t('revenue.issued'),
              numeric: true,
              cell: ({ revenue_minor: amount_minor }) => (
                <Money value={{ amount_minor, currency }} />
              ),
            },
            {
              id: 'collected',
              label: t('revenue.collected'),
              numeric: true,
              cell: ({ collected_minor: amount_minor }) => (
                <Money value={{ amount_minor, currency }} />
              ),
            },
          ]}
        />
      }
      {...panel}
    >
      <Loaded query={query}>
        {() =>
          last ? (
            <LineChart
              summary={t('revenue.summary', {
                month: formatMonth(last.month, locale),
                issued: money(last.revenue_minor),
                collected: money(last.collected_minor),
              })}
              entries={rows.map(({ month }) => ({
                label: formatMonth(month, locale),
                short: formatMonthShort(month, locale),
              }))}
              series={[
                { name: t('revenue.issued'), values: rows.map((row) => row.revenue_minor) },
                { name: t('revenue.collected'), values: rows.map((row) => row.collected_minor) },
              ]}
              scale={amountScale(rows.flatMap((row) => [row.revenue_minor, row.collected_minor]))}
              format={money}
              tick={(amount_minor) => formatMoneyShort({ amount_minor, currency }, locale)}
              none={t('noFigure')}
            />
          ) : (
            <Nothing />
          )
        }
      </Loaded>
    </Figure>
  );
}

/** Children in care out of the places, branch by branch. */
export function OccupancyFigure({ overview, ...panel }: PanelProps & { overview: Overview }) {
  const t = useTranslations('analytics');
  const locale = useLocale();
  const percent = usePercent();
  const { branches, kpis } = overview;
  const target = kpis.find(({ code }) => code === 'occupancy')?.target ?? null;
  const share = ({ occupancy_bp }: BranchFigures) =>
    occupancy_bp === null ? t('noFigure') : percent(occupancy_bp);
  const places = ({ children, capacity }: BranchFigures) =>
    children === null || capacity === null
      ? t('noFigure')
      : t('occupancy.places', {
          children: formatNumber(children, locale),
          capacity: formatNumber(capacity, locale),
        });
  return (
    <Figure
      id="occupancy"
      title={t('occupancy.title')}
      note={target === null ? undefined : t('occupancy.note', { share: percent(target) })}
      table={
        <DataTable
          caption={t('occupancy.title')}
          rows={branches}
          rowKey={({ branch_id }) => branch_id}
          columns={[
            { id: 'branch', label: t('branch'), cell: ({ name }) => <bdi>{name[locale]}</bdi> },
            { id: 'places', label: t('occupancy.of'), numeric: true, cell: places },
            { id: 'share', label: t('kpis.occupancy'), numeric: true, cell: share },
          ]}
        />
      }
      {...panel}
    >
      {branches.length === 0 ? (
        <Nothing />
      ) : (
        <Bars
          target={target}
          max={Math.max(10_000, ...branches.map(({ occupancy_bp }) => occupancy_bp ?? 0))}
          rows={branches.map((branch) => ({
            id: branch.branch_id,
            name: (
              <>
                <bdi>{branch.name[locale]}</bdi>{' '}
                <span className="text-body-sm text-secondary">{places(branch)}</span>
              </>
            ),
            value: branch.occupancy_bp,
            text: share(branch),
          }))}
        />
      )}
    </Figure>
  );
}

/** Open balances by age. The list is the legend, the table and the way to the invoices. */
export function AgingFigure({ branch, className }: { branch: string; className?: string }) {
  const t = useTranslations();
  const locale = useLocale();
  const query = useOpenBalances(branch);
  return (
    <section
      aria-labelledby="aging-title"
      className={cn(
        'flex min-w-0 flex-col gap-4 rounded-lg border border-default bg-surface p-4 shadow-1',
        className,
      )}
    >
      <h2 id="aging-title" className="text-h3 font-semibold">
        {t('analytics.aging.title')}
      </h2>
      <Loaded query={query}>
        {({ buckets, currency, total_minor, overdue_minor }) => (
          <>
            <p>
              {t.rich('analytics.aging.total', {
                total: () => <Money value={{ amount_minor: total_minor, currency }} />,
                overdue: () => <Money value={{ amount_minor: overdue_minor, currency }} />,
              })}
            </p>
            <StackedBar parts={buckets.map((bucket) => bucket.balance_minor)} />
            <table className="w-full">
              <caption className="sr-only">{t('analytics.aging.title')}</caption>
              <thead>
                <tr className="border-b border-default text-body-sm text-secondary">
                  <th scope="col" className="py-2 text-start font-medium">
                    {t('billing.age')}
                  </th>
                  <th scope="col" className="py-2 text-end font-medium">
                    {t('billing.invoices')}
                  </th>
                  <th scope="col" className="py-2 text-end font-medium">
                    {t('billing.balance')}
                  </th>
                </tr>
              </thead>
              <tbody>
                {buckets.map(({ bucket, invoices, balance_minor: amount_minor }, index) => (
                  <tr key={bucket} className="border-b border-default last:border-b-0">
                    <th scope="row" className="text-start font-regular">
                      <span className="flex min-h-touch items-center gap-2">
                        <span aria-hidden className={cn('size-3 shrink-0', AGE_LOOKS[index])} />
                        {invoices > 0 ? (
                          <TextLink
                            href={`/console/invoices?${new URLSearchParams({
                              bucket,
                              ...(branch ? { branch } : {}),
                            })}`}
                          >
                            {t(`billing.buckets.${bucket}`)}
                          </TextLink>
                        ) : (
                          t(`billing.buckets.${bucket}`)
                        )}
                      </span>
                    </th>
                    <td className="tabular text-end">{formatNumber(invoices, locale)}</td>
                    <td className="text-end">
                      <Money value={{ amount_minor, currency }} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
      </Loaded>
    </section>
  );
}

/** Which days are full and which are not. */
export function AttendanceFigure({ scope, ...panel }: PanelProps & { scope: Scope }) {
  const t = useTranslations('analytics');
  const locale = useLocale();
  const percent = usePercent();
  const query = useAttendanceTrends(scope);
  const days = query.data?.days ?? [];
  const number = (value: number) => formatNumber(value, locale);
  const last = lastKnown(days, ({ rate_bp }) => rate_bp);
  const detail = ({ rate_bp, present, expected }: (typeof days)[number]) =>
    rate_bp === null
      ? t('attendance.closed')
      : t('attendance.detail', {
          share: percent(rate_bp),
          present: number(present),
          expected: number(expected),
        });
  return (
    <Figure
      id="attendance"
      title={t('attendance.title')}
      note={t('attendance.note')}
      table={
        <DataTable
          caption={t('attendance.title')}
          rows={[...days].reverse()}
          rowKey={({ date }) => date}
          columns={[
            { id: 'day', label: t('day'), cell: ({ date }) => formatDay(date, locale) },
            {
              id: 'present',
              label: t('attendance.present'),
              numeric: true,
              cell: ({ present }) => number(present),
            },
            {
              id: 'expected',
              label: t('attendance.expected'),
              numeric: true,
              cell: ({ expected }) => number(expected),
            },
            {
              id: 'share',
              label: t('kpis.attendance'),
              numeric: true,
              cell: ({ rate_bp }) => (rate_bp === null ? t('attendance.closed') : percent(rate_bp)),
            },
          ]}
        />
      }
      {...panel}
    >
      <Loaded query={query}>
        {() =>
          last ? (
            <Heatmap
              days={days.map((day) => ({
                date: day.date,
                value: day.rate_bp,
                detail: detail(day),
              }))}
              summary={t('attendance.summary', {
                day: formatDay(last.date, locale),
                detail: detail(last),
              })}
            />
          ) : (
            <Nothing />
          )
        }
      </Loaded>
    </Figure>
  );
}

/** Daily reports that a family opened on the same day. */
export function EngagementFigure({
  scope,
  target,
  ...panel
}: PanelProps & { scope: Scope; target: number | null }) {
  const t = useTranslations('analytics');
  const locale = useLocale();
  const percent = usePercent();
  const query = useEngagement(scope);
  const days = query.data?.days ?? [];
  const number = (value: number) => formatNumber(value, locale);
  const last = lastKnown(days, ({ rate_bp }) => rate_bp);
  const shares = days.map(({ rate_bp }) => rate_bp);
  return (
    <Figure
      id="engagement"
      title={t('engagement.title')}
      note={t('engagement.note')}
      table={
        <DataTable
          caption={t('engagement.title')}
          rows={[...days].reverse()}
          rowKey={({ date }) => date}
          columns={[
            { id: 'day', label: t('day'), cell: ({ date }) => formatDay(date, locale) },
            {
              id: 'published',
              label: t('engagement.published'),
              numeric: true,
              cell: ({ published }) => number(published),
            },
            {
              id: 'opened',
              label: t('engagement.opened'),
              numeric: true,
              cell: ({ opened_same_day }) => number(opened_same_day),
            },
            {
              id: 'share',
              label: t('kpis.engagement'),
              numeric: true,
              cell: ({ rate_bp }) => (rate_bp === null ? '–' : percent(rate_bp)),
            },
          ]}
        />
      }
      {...panel}
    >
      <Loaded query={query}>
        {() =>
          last ? (
            <LineChart
              summary={t('engagement.summary', {
                day: formatDay(last.date, locale),
                share: percent(last.rate_bp ?? 0),
              })}
              entries={days.map(({ date }) => ({
                label: formatDay(date, locale),
                short: formatDayShort(date, locale),
              }))}
              series={[{ name: t('kpis.engagement'), values: shares }]}
              scale={shareScale(shares)}
              format={percent}
              target={
                target === null
                  ? null
                  : { label: t('target', { share: percent(target) }), value: target }
              }
              none={t('engagement.none')}
            />
          ) : (
            <Nothing />
          )
        }
      </Loaded>
    </Figure>
  );
}

type SortKey = Exclude<keyof BranchFigures, 'branch_id' | 'children' | 'capacity'>;

/** Branches side by side. The columns that this person may not see are not there. */
export function BranchComparison({
  overview: { branches, currency },
  hrefOf,
}: {
  overview: Overview;
  hrefOf: (branch: string) => string;
}) {
  const t = useTranslations('analytics');
  const locale = useLocale();
  const percent = usePercent();
  const [{ key, up }, setSort] = useState<{ key: SortKey; up: boolean }>({ key: 'name', up: true });
  // One branch has nothing to be compared with.
  if (branches.length < 2) return null;

  const share = (value: number | null) => (value === null ? '–' : percent(value));
  const number = (value: number | null) => (value === null ? '–' : formatNumber(value, locale));
  const money = (value: number | null) =>
    value === null ? '–' : <Money value={{ amount_minor: value, currency }} />;
  const figures: readonly {
    key: Exclude<SortKey, 'name'>;
    show: (value: number | null) => ReactNode;
  }[] = [
    { key: 'occupancy_bp', show: share },
    { key: 'attendance_bp', show: share },
    { key: 'engagement_bp', show: share },
    { key: 'incidents', show: number },
    { key: 'revenue_minor', show: money },
    { key: 'collection_bp', show: share },
    { key: 'overdue_minor', show: money },
  ];
  const seen = figures.filter((figure) => branches.some((branch) => branch[figure.key] !== null));

  const rows = [...branches].sort((a, b) => {
    const turn = up ? 1 : -1;
    if (key === 'name') return turn * a.name[locale].localeCompare(b.name[locale], locale);
    const [one, other] = [a[key], b[key]];
    // A branch without a figure is last, whichever way the others go.
    if (one === null || other === null) return Number(one === null) - Number(other === null);
    return turn * (one - other);
  });
  const sortOf = (column: SortKey): NonNullable<Column<BranchFigures>['sort']> => ({
    now: column !== key ? 'none' : up ? 'ascending' : 'descending',
    // The highest first, and names from the first letter.
    onClick: () => setSort({ key: column, up: column === key ? !up : column === 'name' }),
  });
  return (
    <section aria-labelledby="branches" className="min-w-0">
      <h2 id="branches" className="mb-3 text-h2 font-semibold">
        {t('comparison.title')}
      </h2>
      <div className="mb-3 md:hidden">
        <Select
          label={t('comparison.order')}
          value={key}
          onChange={({ target }) => {
            const next = target.value as SortKey;
            setSort({ key: next, up: next === 'name' });
          }}
        >
          {(['name', ...seen.map((figure) => figure.key)] as const).map((column) => (
            <option key={column} value={column}>
              {t(`comparison.columns.${column}`)}
            </option>
          ))}
        </Select>
      </div>
      <DataTable
        caption={t('comparison.title')}
        rows={rows}
        rowKey={({ branch_id }) => branch_id}
        columns={[
          {
            id: 'name',
            label: t('comparison.columns.name'),
            sort: sortOf('name'),
            cell: ({ branch_id, name }) => (
              <Link
                href={hrefOf(branch_id)}
                className="focus-ring inline-flex min-h-touch items-center rounded-sm text-primary-600 underline-offset-4 hover:underline"
              >
                <bdi>{name[locale]}</bdi>
              </Link>
            ),
          },
          ...seen.map(({ key: column, show }) => ({
            id: column,
            label: t(`comparison.columns.${column}`),
            numeric: true,
            sort: sortOf(column),
            cell: (branch: BranchFigures) => show(branch[column]),
          })),
        ]}
      />
    </section>
  );
}
