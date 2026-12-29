'use client';

import { formatDate } from '@kf/i18n';
import { STATUS } from '@kf/ui';
import { useQuery } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { Panel } from '@/components/billing/parts';
import { Facts, Loaded } from '@/components/children/section';
import { useViewer } from '@/components/roles';
import { useAiUsage } from '@/components/settings/ai';
import { useApi } from '@/lib/api/provider';
import { queryKey } from '@/lib/api/query';
import { PlanUsage } from './usage';

/**
 * No prices and no way to pay: the founder has not set the plans' prices (F1), and
 * online payment comes after the MVP (F3).
 */
export function Plan() {
  const t = useTranslations('subscription');
  const locale = useLocale();
  const api = useApi();
  const { surface } = useViewer();
  const subscription = useQuery({
    queryKey: queryKey(surface, 'subscription'),
    queryFn: ({ signal }) => api.request('get', '/subscription', { signal }),
    select: ({ data }) => data,
  });
  // The subscription leaves the tokens of today null. The AI module counts them.
  const ai = useAiUsage();
  return (
    <Loaded query={subscription}>
      {({ plan, starts_at, ends_at, limits, usage }) => (
        <div className="grid items-start gap-6 lg:grid-cols-2">
          <Panel title={t('plan')}>
            <Facts
              rows={[
                [t('name'), STATUS.PlanCode[plan][locale]],
                [t('since'), formatDate(starts_at, locale)],
                [t('until'), ends_at ? formatDate(ends_at, locale) : t('noEnd')],
              ]}
            />
            <p className="text-secondary">{t('change')}</p>
          </Panel>
          <Panel title={t('usage')}>
            <PlanUsage
              limits={limits}
              childCount={usage.children}
              storageBytes={usage.storage_bytes}
              aiTokens={usage.ai_tokens_today ?? ai.data?.tokens_used_today ?? null}
            />
            {limits.max_children !== null || limits.storage_gb !== null ? (
              <p className="text-secondary">{t('usageHelp')}</p>
            ) : null}
          </Panel>
        </div>
      )}
    </Loaded>
  );
}
