/** What a classroom still has to do today: medication, and what is not logged (KF-S4-ACT-007). */
import { Injectable } from '@nestjs/common';

import type { MedicationAuthorization } from '../../../generated/prisma/client.ts';
import type { Access } from '../../../shared-kernel/auth/access.ts';
import { CrossTenantTripwire } from '../../../shared-kernel/auth/tripwire.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { todayIn } from '../../../shared-kernel/time/calendar.ts';
import { PresenceService } from '../../attendance/index.ts';
import { ChildAccess, type ChildRow } from '../../children/index.ts';
import { missingFrom, type ExpectedLog } from '../domain/coverage.ts';
import { placeInWindow } from '../domain/medication.ts';
import { DayReader } from './day-reader.ts';

export type DueState = 'UPCOMING' | 'DUE' | 'GIVEN' | 'MISSED';
export interface DueDose {
  readonly authorization: MedicationAuthorization;
  readonly child: ChildRow;
  readonly state: DueState;
  readonly givenAt: Date | null;
}
export interface CareDue {
  readonly date: Date;
  readonly medications: readonly DueDose[];
  readonly gaps: readonly { readonly child: ChildRow; readonly missing: readonly ExpectedLog[] }[];
}

@Injectable()
export class CareDueService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly children: ChildAccess,
    private readonly presence: PresenceService,
    private readonly days: DayReader,
    private readonly tripwire: CrossTenantTripwire,
  ) {}

  /** Only of the children who came. An approval that ended is not looked at any more. */
  of(tenantId: string, access: Access, classroomId: string): Promise<CareDue> {
    return this.prisma.unitOfWork(tenantId, async () => {
      const classroom = await this.prisma.client.classroom.findFirst({
        where: { id: classroomId },
        include: { branch: { select: { id: true, timezone: true } } },
      });
      if (!classroom) throw await this.tripwire.notFound('classrooms', classroomId);
      if (!access.coversClassroom(classroom))
        throw await this.tripwire.outOfScope('classrooms', classroomId);
      const { timezone } = classroom.branch;
      const now = new Date();
      const date = todayIn(timezone, now);
      const todayOf = await this.presence.today(classroom.branch, now);
      const seated = await this.children.findMany(access, { classroomId });
      const came = seated.filter(({ id }) => todayOf(id).state !== 'absent');
      const byId = new Map(came.map((child) => [child.id, child]));

      const authorizations = await this.prisma.client.medicationAuthorization.findMany({
        where: {
          childId: { in: [...byId.keys()] },
          status: 'APPROVED',
          deletedAt: null,
          startsAt: { lte: now },
          endsAt: { gte: now },
        },
        include: { administrations: { where: { givenOn: date }, select: { givenAt: true } } },
        orderBy: [{ windowStart: 'asc' }, { windowEnd: 'asc' }, { id: 'asc' }],
      });
      const place = { before: 'UPCOMING', inside: 'DUE', after: 'MISSED' } as const;
      const medications = authorizations
        .map((authorization): DueDose => {
          const givenAt = authorization.administrations[0]?.givenAt ?? null;
          const state = givenAt ? 'GIVEN' : place[placeInWindow(authorization, timezone, now)];
          return { authorization, child: byId.get(authorization.childId)!, state, givenAt };
        })
        // Who went home takes the rest of the day along.
        .filter(
          ({ child, state }) =>
            todayOf(child.id).state === 'present' || state === 'GIVEN' || state === 'MISSED',
        );

      const entriesOf = await this.days.entries(came.map(({ id }) => ({ childId: id, date })));
      const gaps = came
        .map((child) => ({
          child,
          missing: missingFrom(entriesOf({ childId: child.id, date }).map(({ type }) => type)),
        }))
        .filter(({ missing }) => missing.length > 0);
      return { date, medications, gaps };
    });
  }
}
