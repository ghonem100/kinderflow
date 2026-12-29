/** Doses that were given (KF-S4-ACT-006). Recorded once and for good. */
import { Injectable } from '@nestjs/common';
import { ACTIVITY_PAYLOAD_VERSION, type ActivityPayload } from '@kf/contracts';

import type { Prisma } from '../../../generated/prisma/client.ts';
import { AuditWriter } from '../../../shared-kernel/audit/audit-writer.ts';
import type { Access } from '../../../shared-kernel/auth/access.ts';
import { CrossTenantTripwire } from '../../../shared-kernel/auth/tripwire.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { AppError } from '../../../shared-kernel/errors/app-error.ts';
import type { Keyset } from '../../../shared-kernel/http/pagination.ts';
import { Outbox } from '../../../shared-kernel/outbox/outbox.ts';
import { todayIn } from '../../../shared-kernel/time/calendar.ts';
import { ChildAccess, type ChildRow } from '../../children/index.ts';
import { UserNames } from '../../iam/index.ts';
import { refusalOf } from '../domain/medication.ts';
import { ReportDays } from './report-days.ts';

const WITH_MEDICATION = {
  authorization: { select: { childId: true, medicationName: true, route: true } },
} satisfies Prisma.MedicationAdministrationInclude;
type DoseRow = Prisma.MedicationAdministrationGetPayload<{ include: typeof WITH_MEDICATION }>;
export interface DoseRead {
  readonly id: string;
  readonly dose: DoseRow;
  readonly giverName: string;
}
export interface NewDose {
  readonly clientEventId: string;
  readonly authorizationId: string;
  readonly note: string | null;
}

@Injectable()
export class DosesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly children: ChildAccess,
    private readonly reports: ReportDays,
    private readonly users: UserNames,
    private readonly outbox: Outbox,
    private readonly tripwire: CrossTenantTripwire,
    private readonly audit: AuditWriter,
  ) {}

  /** The server's clock says when, and the authorization what. */
  give(tenantId: string, access: Access, dose: NewDose): Promise<DoseRead> {
    return this.prisma.unitOfWork(tenantId, async () => {
      const { childId } = await this.permit(access, dose.authorizationId);
      await this.children.lock(access, childId);
      const row = (await this.earlier(dose)) ?? (await this.record(access, childId, dose));
      return (await this.read([row]))[0]!;
    });
  }

  /** Newest first. */
  list(
    tenantId: string,
    access: Access,
    childId: string,
    { after, take }: Keyset,
  ): Promise<DoseRead[]> {
    return this.prisma.unitOfWork(tenantId, async () => {
      await this.children.find(access, childId);
      return this.read(
        await this.prisma.client.medicationAdministration.findMany({
          where: {
            authorization: { childId },
            ...(after === null ? {} : { id: { lt: after } }),
          },
          include: WITH_MEDICATION,
          orderBy: { id: 'desc' },
          take,
        }),
      );
    });
  }

  /** Inside a unit of work: the doses of these days, oldest first, for the family feed. */
  async on(childId: string, days: readonly Date[]): Promise<(day: Date) => DoseRead[]> {
    const doses = await this.read(
      await this.prisma.client.medicationAdministration.findMany({
        where: { authorization: { childId }, givenOn: { in: [...days] } },
        include: WITH_MEDICATION,
        orderBy: { id: 'asc' },
      }),
    );
    return (day) => doses.filter(({ dose }) => dose.givenOn.getTime() === day.getTime());
  }

  private async record(access: Access, childId: string, dose: NewDose): Promise<DoseRow> {
    const child = await this.children.hold(access, childId);
    // Read again now that nobody can withdraw it or give the dose at the same time.
    const permit = await this.permit(access, dose.authorizationId);
    const { timezone } = await this.prisma.client.branch.findFirstOrThrow({
      where: { id: child.branchId },
      select: { timezone: true },
    });
    const now = new Date();
    const givenOn = todayIn(timezone, now);
    const given = await this.prisma.client.medicationAdministration.count({
      where: { authorizationId: permit.id, givenOn },
    });
    const refusal = refusalOf(permit, { timezone, now, givenToday: given > 0 });
    if (refusal)
      throw new AppError('MED_AUTH_INVALID', { detail: refusal.message, errors: [refusal] });
    const row = await this.prisma.client.medicationAdministration.create({
      data: {
        tenantId: child.tenantId,
        authorizationId: permit.id,
        givenAt: now,
        givenOn,
        dose: permit.dosage,
        givenBy: access.userId,
        note: dose.note,
        clientEventId: dose.clientEventId,
      },
      include: WITH_MEDICATION,
    });
    await this.logged(child, row);
    await this.outbox.publish('MedicationAdministered', {
      child_id: childId,
      branch_id: child.branchId,
      authorization_id: permit.id,
      administration_id: row.id,
      occurred_at: now.toISOString(),
    });
    await this.audit.write({
      action: 'MED-ADMINISTERED',
      entityType: 'medication_administrations',
      entityId: row.id,
      branchId: child.branchId,
      after: { child_id: childId, authorization_id: permit.id },
    });
    return row;
  }

  /** It is part of the day of the child (DISC-019), also when the report is approved. */
  private async logged(child: ChildRow, row: DoseRow): Promise<void> {
    const { id: childId, tenantId, branchId, classroomId } = child;
    if (classroomId === null) return;
    await this.reports.open(child, classroomId, row.givenOn);
    const payload: ActivityPayload<'MEDICATION_ADMIN'> = {
      administration_id: row.id,
      medication_name: row.authorization.medicationName,
      dose: row.dose,
      route: row.authorization.route,
    };
    await this.prisma.client.activityEntry.create({
      data: {
        tenantId,
        childId,
        branchId,
        classroomId,
        date: row.givenOn,
        type: 'MEDICATION_ADMIN',
        payload,
        payloadVersion: ACTIVITY_PAYLOAD_VERSION.MEDICATION_ADMIN,
        occurredAt: row.givenAt,
        deviceRecordedAt: row.givenAt,
        // Ours, so that it cannot meet one that a device made.
        clientEventId: row.id,
        recordedBy: row.givenBy,
      },
    });
  }

  private async earlier({ clientEventId, authorizationId }: NewDose): Promise<DoseRow | null> {
    const row = await this.prisma.client.medicationAdministration.findFirst({
      where: { clientEventId },
      include: WITH_MEDICATION,
    });
    if (row && row.authorizationId !== authorizationId)
      throw new AppError('DUPLICATE_RESOURCE', {
        detail: 'This client_event_id was used for a different dose.',
      });
    return row;
  }

  private async permit(access: Access, id: string) {
    const row = await this.prisma.client.medicationAuthorization.findFirst({
      where: { id, deletedAt: null, child: this.children.staffScope(access) },
    });
    if (row) return row;
    const exists = await this.prisma.client.medicationAuthorization.count({ where: { id } });
    throw exists > 0
      ? await this.tripwire.outOfScope('medication_authorizations', id)
      : await this.tripwire.notFound('medication_authorizations', id);
  }

  private async read(rows: readonly DoseRow[]): Promise<DoseRead[]> {
    const names = await this.users.of(rows.map(({ givenBy }) => givenBy));
    return rows.map((dose) => ({
      id: dose.id,
      dose,
      giverName: names.get(dose.givenBy) ?? '',
    }));
  }
}
