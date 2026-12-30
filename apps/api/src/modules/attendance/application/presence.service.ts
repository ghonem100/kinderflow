/** Who is in a branch right now (KF-S3-ATT-007). Read fresh each time, never cached. */
import { Injectable } from '@nestjs/common';

import type { AttendanceDay, Classroom } from '../../../generated/prisma/client.ts';
import type { Access } from '../../../shared-kernel/auth/access.ts';
import { CrossTenantTripwire } from '../../../shared-kernel/auth/tripwire.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { DAY_MS, todayIn } from '../../../shared-kernel/time/calendar.ts';
import { ChildAccess, type ChildRow } from '../../children/index.ts';
import { ClassroomTeachers } from '../../iam/index.ts';
import { isSmallHours, stateOf, type DayState } from '../domain/day.ts';
import { AttendanceEntries, type EntryRow } from './entries.ts';

export interface Today {
  readonly state: DayState;
  readonly last: EntryRow | null;
  readonly entries: readonly EntryRow[];
}
export interface PresentChild {
  readonly child: ChildRow;
  readonly since: Date;
}
export interface RoomPresence {
  readonly classroom: Classroom | null;
  readonly enrolled: number;
  readonly staff: number;
  readonly present: readonly PresentChild[];
}
export interface Presence {
  readonly branchId: string;
  readonly at: Date;
  readonly latePickups: number;
  readonly rooms: readonly RoomPresence[];
}

const ABSENT: Today = { state: 'absent', last: null, entries: [] };

@Injectable()
export class PresenceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly children: ChildAccess,
    private readonly entries: AttendanceEntries,
    private readonly teachers: ClassroomTeachers,
    private readonly tripwire: CrossTenantTripwire,
  ) {}

  /**
   * Inside a unit of work: what each child of a branch did today. After midnight a child
   * who has not left yet is still in yesterday. The day of a child who moved here since
   * then carries the branch of the morning, so days are found by child.
   */
  async today(
    { id: branchId, timezone }: { readonly id: string; readonly timezone: string },
    now: Date,
  ): Promise<(childId: string) => Today> {
    const date = todayIn(timezone, now);
    const eve = new Date(date.getTime() - DAY_MS);
    const days = await this.prisma.client.attendanceDay.findMany({
      where: {
        childId: { in: await this.childrenOf(branchId) },
        OR: [
          { date },
          ...(isSmallHours(timezone, now) ? [{ date: eve, status: 'OPEN' as const }] : []),
        ],
      },
      orderBy: { date: 'asc' },
    });
    const entriesOf = await this.entries.of(days.map(({ id }) => id));
    const byChild = new Map<string, Today>();
    const read = ({ id }: AttendanceDay): Today => {
      const entries = entriesOf(id);
      return { state: stateOf(entries), last: entries.at(-1) ?? null, entries };
    };
    for (const day of days) {
      const it = read(day);
      if (day.date < date && it.state !== 'present') continue;
      if (it.entries.length > 0) byChild.set(day.childId, it);
    }
    return (childId) => byChild.get(childId) ?? ABSENT;
  }

  /** Inside a unit of work: the children of a branch now, whoever asks. */
  async childrenOf(branchId: string): Promise<string[]> {
    const rows = await this.prisma.client.child.findMany({
      where: { branchId, deletedAt: null },
      select: { id: true },
    });
    return rows.map(({ id }) => id);
  }

  of(tenantId: string, access: Access, branchId: string): Promise<Presence> {
    return this.prisma.unitOfWork(tenantId, async () => {
      const branch = await this.prisma.client.branch.findFirst({
        where: { id: branchId },
        include: { classrooms: { where: { status: { not: 'ARCHIVED' } }, orderBy: { id: 'asc' } } },
      });
      if (!branch) throw await this.tripwire.notFound('branches', branchId);
      const rooms = branch.classrooms.filter((room) => access.coversClassroom(room));
      if (rooms.length === 0 && !access.coversBranch(branchId))
        throw await this.tripwire.outOfScope('branches', branchId);
      const at = new Date();
      const todayOf = await this.today(branch, at);
      const children = await this.children.findMany(access, {
        AND: [
          this.children.staffScope(access),
          { branchId, status: { in: ['ADMITTED', 'ENROLLED', 'PAUSED'] } },
        ],
      });
      const staffIn = await this.teachers.count(rooms.map(({ id }) => id));
      const room = (classroom: Classroom | null): RoomPresence => {
        const seated = children.filter((child) => child.classroomId === (classroom?.id ?? null));
        return {
          classroom,
          enrolled: seated.length,
          staff: classroom ? staffIn(classroom.id) : 0,
          present: seated.flatMap((child) => {
            const { state, last } = todayOf(child.id);
            return state === 'present' ? [{ child, since: last!.occurredAt }] : [];
          }),
        };
      };
      const unplaced = room(null);
      return {
        branchId,
        at,
        latePickups: children.filter(({ id }) =>
          todayOf(id).entries.some(({ lateByMinutes }) => lateByMinutes !== null),
        ).length,
        rooms: [...rooms.map(room), ...(unplaced.present.length > 0 ? [unplaced] : [])],
      };
    });
  }

  /** For a classroom that the caller was already shown to reach. */
  countIn(tenantId: string, { id, branchId }: Classroom): Promise<number> {
    return this.prisma.unitOfWork(tenantId, async () => {
      const branch = await this.prisma.client.branch.findFirstOrThrow({ where: { id: branchId } });
      const todayOf = await this.today(branch, new Date());
      const children = await this.prisma.client.child.findMany({
        where: { classroomId: id, deletedAt: null },
        select: { id: true },
      });
      return children.filter((child) => todayOf(child.id).state === 'present').length;
    });
  }
}
