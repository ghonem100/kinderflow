'use client';

import type { components } from '@kf/contracts';
import { formatDateTime, formatTime } from '@kf/i18n';
import { useQueryClient } from '@tanstack/react-query';
import { useLocale } from 'next-intl';
import { usePlaces } from '@/components/children/data';
import { queryKey, resourceKey } from '@/lib/api/query';
import { dayIn } from '@/lib/attendance/view';

type Schemas = components['schemas'];
export type ReviewItem = Schemas['AttendanceReviewItem'];
export type Day = Schemas['AttendanceDay'];
export type Entry = Schemas['AttendanceEntry'];
export type AmendmentItem = Schemas['AttendanceAmendmentItem'];
export type Direction = Schemas['AttendanceDirection'];
export type Person = Schemas['AttendancePerson'];

const RESOURCE = 'attendance';
export const attendanceKey = (list: string, params: Readonly<Record<string, unknown>> = {}) =>
  queryKey('console', RESOURCE, { list, ...params });

/** One decision can move an entry between all three lists. */
export function useRefreshAttendance() {
  const queries = useQueryClient();
  return () => queries.invalidateQueries({ queryKey: resourceKey('console', RESOURCE) });
}

const FALLBACK_ZONE = 'Africa/Cairo';

export function useBranchZone(): (branchId: string | undefined) => string {
  const { branches } = usePlaces();
  return (id) => branches?.find((branch) => branch.id === id)?.timezone ?? FALLBACK_ZONE;
}

/** Moments of one attendance day: the time alone, and the date too when it is another day. */
export function useMoments({ branch_id, date }: Day): (moment: string) => string {
  const locale = useLocale();
  const timeZone = useBranchZone()(branch_id);
  return (moment) =>
    (dayIn(timeZone, moment) === date ? formatTime : formatDateTime)(moment, locale, { timeZone });
}
