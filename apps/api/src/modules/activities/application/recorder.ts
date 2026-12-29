/**
 * The one path on which a teacher's activity enters the day: alone, for a whole
 * classroom, or from a device that was offline (KF-S4-ACT-003, -004).
 */
import { Injectable } from '@nestjs/common';
import {
  ACTIVITY_PAYLOAD_VERSION,
  activitySyncEventSchema,
  PERMISSIONS,
  type ActivityPayload,
  type ErrorCode,
  type LoggedActivityType,
} from '@kf/contracts';

import type { Prisma } from '../../../generated/prisma/client.ts';
import { AuditWriter } from '../../../shared-kernel/audit/audit-writer.ts';
import type { Access } from '../../../shared-kernel/auth/access.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { AppError } from '../../../shared-kernel/errors/app-error.ts';
import { Outbox } from '../../../shared-kernel/outbox/outbox.ts';
import { isoDay } from '../../../shared-kernel/time/calendar.ts';
import { clockOf, type DeviceClock } from '../../../shared-kernel/time/device-clock.ts';
import { ChildAccess, type ChildRow } from '../../children/index.ts';
import { StaffReach } from '../../iam/index.ts';
import { checkedPayload, CLOCK_TOLERANCE_MS, dayFor, onOurClock } from '../domain/entry.ts';
import { EntryReader, WITH_CHILD, type EntryRead, type EntryRow } from './entries.ts';
import { ReportDays } from './report-days.ts';

/** Times are the device's. */
export interface Activity {
  readonly type: LoggedActivityType;
  readonly payload: unknown;
  readonly deviceRecordedAt: Date;
  readonly occurredAt: Date | undefined;
}
export interface Target {
  readonly clientEventId: string;
  readonly childId: string;
}
export interface Batch {
  readonly deviceId: string;
  readonly deviceTime: Date;
  readonly events: readonly { readonly client_event_id: string }[];
}
export interface Outcome {
  readonly clientEventId: string;
  readonly result: 'APPLIED' | 'DUPLICATE' | 'REJECTED';
  readonly entryId?: string;
  readonly code?: ErrorCode;
}
interface Capture extends Target, Omit<Activity, 'payload'> {
  readonly payload: ActivityPayload;
  readonly clock: DeviceClock;
  readonly now: Date;
  readonly deviceId: string | null;
  /** A colleague, by the word of the sender. */
  readonly recordedBy: string | undefined;
}

@Injectable()
export class ActivityRecorder {
  constructor(
    private readonly prisma: PrismaService,
    private readonly children: ChildAccess,
    private readonly staff: StaffReach,
    private readonly reports: ReportDays,
    private readonly reader: EntryReader,
    private readonly outbox: Outbox,
    private readonly audit: AuditWriter,
  ) {}

  /** Sent at the moment of saving, so the device's clock can be told from it. */
  one(tenantId: string, access: Access, target: Target, activity: Activity): Promise<EntryRead> {
    const capture = online(target, activity);
    return this.prisma.unitOfWork(tenantId, async () => {
      const { entry } = await this.record(access, capture);
      return (await this.reader.read(access, [entry]))[0]!;
    });
  }

  /** The same for several children. Each has a unit of work, and an outcome, of its own. */
  async many(
    tenantId: string,
    access: Access,
    targets: readonly Target[],
    activity: Activity,
  ): Promise<Outcome[]> {
    // What is wrong with the activity itself is wrong for all of them.
    const captures = targets.map((target) => online(target, activity));
    const outcomes: Outcome[] = [];
    for (const capture of captures) outcomes.push(await this.outcome(tenantId, access, capture));
    return outcomes;
  }

  /** One outcome for each event, in the order in which they came. */
  async receive(tenantId: string, access: Access, batch: Batch): Promise<Outcome[]> {
    const now = new Date();
    const clock = clockOf(batch.deviceTime, now, { toleranceMs: CLOCK_TOLERANCE_MS });
    const outcomes: Outcome[] = [];
    for (const raw of batch.events) {
      const { success, data } = activitySyncEventSchema.safeParse(raw);
      outcomes.push(
        success
          ? await this.outcome(tenantId, access, {
              clientEventId: data.client_event_id,
              childId: data.child_id,
              type: data.type,
              payload: checkedPayload(data.type, data.payload),
              deviceRecordedAt: new Date(data.device_recorded_at),
              occurredAt: data.occurred_at === undefined ? undefined : new Date(data.occurred_at),
              recordedBy: data.recorded_by,
              deviceId: batch.deviceId,
              clock,
              now,
            })
          : { clientEventId: raw.client_event_id, result: 'REJECTED', code: 'VALIDATION_FAILED' },
      );
    }
    return outcomes;
  }

  private async outcome(tenantId: string, access: Access, capture: Capture): Promise<Outcome> {
    const { clientEventId } = capture;
    try {
      const { entry, isNew } = await this.prisma.unitOfWork(tenantId, () =>
        this.record(access, capture),
      );
      return isNew
        ? { clientEventId, result: 'APPLIED', entryId: entry.id }
        : { clientEventId, result: 'DUPLICATE', entryId: entry.id, code: 'SYNC_DUPLICATE' };
    } catch (error) {
      // An answer about this entry. Anything else is a fault, and the batch comes again.
      if (error instanceof AppError) return { clientEventId, result: 'REJECTED', code: error.code };
      throw error;
    }
  }

  /** Inside a unit of work. */
  private async record(
    access: Access,
    capture: Capture,
  ): Promise<{ readonly entry: EntryRow; readonly isNew: boolean }> {
    // An answer that was lost is given again, also when the day is approved by now.
    const found = await this.children.find(access, capture.childId);
    const earlier = await this.earlier(found, capture);
    if (earlier) return { entry: earlier, isNew: false };
    const child = await this.children.hold(access, capture.childId);
    const meanwhile = await this.earlier(child, capture);
    if (meanwhile) return { entry: meanwhile, isNew: false };
    return { entry: await this.write(access, child, capture), isNew: true };
  }

  private async write(access: Access, child: ChildRow, capture: Capture): Promise<EntryRow> {
    const { type, clock, now, deviceRecordedAt } = capture;
    if (clock.isOff) throw new AppError('SYNC_CLOCK_SKEW');
    const { classroomId } = child;
    if (classroomId === null)
      throw new AppError('VALIDATION_FAILED', {
        errors: [
          { pointer: '/child_id', code: 'no_classroom', message: 'must have a classroom first' },
        ],
      });
    const who = await this.authorOf(access, child, capture.recordedBy);
    const timed = onOurClock(capture.payload, capture.occurredAt ?? deviceRecordedAt, clock, now);
    const { timezone } = await this.prisma.client.branch.findFirstOrThrow({
      where: { id: child.branchId },
      select: { timezone: true },
    });
    const date = dayFor(timed, timezone, now);
    await this.reports.requireOpen(child.id, date);
    await this.reports.open(child, classroomId, date);
    const entry = await this.prisma.client.activityEntry.create({
      data: {
        tenantId: child.tenantId,
        childId: child.id,
        branchId: child.branchId,
        classroomId,
        date,
        type,
        payload: timed.payload as Prisma.InputJsonObject,
        payloadVersion: ACTIVITY_PAYLOAD_VERSION[type],
        occurredAt: timed.occurredAt,
        deviceRecordedAt,
        clientEventId: capture.clientEventId,
        deviceId: capture.deviceId,
        ...who,
      },
      include: WITH_CHILD,
    });
    await this.outbox.publish('ActivityLogged', {
      child_id: child.id,
      branch_id: child.branchId,
      classroom_id: classroomId,
      activity_id: entry.id,
      activity_type: type,
      occurred_at: entry.occurredAt.toISOString(),
    });
    await this.audit.write({
      action: 'ACTIVITY-LOGGED',
      entityType: 'activity_entries',
      entityId: entry.id,
      branchId: child.branchId,
      after: { child_id: child.id, type, date: isoDay(date) },
      recordValues: ['child_id', 'type', 'date'],
    });
    return entry;
  }

  private async earlier(child: ChildRow, { clientEventId, type }: Capture) {
    const entry = await this.prisma.client.activityEntry.findFirst({
      where: { clientEventId },
      include: WITH_CHILD,
    });
    if (entry && (entry.childId !== child.id || entry.type !== type))
      throw new AppError('DUPLICATE_RESOURCE', {
        detail: 'This client_event_id was used for a different activity.',
      });
    return entry;
  }

  /** On a shared device a colleague may have recorded it, if they could have done so. */
  private async authorOf(access: Access, child: ChildRow, named: string | undefined) {
    if (named === undefined || named === access.userId)
      return { recordedBy: access.userId, submittedBy: null };
    const reach = await this.staff.of(named, PERMISSIONS.ACTIVITY_CREATE);
    if (!reach || reach.rolesAt(child).size === 0) throw new AppError('SCOPE_DENIED');
    return { recordedBy: named, submittedBy: access.userId };
  }
}

function online(target: Target, activity: Activity): Capture {
  const now = new Date();
  return {
    ...target,
    ...activity,
    payload: checkedPayload(activity.type, activity.payload),
    clock: clockOf(activity.deviceRecordedAt, now, { toleranceMs: CLOCK_TOLERANCE_MS }),
    now,
    deviceId: null,
    recordedBy: undefined,
  };
}
