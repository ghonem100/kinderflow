'use client';

import { Badge, Skeleton } from '@kf/ui';
import { useQuery } from '@tanstack/react-query';
import { CircleCheck, CircleX } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { ApiErrorCard } from '@/components/api-error-card';
import { useApi } from '@/lib/api/provider';
import { queryKey } from '@/lib/api/query';

export function Readiness() {
  const t = useTranslations('health');
  const api = useApi();
  const { data, error, refetch } = useQuery({
    queryKey: queryKey('platform', 'readiness'),
    queryFn: ({ signal }) => api.request('get', '/health/ready', { signal }),
  });

  if (error) {
    return (
      <div className="mt-6">
        <ApiErrorCard error={error} onRetry={() => void refetch()} />
      </div>
    );
  }
  if (!data) return <Skeleton className="mt-6 h-touch max-w-form" />;

  return (
    <ul aria-label={t('checks')} className="mt-6 max-w-form rounded-md bg-surface shadow-1">
      {Object.entries(data.data.checks).map(([name, healthy]) => (
        <li
          key={name}
          className="flex min-h-touch items-center justify-between gap-3 border-b border-default px-4 last:border-b-0"
        >
          <bdi>{name}</bdi>
          <Badge tone={healthy ? 'success' : 'danger'} icon={healthy ? CircleCheck : CircleX}>
            {t(healthy ? 'up' : 'down')}
          </Badge>
        </li>
      ))}
    </ul>
  );
}
