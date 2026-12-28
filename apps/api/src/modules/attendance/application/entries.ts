/**
 * What counts: the applied events with the approved corrections in their place (BR-12).
 * Everything that asks who was here, and when, reads it here.
 */
import { Injectable } from '@nestjs/common';
import type { AttendanceDirection } from '@kf/contracts';

import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { getTenantStore } from '../../../shared-kernel/tenancy/tenant-context.ts';

export interface EntryRow {
  /** Of the event, or of the amendment in its place. */
  readonly id: string;
  readonly dayId: string;
  readonly eventId: string | null;
  readonly amendmentId: string | null;
  readonly direction: AttendanceDirection;
  readonly occurredAt: Date;
  readonly pickupPersonId: string | null;
  readonly personName: string | null;
  readonly lateByMinutes: number | null;
}

@Injectable()
export class AttendanceEntries {
  /** Inside a unit of work. In order of time; a day without entries is an empty list. */
  async of(dayIds: readonly string[]): Promise<(dayId: string) => readonly EntryRow[]> {
    const byDay = new Map<string, EntryRow[]>(dayIds.map((id) => [id, []]));
    if (dayIds.length > 0) {
      const tx = getTenantStore()!.tx as unknown as Pick<PrismaService['base'], '$queryRaw'>;
      const rows = await tx.$queryRaw<EntryRow[]>`
        SELECT e.id, e.attendance_day_id AS "dayId", e.event_id AS "eventId",
               e.amendment_id AS "amendmentId", e.direction::text AS direction,
               e.occurred_at AS "occurredAt", e.pickup_person_id AS "pickupPersonId",
               COALESCE(p.full_name, e.presented_person) AS "personName",
               e.late_by_minutes AS "lateByMinutes"
          FROM attendance_entries e
          LEFT JOIN authorized_pickups p
            ON p.tenant_id = e.tenant_id AND p.id = e.pickup_person_id
         WHERE e.attendance_day_id = ANY(${[...dayIds]}::uuid[])
         ORDER BY e.occurred_at, e.id`;
      for (const row of rows) byDay.get(row.dayId)!.push(row);
    }
    return (dayId) => byDay.get(dayId) ?? [];
  }
}

/** For `conflict` of a problem answer. */
export const inTheWay = (entry: EntryRow | null | undefined) =>
  entry
    ? {
        event_id: entry.id,
        direction: entry.direction,
        occurred_at: entry.occurredAt.toISOString(),
      }
    : undefined;
