/**
 * The one path on which an event enters the books, online or from a device that was
 * offline (KF-S3-ATT-003, -004; KF-S3-SYNC-001).
 */
import { Injectable } from '@nestjs/common';
import type { AttendanceDirection } from '@kf/contracts';

import type { AttendanceDay, AttendanceEvent } from '../../../generated/prisma/client.ts';
import { AuditWriter } from '../../../shared-kernel/audit/audit-writer.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { Outbox } from '../../../shared-kernel/outbox/outbox.ts';
import { DAY_MS, minutesIn, todayIn } from '../../../shared-kernel/time/calendar.ts';
import { isInCare, PickupAuthorization, type ChildRow } from '../../children/index.ts';
import {
  isSmallHours,
  judge,
  lateBy,
  stateOf,
  type BranchHours,
  type Verdict,
} from '../domain/day.ts';
import { AttendanceEntries, type EntryRow } from './entries.ts';
import { PickupAlarm, type Attempt } from './pickup-alarm.ts';

export interface Capture {
  readonly clientEventId: string;
  readonly direction: AttendanceDirection;
  readonly deviceRecordedAt: Date;
  readonly deviceId: string | null;
  readonly pickupPersonId: string | null;
  readonly presentedPerson: string | null;
  readonly blockedAtGate: boolean;
  readonly acknowledgedAlertIds: readonly string[];
  readonly note: string | null;
}

/** An event with what the server makes of it. Nothing is written yet. */
export interface Judged {
  readonly child: ChildRow;
  readonly capture: Capture;
  readonly occurredAt: Date;
  readonly date: Date;
  readonly day: AttendanceDay | null;
  readonly hours: BranchHours;
  readonly verdict: Verdict<EntryRow>;
  /** For the alarm. Null: nobody was turned away. */
  readonly attempt: Attempt | null;
  readonly knownPickupId: string | null;
}

export interface Circumstances {
  readonly offline: boolean;
  readonly clockIsOff: boolean;
  readonly mayRecord: boolean;
}

@Injectable()
export class AttendanceRecorder {
  constructor(
    private readonly prisma: PrismaService,
    private readonly entries: AttendanceEntries,
    private readonly pickups: PickupAuthorization,
    private readonly alarm: PickupAlarm,
    private readonly outbox: Outbox,
    private readonly audit: AuditWriter,
  ) {}

  hoursOf(branchId: string): Promise<BranchHours> {
    return this.prisma.client.branch
      .findFirstOrThrow({
        where: { id: branchId },
        select: { timezone: true, closingTime: true, latePickupGraceMinutes: true },
      })
      .then(({ timezone, closingTime, latePickupGraceMinutes: graceMinutes }) => ({
        timezone,
        closesAt: minutesIn('UTC', closingTime),
        graceMinutes,
      }));
  }

  /** With the child locked (`ChildAccess.hold` or `lock`), so that nothing changes meanwhile. */
  async judge(
    child: ChildRow,
    capture: Capture,
    occurredAt: Date,
    { offline, clockIsOff, mayRecord }: Circumstances,
  ): Promise<Judged> {
    const { direction } = capture;
    const hours = await this.hoursOf(child.branchId);
    const { date, day } = await this.dayFor(child.id, direction, hours.timezone, occurredAt);
    const { refused, attempt, knownPickupId } = await this.pickup(
      child,
      capture,
      occurredAt,
      offline,
    );
    const verdict = judge({
      event: { direction, occurredAt },
      entries: day ? (await this.entries.of([day.id]))(day.id) : [],
      refused,
      mayRecord,
      clockIsOff,
      // Nothing more is recorded about a child who left the nursery. A device that was offline since yesterday may still open that day, not an older one.
      dayClosed:
        !isInCare(child.status) ||
        (day
          ? day.status === 'CLOSED'
          : todayIn(hours.timezone).getTime() - date.getTime() > DAY_MS),
    });
    return { child, capture, occurredAt, date, day, hours, verdict, attempt, knownPickupId };
  }

  /** BR-01. */
  private async pickup(child: ChildRow, capture: Capture, occurredAt: Date, offline: boolean) {
    const { pickupPersonId, presentedPerson, blockedAtGate } = capture;
    if (capture.direction === 'CHECK_IN')
      return { refused: null, attempt: null, knownPickupId: null };
    const { refusal, person } = await this.pickups.decide(child.id, pickupPersonId, occurredAt);
    const knownPickupId = person?.id ?? null;
    if (refusal === null && !blockedAtGate) return { refused: null, attempt: null, knownPickupId };
    const unnamed = refusal === 'NO_PERSON' && !blockedAtGate && presentedPerson === null;
    return {
      refused: unnamed
        ? ('VAL_PICKUP_PERSON_REQUIRED' as const)
        : ('PICKUP_NOT_AUTHORIZED' as const),
      // Online, a form without a person is a mistake in the form.
      attempt:
        unnamed && !offline
          ? null
          : {
              childId: child.id,
              branchId: child.branchId,
              clientEventId: capture.clientEventId,
              occurredAt,
              refusal:
                refusal === 'NO_PERSON' && presentedPerson !== null
                  ? 'NOT_ON_LIST'
                  : (refusal ?? 'BLOCKED_AT_GATE'),
              claimedPickupId: pickupPersonId,
              knownPickupId,
              presentedPerson,
              // Online, the answer is no before the child leaves.
              blocked: blockedAtGate || !offline,
              offline,
            },
      knownPickupId,
    };
  }

  /** A child collected after midnight leaves the day on which they came. */
  private async dayFor(
    childId: string,
    direction: AttendanceDirection,
    timezone: string,
    at: Date,
  ): Promise<{ date: Date; day: AttendanceDay | null }> {
    const date = todayIn(timezone, at);
    const find = (on: Date) =>
      this.prisma.client.attendanceDay.findFirst({ where: { childId, date: on } });
    const day = await find(date);
    if (direction === 'CHECK_OUT' && isSmallHours(timezone, at)) {
      const isPresent = async (row: AttendanceDay | null) =>
        row !== null && stateOf((await this.entries.of([row.id]))(row.id)) === 'present';
      const eve = new Date(date.getTime() - DAY_MS);
      const before = await find(eve);
      if (before && !(await isPresent(day)) && (await isPresent(before)))
        return { date: eve, day: before };
    }
    return { date, day };
  }

  /**
   * Writes the event down with its verdict and reports it. The audit entry comes last,
   * so call this last.
   */
  async write(
    judged: Judged,
    who: { readonly recordedBy: string; readonly submittedBy: string | null },
  ): Promise<AttendanceEvent> {
    const { child, capture, occurredAt, date, hours, verdict } = judged;
    const { tenantId, id: childId } = child;
    const day =
      judged.day ??
      (await this.prisma.client.attendanceDay.create({
        data: {
          tenantId,
          childId,
          branchId: child.branchId,
          classroomId: child.classroomId,
          date,
        },
      }));
    const applied = verdict.kind === 'apply';
    // The event it repeats. An entry that a manager added has none, and then it waits.
    const repeats = verdict.kind === 'repeats' ? verdict.entry.eventId : null;
    const waits = !applied && repeats === null;
    const lateByMinutes =
      applied && capture.direction === 'CHECK_OUT' ? lateBy(hours, day.date, occurredAt) : null;
    const event = await this.prisma.client.attendanceEvent.create({
      data: {
        tenantId,
        attendanceDayId: day.id,
        childId,
        branchId: day.branchId,
        direction: capture.direction,
        occurredAt,
        deviceRecordedAt: capture.deviceRecordedAt,
        clientEventId: capture.clientEventId,
        deviceId: capture.deviceId,
        syncStatus: applied ? 'APPLIED' : waits ? 'PENDING_REVIEW' : 'DUPLICATE',
        reviewCode: waits
          ? verdict.kind === 'wait'
            ? verdict.code
            : 'ATTENDANCE_SEQUENCE_CONFLICT'
          : null,
        duplicateOf: repeats,
        pickupPersonId: judged.knownPickupId,
        presentedPerson: capture.direction === 'CHECK_OUT' ? capture.presentedPerson : null,
        blockedAtGate: waits && capture.blockedAtGate,
        acknowledgedAlertIds: [...capture.acknowledgedAlertIds],
        lateByMinutes,
        note: capture.note,
        recordedBy: who.recordedBy,
        submittedBy: who.submittedBy,
      },
    });
    if (applied) await this.announce(event);
    if (judged.attempt) await this.alarm.raise(judged.attempt);
    if (applied || waits)
      await this.audit.write({
        action: applied ? 'ATTENDANCE-RECORDED' : 'ATTENDANCE-EVENT-WAITS',
        entityType: 'attendance_events',
        entityId: event.id,
        branchId: event.branchId,
        after: { child_id: childId, direction: event.direction, review_code: event.reviewCode },
        recordValues: ['child_id', 'direction', 'review_code'],
      });
    return event;
  }

  private async announce(event: AttendanceEvent): Promise<void> {
    const data = {
      child_id: event.childId,
      branch_id: event.branchId,
      entry_id: event.id,
      occurred_at: event.occurredAt.toISOString(),
    };
    await this.outbox.publish(
      event.direction === 'CHECK_IN' ? 'ChildCheckedIn' : 'ChildCheckedOut',
      data,
    );
    if (event.lateByMinutes !== null)
      await this.outbox.publish('LatePickupFlagged', {
        ...data,
        late_by_minutes: event.lateByMinutes,
      });
  }
}
