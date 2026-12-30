/** Whether a child is in the nursery at this moment, for what must wait until they went home. */
import { rawSql } from '../../../shared-kernel/database/raw.ts';
import { DAY_MS, isoDay } from '../../../shared-kernel/time/calendar.ts';

/**
 * In a unit of work, with the child locked: the gate records an event under the same lock.
 * Attendance depends on Children and not the other way round, so this reads its view and
 * calls none of its code.
 *
 * The day before counts while it is open, for a child collected after midnight. An older day
 * does not: its check-out was forgotten, and that must not keep a child here for ever.
 */
export async function isInBuilding(childId: string, today: Date): Promise<boolean> {
  const eve = isoDay(new Date(today.getTime() - DAY_MS));
  const rows = await rawSql().$queryRaw<{ direction: string }[]>`
    SELECT e.direction::text AS direction
      FROM attendance_days d
      JOIN attendance_entries e ON e.tenant_id = d.tenant_id AND e.attendance_day_id = d.id
     WHERE d.child_id = ${childId}::uuid AND d.date >= ${eve}::date AND d.status = 'OPEN'
     ORDER BY d.date DESC, e.occurred_at DESC, e.id DESC
     LIMIT 1`;
  return rows[0]?.direction === 'CHECK_IN';
}
