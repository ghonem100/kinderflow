'use client';

import { Skeleton } from '@kf/ui';
import { useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import { ApiErrorCard } from '@/components/api-error-card';
import { ChildChoice, useMyChildren } from '@/components/children/my-children';
import type { Child } from '@/components/children/data';
import { chooseChild, useChosenChild } from '@/lib/family/child';

/** A page about one child of the family, with the way to the others. */
export function FamilyChild({
  title,
  children,
}: {
  title: string;
  children: (child: Child) => ReactNode;
}) {
  const t = useTranslations('children');
  const { data, error, refetch } = useMyChildren();
  const child = useChosenChild<Child>(data ?? []);
  return (
    <div className="mx-auto w-full max-w-form">
      <h1 className="mb-4 text-h1 font-semibold">{title}</h1>
      {child ? (
        <>
          <ChildChoice current={child.id} onChoose={chooseChild} />
          {children(child)}
        </>
      ) : error ? (
        <ApiErrorCard error={error} onRetry={() => void refetch()} />
      ) : data ? (
        <p className="text-secondary">{t('emptyFamily')}</p>
      ) : (
        <DaySkeleton />
      )}
    </div>
  );
}

/** The outline of one day of the feed (Design §01: a skeleton mirrors the layout). */
export const DaySkeleton = () => (
  <div className="flex flex-col gap-4">
    <Skeleton className="h-6 w-1/3" />
    <Skeleton className="h-8 w-1/2 rounded-full" />
    <Skeleton className="h-kiosk-action w-full rounded-lg" />
    <Skeleton className="h-kiosk-action w-full rounded-lg" />
  </div>
);
