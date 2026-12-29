/** Reading, correcting and removing activities (KF-S4-ACT-003; FL-07). */
import { Injectable } from '@nestjs/common';
import { ACTIVITY_PAYLOAD_VERSION, type ActivityPayload } from '@kf/contracts';

import type { Prisma } from '../../../generated/prisma/client.ts';
import { AuditWriter } from '../../../shared-kernel/audit/audit-writer.ts';
import type { Access } from '../../../shared-kernel/auth/access.ts';
import { CrossTenantTripwire } from '../../../shared-kernel/auth/tripwire.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import {
  requireValid,
  requireVersion,
  requireWritten,
} from '../../../shared-kernel/database/versioned.ts';
import { AppError } from '../../../shared-kernel/errors/app-error.ts';
import type { Keyset } from '../../../shared-kernel/http/pagination.ts';
import { dayOf, todayIn } from '../../../shared-kernel/time/calendar.ts';
import { clockOf } from '../../../shared-kernel/time/device-clock.ts';
import { ChildAccess } from '../../children/index.ts';
import { MediaFiles } from '../../media/index.ts';
import { checkedPayload, onOurClock, pointerOfTime } from '../domain/entry.ts';
import { ACTIVITY_PHOTO } from './day-media.ts';
import { EntryReader, WITH_CHILD, type EntryRead, type EntryRow } from './entries.ts';
import { ReportDays } from './report-days.ts';

@Injectable()
export class ActivitiesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly children: ChildAccess,
    private readonly reports: ReportDays,
    private readonly reader: EntryReader,
    private readonly files: MediaFiles,
    private readonly tripwire: CrossTenantTripwire,
    private readonly audit: AuditWriter,
  ) {}

  /** The last one recorded comes first. A child who moved brings the day along. */
  list(
    tenantId: string,
    access: Access,
    classroomId: string,
    filter: { readonly date?: string | undefined; readonly childId?: string | undefined },
    { after, take }: Keyset,
  ): Promise<EntryRead[]> {
    return this.prisma.unitOfWork(tenantId, async () => {
      const classroom = await this.prisma.client.classroom.findFirst({
        where: { id: classroomId },
        include: { branch: { select: { timezone: true } } },
      });
      if (!classroom) throw await this.tripwire.notFound('classrooms', classroomId);
      if (!access.coversClassroom(classroom))
        throw await this.tripwire.outOfScope('classrooms', classroomId);
      const entries = await this.prisma.client.activityEntry.findMany({
        where: {
          date: filter.date === undefined ? todayIn(classroom.branch.timezone) : dayOf(filter.date),
          deletedAt: null,
          child: this.children.staffScope(access),
          OR: [{ classroomId }, { child: { classroomId } }],
          ...(filter.childId !== undefined && { childId: filter.childId }),
          ...(after === null ? {} : { id: { lt: after } }),
        },
        include: WITH_CHILD,
        orderBy: { id: 'desc' },
        take,
      });
      return this.reader.read(access, entries);
    });
  }

  update(
    tenantId: string,
    access: Access,
    id: string,
    version: number,
    changes: { readonly payload?: unknown; readonly occurredAt?: Date | undefined },
  ): Promise<EntryRead> {
    return this.prisma.unitOfWork(tenantId, async () => {
      const before = await this.own(access, id);
      requireVersion(before, version);
      const { type } = before;
      const after =
        changes.payload === undefined && changes.occurredAt === undefined
          ? before
          : await this.write(before, {
              payload:
                changes.payload === undefined
                  ? (before.payload as unknown as ActivityPayload)
                  : checkedPayload(type, changes.payload),
              payloadVersion:
                changes.payload === undefined
                  ? before.payloadVersion
                  : ACTIVITY_PAYLOAD_VERSION[type],
              occurredAt: changes.occurredAt ?? before.occurredAt,
            });
      return (await this.reader.read(access, [after]))[0]!;
    });
  }

  private async write(
    before: EntryRow,
    {
      payloadVersion,
      ...next
    }: {
      readonly payload: ActivityPayload;
      readonly payloadVersion: number;
      readonly occurredAt: Date;
    },
  ): Promise<EntryRow> {
    const now = new Date();
    const timed = onOurClock(next.payload, next.occurredAt, clockOf(now, now), now);
    const { timezone } = await this.prisma.client.branch.findFirstOrThrow({
      where: { id: before.branchId },
      select: { timezone: true },
    });
    requireValid(
      todayIn(timezone, timed.occurredAt).getTime() === before.date.getTime()
        ? null
        : {
            pointer: pointerOfTime(timed.payload),
            code: 'other_day',
            message: 'must stay on the same day',
          },
    );
    const { count } = await this.prisma.client.activityEntry.updateMany({
      where: { id: before.id, version: before.version, deletedAt: null },
      data: {
        payload: timed.payload as Prisma.InputJsonObject,
        payloadVersion,
        occurredAt: timed.occurredAt,
        version: { increment: 1 },
      },
    });
    requireWritten(count);
    const after = await this.prisma.client.activityEntry.findFirstOrThrow({
      where: { id: before.id },
      include: WITH_CHILD,
    });
    await this.audited('ACTIVITY-UPDATED', before, after);
    return after;
  }

  /** The row stays for the audit. */
  remove(tenantId: string, access: Access, id: string): Promise<void> {
    return this.prisma.unitOfWork(tenantId, async () => {
      const before = await this.own(access, id);
      const { count } = await this.prisma.client.activityEntry.updateMany({
        where: { id, version: before.version, deletedAt: null },
        data: { deletedAt: new Date(), version: { increment: 1 } },
      });
      requireWritten(count);
      await this.files.discardOf(ACTIVITY_PHOTO, id);
      await this.audited('ACTIVITY-REMOVED', before, null);
    });
  }

  /** Inside a unit of work: the caller's own entry, with its child locked, while it may change. */
  async own(access: Access, id: string): Promise<EntryRow> {
    const { childId } = await this.find(access, id);
    await this.children.lock(access, childId);
    const entry = await this.find(access, id);
    if (entry.recordedBy !== access.userId) throw new AppError('SCOPE_DENIED');
    if (entry.type === 'MEDICATION_ADMIN')
      throw new AppError('STATE_TRANSITION_INVALID', { detail: 'A recorded dose never changes.' });
    await this.reports.requireOpen(childId, entry.date);
    return entry;
  }

  private async find(access: Access, id: string): Promise<EntryRow> {
    const entry = await this.prisma.client.activityEntry.findFirst({
      where: { id, deletedAt: null, child: this.children.staffScope(access) },
      include: WITH_CHILD,
    });
    if (entry) return entry;
    const exists = await this.prisma.client.activityEntry.count({ where: { id, deletedAt: null } });
    throw exists > 0
      ? await this.tripwire.outOfScope('activity_entries', id)
      : await this.tripwire.notFound('activity_entries', id);
  }

  /** The names of what changed. What was noted about the child stays out of the log. */
  private audited(action: string, before: EntryRow, after: EntryRow | null): Promise<void> {
    const trace = ({ payload, occurredAt, version, childId }: EntryRow) => ({
      payload: JSON.stringify(payload),
      occurred_at: occurredAt.toISOString(),
      version,
      child_id: childId,
    });
    return this.audit.write({
      action,
      entityType: 'activity_entries',
      entityId: before.id,
      branchId: before.branchId,
      before: trace(before),
      after: after && trace(after),
      recordValues: ['version', 'child_id'],
    });
  }
}
