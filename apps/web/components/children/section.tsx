'use client';

import { Skeleton } from '@kf/ui';
import type { UseQueryResult } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { ApiErrorCard } from '@/components/api-error-card';

interface LoadedProps<T> {
  readonly query: UseQueryResult<T, Error>;
  readonly children: (data: T) => ReactNode;
}

/** The answer of one request, or what stands in for it while loading and after a failure. */
export function Loaded<T>({ query, children }: LoadedProps<T>) {
  if (query.data !== undefined) return children(query.data);
  if (query.error) {
    return <ApiErrorCard error={query.error} onRetry={() => void query.refetch()} />;
  }
  return <Skeleton className="h-kiosk-action w-full" />;
}

/** One record in a list of cards (Design §01: one card, one object). */
export const Card = ({ children }: { children: ReactNode }) => (
  <li className="flex flex-col gap-3 rounded-md border border-default bg-surface p-4 shadow-1">
    {children}
  </li>
);

/** Label and value pairs. */
export function Facts({ rows }: { rows: readonly (readonly [ReactNode, ReactNode])[] }) {
  return (
    <dl className="grid gap-x-8 gap-y-4 sm:grid-cols-2">
      {rows.map(([label, value], index) => (
        <div key={index}>
          <dt className="text-body-sm text-secondary">{label}</dt>
          <dd className="mt-1 font-medium">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
