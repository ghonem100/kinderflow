'use client';

import { formatNumber } from '@kf/i18n';
import { useLocale, useTranslations } from 'next-intl';
import Link from 'next/link';
import { useWaited } from '@/components/waited';
import type { Waiting } from './data';

/** How many of each kind wait, and since when. Each leads to its part of the inbox. */
export function ApprovalSummary({ waiting }: { waiting: readonly Waiting[] }) {
  const t = useTranslations('approvals');
  const locale = useLocale();
  const waited = useWaited();
  const rows = waiting.filter(({ count }) => count);
  if (rows.length === 0) return null;
  return (
    <nav aria-label={t('waiting')} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {rows.map(({ kind, count, more, oldest }) => (
        <Link
          key={kind}
          href={`/console/approvals#${kind}`}
          className="focus-ring flex min-h-touch items-center justify-between gap-3 rounded-md border border-default bg-surface p-4 shadow-1 hover:border-strong"
        >
          <span>
            <span className="block font-medium">{t(`kinds.${kind}`)}</span>
            {oldest ? (
              <span className="text-body-sm text-secondary">
                {t('oldest', { age: waited(oldest).text })}
              </span>
            ) : null}
          </span>
          <span className="tabular text-h2 font-semibold">
            {t(more ? 'atLeast' : 'exactly', { count: formatNumber(count ?? 0, locale) })}
          </span>
        </Link>
      ))}
    </nav>
  );
}
