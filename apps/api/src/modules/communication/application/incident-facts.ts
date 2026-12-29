/** How many incidents happened, for the daily figures (KF-S7-ANLY-002). */
import { Injectable } from '@nestjs/common';

import { rawSql } from '../../../shared-kernel/database/raw.ts';
import type { DaySpan } from '../../../shared-kernel/time/calendar.ts';

@Injectable()
export class IncidentFacts {
  /** By when they happened, and not by when they were filed. In a unit of work. */
  async happened(branchId: string, days: readonly DaySpan[]): Promise<ReadonlyMap<string, number>> {
    const rows = await rawSql().$queryRaw<{ date: string; incidents: number }[]>`
      SELECT d.date::text AS date, count(*)::int AS incidents
        FROM unnest(${days.map(({ date }) => date)}::date[],
                    ${days.map(({ start }) => start.toISOString())}::timestamptz[],
                    ${days.map(({ end }) => end.toISOString())}::timestamptz[])
             AS d(date, starts, ends)
        JOIN incidents i ON i.occurred_at >= d.starts AND i.occurred_at < d.ends
       WHERE i.branch_id = ${branchId}::uuid
       GROUP BY d.date`;
    return new Map(rows.map(({ date, incidents }) => [date, incidents]));
  }
}
