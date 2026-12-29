'use client';

import type { InfiniteData, UseInfiniteQueryResult } from '@tanstack/react-query';
import { useAnnouncements } from '@/components/announcements/data';
import { useAmendmentRequests, useReviews } from '@/components/attendance/manager/data';
import { usePickupRequests } from '@/components/children/approvals';
import { useMedicationRequests } from '@/components/children/medications';
import { useIncidents } from '@/components/incidents/data';

/** In the order of the page: where a child is comes first, and what can wait comes last. */
export const APPROVAL_KINDS = [
  'attendance',
  'incidents',
  'medicines',
  'pickups',
  'amendments',
  'announcements',
] as const;
export type ApprovalKind = (typeof APPROVAL_KINDS)[number];

/** Every list that waits for a branch manager (Design §06). A list has one cache entry, wherever it shows. */
export function useApprovals() {
  return {
    attendance: useReviews(),
    incidents: useIncidents({ 'filter[waiting]': true }),
    medicines: useMedicationRequests(),
    pickups: usePickupRequests(),
    amendments: useAmendmentRequests(),
    announcements: useAnnouncements('DRAFT'),
  };
}
type Approvals = ReturnType<typeof useApprovals>;
type Row<K extends ApprovalKind> = NonNullable<
  Approvals[K]['data']
>['pages'][number]['data'][number];

const SINCE: { readonly [K in ApprovalKind]: (row: Row<K>) => string } = {
  attendance: ({ event }) => event.created_at,
  incidents: ({ review, occurred_at }) => review?.filed_at ?? occurred_at,
  medicines: ({ created_at }) => created_at,
  pickups: ({ pickup }) => pickup.updated_at,
  amendments: ({ amendment }) => amendment.created_at,
  announcements: ({ created_at }) => created_at,
};

export interface Waiting {
  readonly kind: ApprovalKind;
  /** Null while it is not known. */
  readonly count: number | null;
  /** There are more than were read. */
  readonly more: boolean;
  /** Of those that were read. */
  readonly oldest: string | null;
  readonly failed: boolean;
}

export function waitingIn(approvals: Approvals): Waiting[] {
  const one = <K extends ApprovalKind>(kind: K): Waiting => {
    const query = approvals[kind] as UseInfiniteQueryResult<InfiniteData<{ data: Row<K>[] }>>;
    const rows = query.data?.pages.flatMap((page) => page.data);
    return {
      kind,
      count: rows?.length ?? null,
      more: query.hasNextPage,
      oldest: rows?.map(SINCE[kind]).sort((a, b) => Date.parse(a) - Date.parse(b))[0] ?? null,
      failed: query.isError,
    };
  };
  return APPROVAL_KINDS.map((kind) => one(kind));
}
