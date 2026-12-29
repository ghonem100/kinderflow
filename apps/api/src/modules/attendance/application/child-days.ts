/** The days a child was here, for the family feed (KF-S4-RPT-004). */
import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { getTenantStore } from '../../../shared-kernel/tenancy/tenant-context.ts';
import { AttendanceEntries, type EntryRow } from './entries.ts';

export interface ChildDay {
  readonly date: Date;
  readonly entries: readonly Pick<EntryRow, 'direction' | 'occurredAt'>[];
}

@Injectable()
export class ChildDays {
  constructor(private readonly entries: AttendanceEntries) {}

  /**
   * Inside a unit of work, for a child that the caller was shown to reach. Newest first,
   * only days with an entry that counts: an absence is no news.
   */
  async of(
    childId: string,
    { before, take }: { readonly before: Date | null; readonly take: number },
  ): Promise<ChildDay[]> {
    const tx = getTenantStore()!.tx as unknown as Pick<PrismaService['base'], '$queryRaw'>;
    // Not EXISTS, for the reason given in AttendanceFacts.
    const days = await tx.$queryRaw<{ id: string; date: Date }[]>`
      SELECT d.id, d.date
        FROM attendance_days d
       WHERE d.child_id = ${childId}::uuid
         AND (${before}::date IS NULL OR d.date < ${before}::date)
         AND (SELECT true FROM attendance_entries e
               WHERE e.tenant_id = d.tenant_id AND e.attendance_day_id = d.id
               LIMIT 1)
       ORDER BY d.date DESC
       LIMIT ${take}`;
    const entriesOf = await this.entries.of(days.map(({ id }) => id));
    return days.map(({ id, date }) => ({ date, entries: entriesOf(id) }));
  }
}
