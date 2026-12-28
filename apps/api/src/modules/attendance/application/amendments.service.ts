/**
 * Corrections of a day (BR-12; KF-S3-ATT-006). The event stays as it was; the amendment
 * takes its place in what counts. The branch manager's counts at once, one of other staff
 * waits for them.
 */
import { Injectable } from '@nestjs/common';
import type { AttendanceAmendmentStatus, AttendanceDirection } from '@kf/contracts';

import type { Prisma } from '../../../generated/prisma/client.ts';
import { AuditWriter } from '../../../shared-kernel/audit/audit-writer.ts';
import type { Access } from '../../../shared-kernel/auth/access.ts';
import { CrossTenantTripwire } from '../../../shared-kernel/auth/tripwire.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { requireValid } from '../../../shared-kernel/database/versioned.ts';
import { AppError } from '../../../shared-kernel/errors/app-error.ts';
import type { Keyset } from '../../../shared-kernel/http/pagination.ts';
import { Outbox } from '../../../shared-kernel/outbox/outbox.ts';
import { ChildAccess } from '../../children/index.ts';
import { checkEntry, checkReason, checkValues, type Place } from '../domain/amendments.ts';
import { firstBreak, lateBy, stateOf } from '../domain/day.ts';
import {
  DaysService,
  WITH_CHILD,
  type AmendmentRead,
  type DayRead,
  type DayRow,
} from './days.service.ts';
import { AttendanceEntries, inTheWay, type EntryRow } from './entries.ts';
import { AttendanceRecorder } from './recorder.ts';

export interface Values {
  readonly direction?: AttendanceDirection | undefined;
  readonly occurredAt?: Date | undefined;
  readonly pickupPersonId?: string | null | undefined;
  readonly presentedPerson?: string | null | undefined;
}
export interface Correction extends Values {
  readonly kind: 'ADD' | 'CORRECT' | 'VOID';
  readonly entryId?: string | undefined;
  readonly reason: string;
}
export interface NamedAmendment {
  readonly row: AmendmentRead;
  readonly names: ReadonlyMap<string, string>;
}
export interface ListedAmendment extends NamedAmendment {
  readonly id: string;
  readonly day: DayRead;
}

const WITH_PERSON = { pickup: { select: { fullName: true } } };

@Injectable()
export class AmendmentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly children: ChildAccess,
    private readonly days: DaysService,
    private readonly entries: AttendanceEntries,
    private readonly recorder: AttendanceRecorder,
    private readonly outbox: Outbox,
    private readonly tripwire: CrossTenantTripwire,
    private readonly audit: AuditWriter,
  ) {}

  list(
    tenantId: string,
    access: Access,
    filter: {
      readonly status?: AttendanceAmendmentStatus | undefined;
      readonly branchId?: string | undefined;
    },
    { after, take }: Keyset,
  ): Promise<ListedAmendment[]> {
    return this.prisma.unitOfWork(tenantId, async () => {
      const rows = await this.prisma.client.attendanceAmendment.findMany({
        where: {
          ...(filter.status && { status: filter.status }),
          day: {
            child: this.children.staffScope(access),
            ...(filter.branchId && { branchId: filter.branchId }),
          },
          ...(after === null ? {} : { id: { gt: after } }),
        },
        include: { ...WITH_PERSON, day: { include: WITH_CHILD } },
        orderBy: { id: 'asc' },
        take,
      });
      const days = await this.days.read(
        access,
        rows.map(({ day }) => day),
      );
      const names = await this.days.namesOf([], rows);
      return rows.map((row, i) => ({ id: row.id, row, names, day: days[i]! }));
    });
  }

  create(
    tenantId: string,
    access: Access,
    dayId: string,
    form: Correction,
  ): Promise<NamedAmendment> {
    return this.prisma.unitOfWork(tenantId, async () => {
      const day = await this.holdDay(access, dayId);
      requireValid(checkReason(form.reason) ?? checkEntry(form.kind, form.entryId));
      const values = await this.values(day, form, form.kind !== 'VOID');
      const entries = await this.entriesOf(day);
      const target = entries.find(({ id }) => id === form.entryId);
      if (form.entryId !== undefined && !target)
        requireValid({
          pointer: '/entry_id',
          code: 'amendment',
          message: 'this is not an entry of this day that counts',
        });
      const counts = access.rolesAt(day.child).has('BRANCH_MANAGER');
      if (counts) requireOrder(entries, target, values);
      const row = await this.prisma.client.attendanceAmendment.create({
        data: {
          tenantId,
          attendanceDayId: dayId,
          kind: form.kind,
          eventId: target?.amendmentId === null ? target.eventId : null,
          replacesId: target?.amendmentId ?? null,
          ...values,
          reason: form.reason,
          requestedBy: access.userId,
          ...(counts ? decided(access, 'APPROVED') : {}),
        },
        include: WITH_PERSON,
      });
      if (counts) await this.settle(day, row.id);
      await this.record(
        counts ? 'ATTENDANCE-AMENDMENT-APPROVED' : 'ATTENDANCE-AMENDMENT-REQUESTED',
        day,
        row,
      );
      return this.named(row);
    });
  }

  approve(tenantId: string, access: Access, id: string): Promise<NamedAmendment> {
    return this.decide(tenantId, access, id, 'APPROVED', null, async (day, row) => {
      const entries = await this.entriesOf(day);
      const target = entries.find((entry) =>
        row.replacesId === null
          ? row.eventId !== null && entry.eventId === row.eventId && entry.amendmentId === null
          : entry.amendmentId === row.replacesId,
      );
      if (row.kind !== 'ADD' && !target)
        throw new AppError('STATE_TRANSITION_INVALID', {
          detail: 'The entry was corrected in the meantime.',
        });
      requireOrder(entries, target, row, id);
    });
  }

  reject(tenantId: string, access: Access, id: string, note: string): Promise<NamedAmendment> {
    requireValid(checkReason(note));
    return this.decide(tenantId, access, id, 'REJECTED', note, () => Promise.resolve());
  }

  /** Deciding the same twice changes nothing. */
  private decide(
    tenantId: string,
    access: Access,
    id: string,
    status: 'APPROVED' | 'REJECTED',
    note: string | null,
    check: (day: DayRow, row: AmendmentRead) => Promise<void>,
  ): Promise<NamedAmendment> {
    return this.prisma.unitOfWork(tenantId, async () => {
      const find = () =>
        this.prisma.client.attendanceAmendment.findFirst({
          where: { id, day: { child: this.children.staffScope(access) } },
          include: WITH_PERSON,
        });
      const seen = await find();
      if (!seen) {
        const exists = await this.prisma.client.attendanceAmendment.count({ where: { id } });
        throw exists > 0
          ? await this.tripwire.outOfScope('attendance_amendments', id)
          : await this.tripwire.notFound('attendance_amendments', id);
      }
      const day = await this.holdDay(access, seen.attendanceDayId);
      const row = (await find())!;
      if (row.status === status) return this.named(row);
      if (row.status !== 'PENDING') throw new AppError('STATE_TRANSITION_INVALID');
      await check(day, row);
      const after = await this.prisma.client.attendanceAmendment.update({
        where: { id },
        data: { ...decided(access, status), decisionNote: note },
        include: WITH_PERSON,
      });
      if (status === 'APPROVED') await this.settle(day, id);
      await this.record(`ATTENDANCE-AMENDMENT-${status}`, day, after);
      return this.named(after);
    });
  }

  /** The day with its child locked, so that nothing is recorded meanwhile. */
  async holdDay(access: Access, dayId: string): Promise<DayRow> {
    const day = await this.days.find(access, dayId);
    this.children.requireStaff(access, await this.children.lock(access, day.childId));
    return this.days.find(access, dayId);
  }

  async entriesOf({ id }: DayRow): Promise<readonly EntryRow[]> {
    return (await this.entries.of([id]))(id);
  }

  /** The columns of what an amendment puts in the day, once they make sense. */
  async values(day: DayRow, form: Values, putsSomething: boolean) {
    const hours = await this.recorder.hoursOf(day.branchId);
    const place: Place = { day: day.date, timezone: hours.timezone, now: new Date() };
    requireValid(checkValues(form, putsSomething, place));
    const { direction = null, occurredAt = null } = form;
    if (direction !== 'CHECK_OUT' || occurredAt === null)
      return {
        direction,
        occurredAt,
        pickupPersonId: null,
        presentedPerson: null,
        lateByMinutes: null,
      };
    const pickupPersonId = form.pickupPersonId ?? null;
    const presentedPerson = pickupPersonId ? null : form.presentedPerson?.trim() || null;
    if (pickupPersonId === null && presentedPerson === null)
      throw new AppError('VAL_PICKUP_PERSON_REQUIRED');
    // A former person counts too: the correction is about the past.
    const isKnown =
      pickupPersonId === null ||
      (await this.prisma.client.authorizedPickup.count({
        where: { id: pickupPersonId, childId: day.childId },
      })) > 0;
    if (!isKnown)
      requireValid({
        pointer: '/pickup_person_id',
        code: 'amendment',
        message: 'this person was never on the list of the child',
      });
    return {
      direction,
      occurredAt,
      pickupPersonId,
      presentedPerson,
      lateByMinutes: lateBy(hours, day.date, occurredAt),
    };
  }

  /** After the entries changed: a closed day may be complete now, or not any more. */
  async settle(day: DayRow, amendmentId: string): Promise<void> {
    const needsReview = day.status === 'CLOSED' && stateOf(await this.entriesOf(day)) === 'present';
    await this.prisma.client.attendanceDay.updateMany({
      where: { id: day.id },
      data: { needsReview, version: { increment: 1 } },
    });
    await this.outbox.publish('AttendanceAmended', {
      child_id: day.childId,
      branch_id: day.branchId,
      attendance_day_id: day.id,
      amendment_id: amendmentId,
    });
  }

  async record(action: string, day: DayRow, row: AmendmentRead): Promise<void> {
    const after = {
      child_id: day.childId,
      attendance_day_id: day.id,
      kind: row.kind,
      event_id: row.eventId,
      replaces_id: row.replacesId,
      direction: row.direction,
      occurred_at: row.occurredAt?.toISOString() ?? null,
      status: row.status,
    };
    await this.audit.write({
      action,
      entityType: 'attendance_amendments',
      entityId: row.id,
      branchId: day.branchId,
      after: { ...after, reason: row.reason },
      recordValues: Object.keys(after),
    });
  }

  private async named(row: AmendmentRead): Promise<NamedAmendment> {
    return { row, names: await this.days.namesOf([], [row]) };
  }
}

export const decided = (access: Access, status: 'APPROVED' | 'REJECTED') =>
  ({
    status,
    decidedBy: access.userId,
    decidedAt: new Date(),
  }) satisfies Partial<Prisma.AttendanceAmendmentUncheckedCreateInput>;

/** BR-11, with the new values in place of the target. */
export function requireOrder(
  entries: readonly EntryRow[],
  target: EntryRow | undefined,
  { direction, occurredAt }: { direction: AttendanceDirection | null; occurredAt: Date | null },
  /** Breaks a tie as the database does. A row that is not there yet comes last. */
  id = 'z',
): void {
  const rest: { direction: AttendanceDirection; occurredAt: Date; row: EntryRow | null }[] = entries
    .filter((entry) => entry !== target)
    .map((row) => ({ direction: row.direction, occurredAt: row.occurredAt, row }));
  if (direction && occurredAt) rest.push({ direction, occurredAt, row: null });
  rest.sort(
    (a, b) =>
      a.occurredAt.getTime() - b.occurredAt.getTime() ||
      ((a.row?.id ?? id) < (b.row?.id ?? id) ? -1 : 1),
  );
  const broken = firstBreak(rest);
  if (!broken) return;
  // The new entry itself may be the one out of turn; then the one before it is in the way.
  const other = broken.row ?? rest[rest.indexOf(broken) - 1]?.row;
  throw new AppError('ATTENDANCE_SEQUENCE_CONFLICT', { conflict: inTheWay(other) });
}
