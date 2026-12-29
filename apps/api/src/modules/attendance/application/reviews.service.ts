/**
 * The events that wait for the branch manager (API Contract §5.3; KF-S3-SYNC-005). The
 * decision is an amendment beside the event, which itself never changes. Nothing leaves
 * the queue without one.
 */
import { Injectable } from '@nestjs/common';

import type { Prisma } from '../../../generated/prisma/client.ts';
import type { Access } from '../../../shared-kernel/auth/access.ts';
import { CrossTenantTripwire } from '../../../shared-kernel/auth/tripwire.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { rawSql } from '../../../shared-kernel/database/raw.ts';
import { requireValid } from '../../../shared-kernel/database/versioned.ts';
import { AppError } from '../../../shared-kernel/errors/app-error.ts';
import type { Keyset } from '../../../shared-kernel/http/pagination.ts';
import { ChildAccess } from '../../children/index.ts';
import { checkReason } from '../domain/amendments.ts';
import { AmendmentsService, decided, requireOrder, type Values } from './amendments.service.ts';
import {
  DaysService,
  WITH_CHILD,
  type DayDetail,
  type DayRead,
  type EventRead,
} from './days.service.ts';

export interface Review extends Values {
  readonly decision: 'accept' | 'amend' | 'reject';
  readonly reason: string;
}
export interface WaitingEvent {
  readonly id: string;
  readonly event: EventRead;
  readonly day: DayRead;
  readonly names: ReadonlyMap<string, string>;
}

const WITH_PERSON = { pickup: { select: { fullName: true, childId: true } } };

@Injectable()
export class ReviewsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly children: ChildAccess,
    private readonly days: DaysService,
    private readonly amendments: AmendmentsService,
    private readonly tripwire: CrossTenantTripwire,
  ) {}

  list(
    tenantId: string,
    access: Access,
    branchId: string | undefined,
    { after, take }: Keyset,
  ): Promise<WaitingEvent[]> {
    return this.prisma.unitOfWork(tenantId, async () => {
      // In SQL so that the partial index `attendance_events_waiting` is used: Prisma sends the
      // status as a value, which hides it.
      const waiting = await rawSql().$queryRaw<{ id: string }[]>`
        SELECT e.id FROM attendance_events e
         WHERE e.sync_status = 'PENDING_REVIEW'
           AND NOT EXISTS (SELECT 1 FROM attendance_amendments a
                            WHERE a.tenant_id = e.tenant_id AND a.event_id = e.id
                              AND a.kind = 'REVIEW')`;
      const rows = await this.prisma.client.attendanceEvent.findMany({
        where: {
          AND: { id: { in: waiting.map(({ id }) => id) } },
          day: { child: this.children.staffScope(access) },
          ...(branchId && { branchId }),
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
      const names = await this.days.namesOf(rows, []);
      return rows.map((row, i) => ({
        id: row.id,
        event: { ...row, isDecided: false },
        day: days[i]!,
        names,
      }));
    });
  }

  decide(tenantId: string, access: Access, id: string, form: Review): Promise<DayDetail> {
    return this.prisma.unitOfWork(tenantId, async () => {
      const event = await this.prisma.client.attendanceEvent.findFirst({
        where: { id, day: { child: this.children.staffScope(access) } },
        include: WITH_PERSON,
      });
      if (!event) {
        const exists = await this.prisma.client.attendanceEvent.count({ where: { id } });
        throw exists > 0
          ? await this.tripwire.outOfScope('attendance_events', id)
          : await this.tripwire.notFound('attendance_events', id);
      }
      const day = await this.amendments.holdDay(access, event.attendanceDayId);
      const isDecided = await this.prisma.client.attendanceAmendment.count({
        where: { eventId: id, kind: 'REVIEW' },
      });
      if (event.syncStatus !== 'PENDING_REVIEW' || isDecided > 0)
        throw new AppError('STATE_TRANSITION_INVALID', { detail: 'This event was decided.' });
      const counts = form.decision !== 'reject';
      if (counts && event.blockedAtGate)
        throw new AppError('STATE_TRANSITION_INVALID', {
          detail: 'The gate kept the child. Add a check-out if the child left later.',
        });
      requireValid(checkReason(form.reason));
      const { direction, occurredAt, pickupPersonId, presentedPerson } = form;
      const given = direction ?? occurredAt ?? pickupPersonId ?? presentedPerson ?? null;
      if (form.decision !== 'amend' && given !== null)
        requireValid({
          pointer: '/decision',
          code: 'review',
          message: 'only amend takes other values',
        });
      const asIs = form.decision === 'accept' ? asRecorded(event, day.childId) : form;
      const values = await this.amendments.values(day, asIs, counts);
      if (counts) requireOrder(await this.amendments.entriesOf(day), undefined, values);
      const row = await this.prisma.client.attendanceAmendment.create({
        data: {
          tenantId,
          attendanceDayId: day.id,
          kind: 'REVIEW',
          eventId: id,
          ...values,
          reason: form.reason,
          requestedBy: access.userId,
          ...decided(access, counts ? 'APPROVED' : 'REJECTED'),
        } satisfies Prisma.AttendanceAmendmentUncheckedCreateInput,
        include: WITH_PERSON,
      });
      if (counts) await this.amendments.settle(day, row.id);
      await this.amendments.record('ATTENDANCE-EVENT-REVIEWED', day, row);
      return this.days.detail(access, await this.days.find(access, day.id));
    });
  }
}

/** Somebody who is on no list of this child has only a name. */
function asRecorded(
  event: Prisma.AttendanceEventGetPayload<{ include: typeof WITH_PERSON }>,
  childId: string,
): Values {
  const isTheirs = event.pickup?.childId === childId;
  return {
    direction: event.direction,
    occurredAt: event.occurredAt,
    pickupPersonId: isTheirs ? event.pickupPersonId : null,
    presentedPerson: isTheirs ? null : (event.pickup?.fullName ?? event.presentedPerson),
  };
}
