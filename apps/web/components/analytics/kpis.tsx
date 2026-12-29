'use client';

import { formatDay, formatNumber } from '@kf/i18n';
import { Skeleton, cn } from '@kf/ui';
import { Minus, TrendingDown, TrendingUp } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import Link from 'next/link';
import { usePercent } from '@/components/billing/data';
import { Sparkline } from '@/components/charts/line-chart';
import { Money } from '@/components/money';
import type { Kpi, KpiCode, Overview } from './data';

/** Less of these is better. */
const LESS_IS_BETTER: readonly KpiCode[] = ['outstanding'];

interface KpiRowProps {
  readonly overview: Overview | undefined;
  readonly hrefOf: (code: KpiCode, overview: Overview) => string;
  /** How many cards to keep room for while they load. */
  readonly expected: number;
}

/** The figures of Design §10. A role that may not see one gets no card for it. */
export function KpiRow({ overview, hrefOf, expected }: KpiRowProps) {
  const t = useTranslations('analytics');
  const locale = useLocale();
  return (
    <section aria-label={t('figures')}>
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {overview
          ? overview.kpis.map((kpi) => (
              <KpiCard
                key={kpi.code}
                kpi={kpi}
                currency={overview.currency}
                href={hrefOf(kpi.code, overview)}
              />
            ))
          : Array.from({ length: expected }, (_, index) => (
              <li key={index}>
                <Skeleton className="h-kiosk-photo w-full" />
              </li>
            ))}
      </ul>
      {overview ? (
        <p className="mt-2 text-body-sm text-secondary">
          {t('comparedWith', {
            from: formatDay(overview.previous_from, locale),
            to: formatDay(overview.previous_to, locale),
          })}
        </p>
      ) : null}
    </section>
  );
}

function KpiCard({ kpi, currency, href }: { kpi: Kpi; currency: string; href: string }) {
  const t = useTranslations('analytics');
  const percent = usePercent();
  const { code, unit, value, previous, target, series } = kpi;
  return (
    <li className="relative flex flex-col gap-2 rounded-lg border border-default bg-surface p-4 shadow-1 hover:border-strong">
      <h3 className="text-body-sm font-medium text-secondary">
        {/* The whole card is the link, and its name is the figure's. */}
        <Link
          href={href}
          className="focus-ring rounded-sm after:absolute after:inset-0 after:rounded-lg"
        >
          {t(`kpis.${code}`)}
        </Link>
      </h3>
      <p className="tabular text-display font-bold">
        {value === null ? (
          <span className="text-body font-regular text-secondary">{t('noFigure')}</span>
        ) : unit === 'minor' ? (
          <Money value={{ amount_minor: value, currency }} className="font-bold" />
        ) : (
          percent(value)
        )}
      </p>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-body-sm">
        <Change code={code} unit={unit} value={value} previous={previous} />
        {target === null ? null : (
          <span className="text-secondary">{t('target', { share: percent(target) })}</span>
        )}
      </div>
      <div className="mt-auto pt-2">
        <Sparkline values={series.map((day) => day.value)} />
      </div>
    </li>
  );
}

/** Points for a share, and a share for an amount. The words say it, not the color alone. */
function Change({
  code,
  unit,
  value,
  previous,
}: Pick<Kpi, 'code' | 'unit' | 'value' | 'previous'>) {
  const t = useTranslations('analytics');
  const locale = useLocale();
  if (value === null || previous === null) {
    return <span className="text-secondary">{t('noComparison')}</span>;
  }
  const difference = value - previous;
  if (difference === 0) {
    return (
      <span className="inline-flex items-center gap-1 text-secondary">
        <Minus aria-hidden className="size-4" />
        {t('same')}
      </span>
    );
  }
  // Nothing to compare an amount with: it is not "infinitely" more.
  if (unit === 'minor' && previous <= 0) {
    return <span className="text-secondary">{t('noComparison')}</span>;
  }
  const up = difference > 0;
  const good = up !== LESS_IS_BETTER.includes(code);
  const size = Math.abs(difference);
  const text =
    unit === 'minor'
      ? formatNumber(size / previous, locale, { style: 'percent', maximumFractionDigits: 1 })
      : t('points', { count: formatNumber(size / 100, locale, { maximumFractionDigits: 1 }) });
  const Icon = up ? TrendingUp : TrendingDown;
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 font-medium',
        good ? 'text-success-600' : 'text-danger-600',
      )}
    >
      <Icon aria-hidden className="size-4" />
      {t(up ? 'more' : 'less', { size: text })}
    </span>
  );
}
