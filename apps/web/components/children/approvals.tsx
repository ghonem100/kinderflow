'use client';

import { formatDate } from '@kf/i18n';
import { Button, Skeleton } from '@kf/ui';
import { useInfiniteQuery } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import type { components } from '@kf/contracts';
import { AnnouncementRequests } from '@/components/announcements/list';
import { ApiErrorCard } from '@/components/api-error-card';
import { Failure } from '@/components/forms/parts';
import { useViewer } from '@/components/roles';
import { useApi } from '@/lib/api/provider';
import { queryKey } from '@/lib/api/query';
import { recordHref } from '@/lib/surfaces';
import { usePlaces } from './data';
import { MedicationRequests } from './medications';
import { PickupCard, RemovePickup, useApprove } from './pickups';

type Item = components['schemas']['PickupListItem'];

/** Medicines and people that parents ask for, oldest first (Design §07). */
export function Approvals() {
  const t = useTranslations();
  const api = useApi();
  const { surface } = useViewer();
  const title = useRef<HTMLHeadingElement>(null);
  const { data, error, refetch, hasNextPage, fetchNextPage, isFetchingNextPage } = useInfiniteQuery(
    {
      queryKey: queryKey(surface, 'approvals', { status: 'pending_approval' }),
      queryFn: ({ signal, pageParam }) =>
        api.request('get', '/authorized-pickups', {
          signal,
          query: { 'filter[status]': 'pending_approval', cursor: pageParam },
        }),
      initialPageParam: null as string | null,
      getNextPageParam: ({ meta }) => meta.next_cursor,
    },
  );
  const items = data?.pages.flatMap((page) => page.data);

  // A decided entry leaves the list, and takes the focused button with it.
  const count = items?.length ?? 0;
  const before = useRef(count);
  useEffect(() => {
    if (count < before.current && document.activeElement === document.body) title.current?.focus();
    before.current = count;
  }, [count]);

  return (
    <>
      <h1 ref={title} tabIndex={-1} className="text-h1 font-semibold outline-none">
        {t('sections.approvals')}
      </h1>
      <div className="mt-6">
        <MedicationRequests />
      </div>
      <AnnouncementRequests />
      <h2 className="text-h2 font-semibold">{t('approvals.pickups')}</h2>
      <p className="mt-1 mb-4 text-secondary">{t('approvals.intro')}</p>
      {error ? (
        <div className="mb-4">
          <ApiErrorCard error={error} onRetry={() => void refetch()} />
        </div>
      ) : null}
      {items ? (
        items.length === 0 ? (
          <p className="text-secondary">{t('approvals.empty')}</p>
        ) : (
          <ul className="grid gap-4 lg:grid-cols-2">
            {items.map((item) => (
              <Request key={item.pickup.id} item={item} />
            ))}
          </ul>
        )
      ) : error ? null : (
        <Skeleton className="h-kiosk-action w-full" />
      )}
      {hasNextPage ? (
        <Button
          variant="secondary"
          className="mt-4"
          loading={isFetchingNextPage}
          onClick={() => void fetchNextPage()}
        >
          {t('common.more')}
        </Button>
      ) : null}
    </>
  );
}

function Request({ item: { pickup, child, branch_id } }: { item: Item }) {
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
        <div>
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
