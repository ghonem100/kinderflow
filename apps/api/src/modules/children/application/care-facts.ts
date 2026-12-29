/** How many children a branch had, for the daily figures (KF-S7-ANLY-002). */
import { Injectable } from '@nestjs/common';

import { rawSql } from '../../../shared-kernel/database/raw.ts';
import type { DaySpan } from '../../../shared-kernel/time/calendar.ts';

@Injectable()
export class CareFacts {
  /**
   * Children in care on each day, as billing counts them: from the first day to the last,
   * a paused child included. They count for the branch where they were as the day ended. In a
   * unit of work.
   */
  async enrolled(branchId: string, days: readonly DaySpan[]): Promise<ReadonlyMap<string, number>> {
    const rows = await rawSql().$queryRaw<{ date: string; children: number }[]>`
      SELECT d.date::text AS date, count(*)::int AS children
        FROM unnest(${days.map(({ date }) => date)}::date[],
                    ${days.map(({ end }) => end.toISOString())}::timestamptz[]) AS d(date, ends)
        JOIN children c ON c.deleted_at IS NULL AND c.enrolled_on <= d.date
                       AND (c.withdrawn_on IS NULL OR c.withdrawn_on >= d.date)
       WHERE ${branchId}::uuid = COALESCE(
         (SELECT p.branch_id FROM child_placements p
           WHERE p.tenant_id = c.tenant_id AND p.child_id = c.id AND p.since < d.ends
           ORDER BY p.since DESC LIMIT 1),
         -- The first day may be before the one on which the child was entered.
         (SELECT p.branch_id FROM child_placements p
           WHERE p.tenant_id = c.tenant_id AND p.child_id = c.id
           ORDER BY p.since LIMIT 1),
         c.branch_id)
       GROUP BY d.date`;
    return new Map(rows.map(({ date, children }) => [date, children]));
  }
}
