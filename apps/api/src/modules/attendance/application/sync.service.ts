/**
 * Events recorded while offline (API Contract §5; KF-S3-SYNC-001 to -004).
 *
 * Each is judged like one at the gate, by the lists of now and not those of the device.
 * What cannot be applied waits for a manager. Each has a unit of work of its own, so one
 * that fails takes nothing with it, and a batch may be sent again at any time.
 */
import { Injectable } from '@nestjs/common';
import { attendanceSyncEventSchema, PERMISSIONS } from '@kf/contracts';
import type { AttendanceSyncEventInput, ErrorCode, SyncStatus } from '@kf/contracts';

import type { AttendanceEvent } from '../../../generated/prisma/client.ts';
import type { Access } from '../../../shared-kernel/auth/access.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { AppError } from '../../../shared-kernel/errors/app-error.ts';
import { ChildAccess, type ChildRow } from '../../children/index.ts';
import { StaffReach } from '../../iam/index.ts';
import { clockOf } from '../../../shared-kernel/time/device-clock.ts';
import { AttendanceRecorder } from './recorder.ts';

export interface Batch {
  readonly deviceId: string;
  /** The device's clock at the moment of sending. */
  readonly deviceTime: Date;
  readonly events: readonly { readonly client_event_id: string }[];
}

export interface SyncOutcome {
  readonly clientEventId: string;
  readonly result: SyncStatus;
  readonly eventId?: string;
  readonly code?: ErrorCode;
  readonly firstResult?: SyncStatus;
}

@Injectable()
export class SyncService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly children: ChildAccess,
    private readonly staff: StaffReach,
    private readonly recorder: AttendanceRecorder,
  ) {}

  /** One outcome for each event, in the order in which they came. */
  async receive(tenantId: string, access: Access, batch: Batch): Promise<SyncOutcome[]> {
    const clock = clockOf(batch.deviceTime, new Date());
    const outcomes: SyncOutcome[] = [];
    const valid: { readonly at: number; readonly event: AttendanceSyncEventInput }[] = [];
    batch.events.forEach((raw, at) => {
      const { success, data } = attendanceSyncEventSchema.safeParse(raw);
      if (success) valid.push({ at, event: data });
      else
        outcomes[at] = {
          clientEventId: raw.client_event_id,
          result: 'REJECTED',
          code: 'VALIDATION_FAILED',
        };
    });
    // In the order in which they happened: a check-in before its check-out.
    valid.sort(
      (a, b) => Date.parse(a.event.device_recorded_at) - Date.parse(b.event.device_recorded_at),
    );
    for (const { at, event } of valid)
      outcomes[at] = await this.one(tenantId, access, batch.deviceId, clock, event);
    return outcomes;
  }

  private async one(
    tenantId: string,
    access: Access,
    deviceId: string,
    clock: ReturnType<typeof clockOf>,
    event: AttendanceSyncEventInput,
  ): Promise<SyncOutcome> {
    const clientEventId = event.client_event_id;
    try {
      return await this.prisma.unitOfWork(tenantId, async () => {
        const child = await this.children.find(access, event.child_id);
        this.children.requireStaff(access, child);
        const earlier = await this.earlier(event);
        if (earlier) return earlier;
        const locked = await this.children.lock(access, event.child_id);
        const meanwhile = await this.earlier(event);
        if (meanwhile) return meanwhile;

        const deviceRecordedAt = new Date(event.device_recorded_at);
        const who = await this.recorderOf(access, locked, event.recorded_by);
        const judged = await this.recorder.judge(
          locked,
          {
            clientEventId,
            direction: event.direction,
            deviceRecordedAt,
            deviceId,
            pickupPersonId: event.pickup_person_id ?? null,
            presentedPerson: event.presented_person?.trim() || null,
            blockedAtGate: event.blocked_at_gate ?? false,
            acknowledgedAlertIds: event.acknowledged_alert_ids ?? [],
            note: event.note ?? null,
          },
          clock.at(deviceRecordedAt),
          { offline: true, clockIsOff: clock.isOff, mayRecord: who.mayRecord },
        );
        return outcomeOf(await this.recorder.write(judged, who));
      });
    } catch (error) {
      // An answer about this event. Anything else is a fault, and the batch comes again.
      if (error instanceof AppError)
        return { clientEventId, result: 'REJECTED', code: error.code } as const;
      throw error;
    }
  }

  private async earlier(event: AttendanceSyncEventInput): Promise<SyncOutcome | null> {
    const row = await this.prisma.client.attendanceEvent.findFirst({
      where: { clientEventId: event.client_event_id },
    });
    if (!row) return null;
    if (row.childId !== event.child_id || row.direction !== event.direction)
      throw new AppError('DUPLICATE_RESOURCE');
    return {
      ...outcomeOf(row),
      result: 'DUPLICATE',
      code: 'SYNC_DUPLICATE',
      firstResult: row.syncStatus,
    };
  }

  /** On a shared device, a colleague may have recorded it. The sender only says so. */
  private async recorderOf(access: Access, child: ChildRow, named: string | undefined) {
    const sender = { recordedBy: access.userId, submittedBy: null };
    if (named === undefined || named === access.userId) return { ...sender, mayRecord: true };
    const reach = await this.staff.of(named, PERMISSIONS.ATTENDANCE_CREATE);
    if (!reach) return { ...sender, mayRecord: false };
    return {
      recordedBy: named,
      submittedBy: access.userId,
      mayRecord: reach.rolesAt(child).size > 0,
    };
  }
}

const outcomeOf = (row: AttendanceEvent): SyncOutcome => ({
  clientEventId: row.clientEventId,
  result: row.syncStatus,
  eventId: row.id,
  ...(row.reviewCode !== null && { code: row.reviewCode as ErrorCode }),
});
