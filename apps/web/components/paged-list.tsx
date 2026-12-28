'use client';

import { Button, Skeleton } from '@kf/ui';
import type { InfiniteData, UseInfiniteQueryResult } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, type ReactNode } from 'react';
import { ApiErrorCard } from '@/components/api-error-card';

interface PagedListProps<T> {
  readonly query: UseInfiniteQueryResult<InfiniteData<{ data: T[] }>, Error>;
  readonly empty: ReactNode;
  /** One `<li>`, with its key. */
  readonly children: (item: T) => ReactNode;
}

/** Cards from a list with a cursor. When a decided card leaves, the focus goes to the list. */
export function PagedList<T>({ query, empty, children }: PagedListProps<T>) {
  const t = useTranslations('common');
  const { data, error, refetch, hasNextPage, isFetchingNextPage, fetchNextPage } = query;
  const items = data?.pages.flatMap((page) => page.data);
  const list = useRef<HTMLDivElement>(null);

  // A decided entry leaves the list, and takes the focused button with it.
  const count = items?.length ?? 0;
  const before = useRef(count);
  useEffect(() => {
    if (count < before.current && document.activeElement === document.body) list.current?.focus();
    before.current = count;
  }, [count]);

  return (
    <div ref={list} tabIndex={-1} className="outline-none">
      {error ? (
        <div className="mb-4">
          <ApiErrorCard error={error} onRetry={() => void refetch()} />
        </div>
      ) : null}
      {items ? (
        items.length === 0 ? (
          <p className="text-secondary">{empty}</p>
        ) : (
          <ul className="grid gap-4 lg:grid-cols-2">{items.map(children)}</ul>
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
          {t('more')}
        </Button>
      ) : null}
    </div>
  );
}
