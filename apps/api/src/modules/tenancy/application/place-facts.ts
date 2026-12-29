/** How many places a branch had, for the daily figures (KF-S7-ANLY-002). */
import { Injectable } from '@nestjs/common';

import { rawSql } from '../../../shared-kernel/database/raw.ts';
import type { DaySpan } from '../../../shared-kernel/time/calendar.ts';

@Injectable()
export class PlaceFacts {
  /** The places of the active classrooms as each day ended. In a unit of work. */
  async capacity(branchId: string, days: readonly DaySpan[]): Promise<ReadonlyMap<string, number>> {
    const rows = await rawSql().$queryRaw<{ date: string; capacity: number }[]>`
      SELECT d.date::text AS date, sum(at.places)::int AS capacity
        FROM unnest(${days.map(({ date }) => date)}::date[],
                    ${days.map(({ end }) => end.toISOString())}::timestamptz[]) AS d(date, ends)
        JOIN classrooms c ON c.created_at < d.ends
       CROSS JOIN LATERAL (
         (SELECT p.branch_id, p.places FROM classroom_places p
           WHERE p.tenant_id = c.tenant_id AND p.classroom_id = c.id AND p.since < d.ends
           ORDER BY p.since DESC LIMIT 1)
         UNION ALL
         -- Unchanged since before there was a history.
         SELECT c.branch_id,
                CASE WHEN c.status = 'ACTIVE' AND c.deleted_at IS NULL THEN c.capacity ELSE 0 END
          WHERE NOT EXISTS (SELECT 1 FROM classroom_places p
                             WHERE p.tenant_id = c.tenant_id AND p.classroom_id = c.id)
       ) at
       WHERE at.branch_id = ${branchId}::uuid
       GROUP BY d.date`;
    return new Map(rows.map(({ date, capacity }) => [date, capacity]));
  }
}
