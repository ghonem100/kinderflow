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

  /**
   * Serious incidents that a family was told of before this moment, and that no guardian
   * confirmed, by branch (KF-S7-ANLY-006). In a unit of work.
   */
  async unacknowledged(
    branchIds: readonly string[],
    toldBefore: Date,
  ): Promise<{ branchId: string; count: number; since: Date }[]> {
    const rows = await rawSql().$queryRaw<{ branch_id: string; count: number; since: Date }[]>`
      SELECT branch_id, count(*)::int AS count, min(notified_at) AS since
        FROM incidents
       WHERE branch_id = ANY (${branchIds}::uuid[]) AND severity = 'SERIOUS'
         AND status = 'NOTIFIED' AND notified_at < ${toldBefore}
       GROUP BY branch_id ORDER BY since`;
    return rows.map(({ branch_id: branchId, ...row }) => ({ branchId, ...row }));
  }
}
