'use client';

import { formatDate } from '@kf/i18n';
import { Button } from '@kf/ui';
import { useInfiniteQuery } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import Link from 'next/link';
import { useState } from 'react';
import type { components } from '@kf/contracts';
import { Failure } from '@/components/forms/parts';
import { useViewer } from '@/components/roles';
import { Waited } from '@/components/waited';
import { useApi } from '@/lib/api/provider';
import { queryKey } from '@/lib/api/query';
import { recordHref } from '@/lib/surfaces';
import { usePlaces } from './data';
import { PickupCard, RemovePickup, useApprove } from './pickups';

/** People whom parents added to collect a child, oldest first (Design §07). */
export function usePickupRequests() {
  const api = useApi();
  const { surface } = useViewer();
  return useInfiniteQuery({
    queryKey: queryKey(surface, 'approvals', { status: 'pending_approval' }),
    queryFn: ({ signal, pageParam }) =>
      api.request('get', '/authorized-pickups', {
        signal,
        query: { 'filter[status]': 'pending_approval', cursor: pageParam },
      }),
    initialPageParam: null as string | null,
    getNextPageParam: ({ meta }) => meta.next_cursor,
  });
}

export function PickupRequest({
  item: { pickup, child, branch_id },
}: {
  item: components['schemas']['PickupListItem'];
}) {
  const t = useTranslations();
  const locale = useLocale();
  const { surface } = useViewer();
  const { branches, branchName } = usePlaces();
  const approve = useApprove(pickup);
  const [refusing, setRefusing] = useState(false);
  const name = child.name[locale];
  return (
    <PickupCard
      pickup={pickup}
      heading={
        <div className="flex flex-col items-start gap-1">
          <Waited since={pickup.updated_at} />
          <p>
            {t.rich('approvals.for', {
              name,
              link: (text) => (
                // The record has the full ID number, for checking who the person is.
                <Link
                  href={`${recordHref(surface, 'children', child.id)}?tab=pickups`}
                  className="focus-ring rounded-sm font-medium text-primary-600 underline underline-offset-4"
                >
                  {text}
                </Link>
              ),
            })}
          </p>
          <p className="text-body-sm text-secondary">
            {[
              ...(branches && branches.length > 1 ? [branchName(branch_id)] : []),
              t('approvals.sent', { date: formatDate(pickup.updated_at, locale) }),
            ].join(' · ')}
          </p>
        </div>
      }
    >
      <Failure error={approve.error} />
      <div className="flex flex-wrap gap-3 border-t border-default pt-4">
        <Button
          loading={approve.isPending}
          aria-label={t('approvals.approve', { name: pickup.full_name })}
          onClick={() => approve.mutate()}
        >
          {t('pickups.approve')}
        </Button>
        <Button
          variant="secondary"
          aria-label={t('approvals.refuse', { name: pickup.full_name })}
          onClick={() => setRefusing(true)}
        >
          {t('approvals.refuseShort')}
        </Button>
      </div>
      {refusing ? (
        <RemovePickup pickup={pickup} refusing onClose={() => setRefusing(false)} />
      ) : null}
    </PickupCard>
  );
}
