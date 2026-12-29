'use client';

import { Select } from '@kf/ui';
import { useTranslations } from 'next-intl';
import { BranchFilter } from '@/components/billing/parts';
import { useWaited } from '@/components/waited';
import { RANGES, type useScope } from './data';

export function ScopeFilters({ scope }: { scope: ReturnType<typeof useScope> }) {
  const t = useTranslations('analytics');
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      <Select
        label={t('period')}
        value={scope.range}
        onChange={({ target }) =>
          scope.change({ range: target.value === 'month' ? '' : target.value })
        }
      >
        {RANGES.map((range) => (
          <option key={range} value={range}>
            {t(`ranges.${range}`)}
          </option>
        ))}
      </Select>
      <BranchFilter value={scope.branch} onChange={(branch) => scope.change({ branch })} />
    </div>
  );
}

/** How old the figures are (Design §10): they are counted in the background, not on the page. */
export function Freshness({ projectedAt }: { projectedAt: string | null }) {
  const t = useTranslations('analytics');
  const waited = useWaited();
  return (
    <p className="text-body-sm text-secondary">
      {projectedAt === null ? t('neverCounted') : t('counted', { ago: waited(projectedAt).text })}
    </p>
  );
}
