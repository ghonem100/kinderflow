/** Checking a child in or out while online (KF-S3-ATT-003, KF-S3-ATT-004). */
import { Injectable } from '@nestjs/common';

import type { AttendanceEvent } from '../../../generated/prisma/client.ts';
import type { Access } from '../../../shared-kernel/auth/access.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { AppError } from '../../../shared-kernel/errors/app-error.ts';
import { ChildAccess, type ChildRow } from '../../children/index.ts';
import type { EntryRow } from './entries.ts';
import { PickupAlarm } from './pickup-alarm.ts';
import { AttendanceRecorder, type Capture, type Judged } from './recorder.ts';

export interface Receipt {
  readonly child: ChildRow;
  readonly event: AttendanceEvent;
  readonly personName: string | null;
}

@Injectable()
export class GateService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly children: ChildAccess,
    private readonly recorder: AttendanceRecorder,
    private readonly alarm: PickupAlarm,
  ) {}

  /** The server's clock says when. */
  async record(
    tenantId: string,
    access: Access,
    childId: string,
    capture: Capture,
  ): Promise<Receipt> {
    const outcome = await this.prisma.unitOfWork(tenantId, async () => {
      // An answer that was lost is given again, also when the child has left the nursery.
      await this.children.find(access, childId);
      const earlier = await this.earlier(access, childId, capture);
      if (earlier) return earlier;
      const child = await this.children.hold(access, childId);
      this.children.requireStaff(access, child);
      const meanwhile = await this.earlier(access, childId, capture);
      if (meanwhile) return meanwhile;

      const now = new Date();
      const judged = await this.recorder.judge(child, capture, now, {
        offline: false,
        clockIsOff: false,
      });
      if (judged.verdict.kind !== 'apply') {
        // Returned and not thrown, because the attempt has to stay on record.
        if (judged.attempt) await this.alarm.raise(judged.attempt);
        return refusal(judged);
      }
      const event = await this.recorder.write(judged, {
        recordedBy: access.userId,
        submittedBy: null,
      });
      return this.receipt(child, event);
    });
    if (outcome instanceof AppError) throw outcome;
    return outcome;
  }

  /** The same event, sent again or already here from the offline queue. */
  private async earlier(
    access: Access,
    childId: string,
    { clientEventId, direction }: Capture,
  ): Promise<Receipt | null> {
    const event = await this.prisma.client.attendanceEvent.findFirst({ where: { clientEventId } });
    if (!event) return null;
    if (event.childId !== childId || event.direction !== direction)
      throw new AppError('DUPLICATE_RESOURCE', {
        detail: 'This client_event_id was used for a different event.',
      });
    if (event.syncStatus === 'PENDING_REVIEW') throw new AppError('SYNC_CONFLICT_PENDING_REVIEW');
    return this.receipt(await this.children.find(access, childId), event);
  }

  private async receipt(child: ChildRow, event: AttendanceEvent): Promise<Receipt> {
    const person =
      event.pickupPersonId &&
      (await this.prisma.client.authorizedPickup.findFirst({
        where: { id: event.pickupPersonId },
        select: { fullName: true },
      }));
    return { child, event, personName: person ? person.fullName : null };
  }
}

const inTheWay = (entry: EntryRow | null | undefined) =>
  entry
    ? {
        event_id: entry.id,
        direction: entry.direction,
        occurred_at: entry.occurredAt.toISOString(),
      }
    : undefined;

function refusal({ verdict }: Judged): AppError {
  if (verdict.kind === 'wait')
    return new AppError(verdict.code, { conflict: inTheWay(verdict.clash?.with) });
  // Somebody at another gate was faster.
  return new AppError('ATTENDANCE_SEQUENCE_CONFLICT', {
    conflict: inTheWay(verdict.kind === 'repeats' ? verdict.entry : null),
  });
}
