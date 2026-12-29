/** A day in the shape of an id, for a cursor over days. A child has each day once. */
import { dayOf, isoDay } from '../../../shared-kernel/time/calendar.ts';

export const keyOfDay = (day: Date): string =>
  `${isoDay(day).replaceAll('-', '')}-0000-0000-0000-000000000000`;

export const dayOfKey = (key: string): Date =>
  dayOf(`${key.slice(0, 4)}-${key.slice(4, 6)}-${key.slice(6, 8)}`);
