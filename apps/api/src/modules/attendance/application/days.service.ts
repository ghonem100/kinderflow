/** Attendance days: one, those of a branch, those of a child (KF-S3-ATT-008). */
import { Injectable } from '@nestjs/common';

import type {
  AttendanceAmendment,
  AttendanceEvent,
  Prisma,
} from '../../../generated/prisma/client.ts';
import type { Access } from '../../../shared-kernel/auth/access.ts';
import { CrossTenantTripwire } from '../../../shared-kernel/auth/tripwire.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import type { Keyset } from '../../../shared-kernel/http/pagination.ts';
import { dayOf, todayIn } from '../../../shared-kernel/time/calendar.ts';
import { ChildAccess } from '../../children/index.ts';
import { UserNames } from '../../iam/index.ts';
import { BranchChoice } from './branch-choice.ts';
import { AttendanceEntries, type EntryRow } from './entries.ts';

export const WITH_CHILD = {
  child: { select: { id: true, nameAr: true, nameEn: true, branchId: true, classroomId: true } },
} satisfies Prisma.AttendanceDayInclude;
const WITH_PERSON = { pickup: { select: { fullName: true } } };

export type DayRow = Prisma.AttendanceDayGetPayload<{ include: typeof WITH_CHILD }>;
export interface DayRead {
  readonly id: string;
  readonly day: DayRow;
  readonly entries: readonly EntryRow[];
  /** An accountant counts days. Who collected the child is not their business. */
  readonly showsPeople: boolean;
}
type WithPerson = { readonly pickup: { readonly fullName: string } | null };
export type EventRead = AttendanceEvent & WithPerson & { readonly isDecided: boolean };
export type AmendmentRead = AttendanceAmendment & WithPerson;
export interface DayDetail extends DayRead {
  readonly events: readonly EventRead[];
  readonly amendments: readonly AmendmentRead[];
  readonly names: ReadonlyMap<string, string>;
}

export interface DayFilter {
  readonly date?: string | undefined;
  readonly branchId?: string | undefined;
  readonly classroomId?: string | undefined;
  readonly needsReview?: boolean | undefined;
}

@Injectable()
export class DaysService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly children: ChildAccess,
    private readonly entries: AttendanceEntries,
    private readonly branches: BranchChoice,
    private readonly users: UserNames,
    private readonly tripwire: CrossTenantTripwire,
  ) {}

  list(
    tenantId: string,
    access: Access,
    filter: DayFilter,
    { after, take }: Keyset,
  ): Promise<DayRead[]> {
    return this.prisma.unitOfWork(tenantId, async () => {
      const date =
        filter.date === undefined
          ? await this.branches
              .of(access, filter.branchId)
              .then((branch) => branch && todayIn(branch.timezone))
          : dayOf(filter.date);
      if (!date) return [];
      const rows = await this.prisma.client.attendanceDay.findMany({
        where: {
          date,
          child: this.children.scope(access),
          ...(filter.branchId && { branchId: filter.branchId }),
          ...(filter.classroomId && { classroomId: filter.classroomId }),
          ...(filter.needsReview !== undefined && { needsReview: filter.needsReview }),
          ...(after === null ? {} : { id: { gt: after } }),
        },
        include: WITH_CHILD,
        orderBy: { id: 'asc' },
        take,
      });
      return this.read(access, rows);
    });
  }

  /** Newest first. */
  history(
    tenantId: string,
    access: Access,
    childId: string,
    { from, to }: { readonly from?: string | undefined; readonly to?: string | undefined },
    { after, take }: Keyset,
  ): Promise<DayRead[]> {
    return this.prisma.unitOfWork(tenantId, async () => {
      await this.children.find(access, childId);
      const rows = await this.prisma.client.attendanceDay.findMany({
        where: {
          childId,
          date: { ...(from && { gte: dayOf(from) }), ...(to && { lte: dayOf(to) }) },
          ...(after === null ? {} : { id: { lt: after } }),
        },
        include: WITH_CHILD,
        orderBy: { id: 'desc' },
        take,
      });
      return this.read(access, rows);
    });
  }

  get(tenantId: string, access: Access, id: string): Promise<DayDetail> {
    return this.prisma.unitOfWork(tenantId, async () => {
      const day = await this.find(access, id);
      this.children.requireStaff(access, await this.children.find(access, day.childId));
      return this.detail(access, day);
    });
  }

  /** Inside a unit of work. A day out of reach is answered like one that is missing. */
  async find(access: Access, id: string): Promise<DayRow> {
    const day = await this.prisma.client.attendanceDay.findFirst({
      where: { id, child: this.children.scope(access) },
      include: WITH_CHILD,
    });
    if (day) return day;
    const exists = await this.prisma.client.attendanceDay.count({ where: { id } });
    throw exists > 0
      ? await this.tripwire.outOfScope('attendance_days', id)
      : await this.tripwire.notFound('attendance_days', id);
  }

  /** Inside a unit of work. */
  async read(access: Access, days: readonly DayRow[]): Promise<DayRead[]> {
    const entriesOf = await this.entries.of(days.map(({ id }) => id));
    return days.map((day) => {
      const roles = access.rolesAt(day.child);
      return {
        id: day.id,
        day,
        entries: entriesOf(day.id),
        showsPeople: roles.size === 0 || [...roles].some((role) => role !== 'ACCOUNTANT'),
      };
    });
  }

  /** Inside a unit of work. */
  async detail(access: Access, day: DayRow): Promise<DayDetail> {
    const where = { attendanceDayId: day.id };
    const orderBy = { id: 'asc' } as const;
    const [read] = await this.read(access, [day]);
    const events = await this.prisma.client.attendanceEvent.findMany({
      where,
      include: WITH_PERSON,
      orderBy,
    });
    const amendments = await this.prisma.client.attendanceAmendment.findMany({
      where,
      include: WITH_PERSON,
      orderBy,
    });
    const decided = new Set(
      amendments.filter(({ kind }) => kind === 'REVIEW').map(({ eventId }) => eventId),
    );
    return {
      ...read!,
      events: events.map((event) => ({
        ...event,
        isDecided: event.syncStatus !== 'PENDING_REVIEW' || decided.has(event.id),
      })),
      amendments,
      names: await this.namesOf(events, amendments),
    };
  }

  /** Inside a unit of work. */
  namesOf(
    events: readonly AttendanceEvent[],
    amendments: readonly AttendanceAmendment[],
  ): Promise<ReadonlyMap<string, string>> {
    const ids = [
      ...events.flatMap(({ recordedBy, submittedBy }) => [recordedBy, submittedBy]),
      ...amendments.flatMap(({ requestedBy, decidedBy }) => [requestedBy, decidedBy]),
    ];
    return this.users.of(ids.filter((id) => id !== null));
  }
}
