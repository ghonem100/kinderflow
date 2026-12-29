'use client';

import { formatNumber } from '@kf/i18n';
import { cn } from '@kf/ui';
import { useLocale, useTranslations } from 'next-intl';

/** The API counts a GB as 1024³ bytes, and refuses uploads by the same number. */
const GIGA = 1024 ** 3;
const MEGA = 1024 ** 2;

/** `1.2 GB`, `340 MB`, and `18 KB` for the export of a small nursery. */
export function useBytes() {
  const t = useTranslations('subscription');
  const locale = useLocale();
  // The unit comes from the messages: `formatNumber` keeps what it returns left to right,
  // which would put an Arabic unit before its number.
  return (bytes: number) => {
    const [unit, size] =
      bytes >= GIGA
        ? (['gigabytes', GIGA] as const)
        : bytes >= MEGA || bytes === 0
          ? (['megabytes', MEGA] as const)
          : (['kilobytes', 1024] as const);
    return t(unit, { n: formatNumber(bytes / size, locale, { maximumFractionDigits: 1 }) });
  };
}

interface PlanUsageProps {
  readonly limits: {
    readonly max_children: number | null;
    readonly storage_gb: number | null;
    readonly ai_tokens_daily: number | null;
  } | null;
  /** Null when nothing has counted it. */
  readonly childCount: number | null;
  readonly storageBytes: number | null;
  readonly aiTokens: number | null;
}

const NEAR = 0.9;

/** How much of a plan is used (BR-21, BR-22), for the owner and for the platform's staff alike. */
export function PlanUsage({ limits, childCount, storageBytes, aiTokens }: PlanUsageProps) {
  const t = useTranslations('subscription');
  const locale = useLocale();
  const bytes = useBytes();
  const number = (value: number) => formatNumber(value, locale);
  const storage = limits?.storage_gb ?? null;
  const rows = [
    { id: 'children', used: childCount, limit: limits?.max_children ?? null, show: number },
    {
      id: 'storage',
      used: storageBytes,
      limit: storage === null ? null : storage * GIGA,
      show: bytes,
    },
    { id: 'ai', used: aiTokens, limit: limits?.ai_tokens_daily ?? null, show: number },
  ] as const;
  return (
    <ul className="flex flex-col gap-4">
      {rows.map(({ id, used, limit, show }) => {
        const full = used !== null && limit !== null && used >= limit;
        const near = used !== null && limit !== null && used >= limit * NEAR;
        return (
          <li key={id}>
            <p id={`usage-${id}`} className="flex justify-between gap-4">
              <span>{t(`limits.${id}`)}</span>
              <span className="tabular font-medium">
                {used === null
                  ? t('notCounted')
                  : limit === null
                    ? t('noLimit', { used: show(used) })
                    : t('ofLimit', { used: show(used), limit: show(limit) })}
              </span>
            </p>
            {used === null || limit === null ? null : (
              <div
                role="meter"
                aria-labelledby={`usage-${id}`}
                aria-valuemin={0}
                aria-valuemax={limit}
                aria-valuenow={Math.min(used, limit)}
                className="mt-1 h-2 overflow-hidden rounded-full bg-sunken"
              >
                <div
                  className={cn('h-full', near ? 'bg-warning-600' : 'bg-primary-600')}
                  style={{
                    inlineSize: `${limit === 0 ? 100 : Math.min(100, (used / limit) * 100)}%`,
                  }}
                />
              </div>
            )}
            {near ? (
              <p className="text-body-sm text-warning-600">{t(full ? 'atLimit' : 'nearLimit')}</p>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
