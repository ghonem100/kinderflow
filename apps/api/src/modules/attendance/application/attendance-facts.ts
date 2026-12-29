/** Who came, for the daily figures (KF-S7-ANLY-002). */
import { Injectable } from '@nestjs/common';

import { rawSql } from '../../../shared-kernel/database/raw.ts';

@Injectable()
export class AttendanceFacts {
  /** Children who came on each day, by what counts after every correction. In a unit of work. */
  async present(branchId: string, days: readonly string[]): Promise<ReadonlyMap<string, number>> {
    const rows = await rawSql().$queryRaw<{ date: string; children: number }[]>`
      SELECT a.date::text AS date, count(*)::int AS children
        FROM attendance_days a
       WHERE a.branch_id = ${branchId}::uuid AND a.date = ANY (${days}::date[])
         AND EXISTS (SELECT 1 FROM attendance_entries e
                      WHERE e.tenant_id = a.tenant_id AND e.attendance_day_id = a.id
                        AND e.direction = 'CHECK_IN')
       GROUP BY a.date`;
    return new Map(rows.map(({ date, children }) => [date, children]));
  }
}
