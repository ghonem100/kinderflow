/** What a family allows the nursery to give (KF-S4-ACT-005). Nothing before a manager approves. */
import { Injectable } from '@nestjs/common';
import type { MedicationAuthorizationStatus } from '@kf/contracts';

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
import { todayIn, toTimeColumn } from '../../../shared-kernel/time/calendar.ts';
import { ChildAccess, IN_CARE, type ChildRow } from '../../children/index.ts';
import { checkDays, daysToInstants, type Days } from '../domain/medication.ts';

export const WITH_BRANCH = {
  child: {
    select: {
      id: true,
      nameAr: true,
      nameEn: true,
      branchId: true,
      branch: { select: { timezone: true } },
    },
  },
} satisfies Prisma.MedicationAuthorizationInclude;
export type AuthorizationRow = Prisma.MedicationAuthorizationGetPayload<{
  include: typeof WITH_BRANCH;
}>;

export interface AuthorizationFields extends Days {
  readonly medication_name: string;
  readonly dose: string;
  readonly route: string;
  readonly instructions?: string | null;
  readonly signature: { readonly signed_name: string; readonly guardian_id?: string };
}

/** How the signature came to us: in the guardian's account, or on a paper that staff hold. */
const PAPER = 'paper:';
export const isOnPaper = ({ signatureRef }: Pick<AuthorizationRow, 'signatureRef'>): boolean =>
  signatureRef.startsWith(PAPER);

@Injectable()
export class AuthorizationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly children: ChildAccess,
    private readonly tripwire: CrossTenantTripwire,
    private readonly audit: AuditWriter,
  ) {}

  /** Of the children in care whom the caller reaches. */
  list(
    tenantId: string,
    access: Access,
    filter: {
      readonly status?: MedicationAuthorizationStatus | undefined;
      readonly branchId?: string | undefined;
    },
    { after, take }: Keyset,
  ): Promise<AuthorizationRow[]> {
    return this.prisma.unitOfWork(tenantId, () =>
      this.prisma.client.medicationAuthorization.findMany({
        where: {
          deletedAt: null,
          child: {
            AND: [
              this.children.scope(access),
              { status: { in: [...IN_CARE] } },
              ...(filter.branchId === undefined ? [] : [{ branchId: filter.branchId }]),
            ],
          },
          ...(filter.status !== undefined && { status: filter.status }),
          ...(after === null ? {} : { id: { gt: after } }),
        },
        include: WITH_BRANCH,
        orderBy: { id: 'asc' },
        take,
      }),
    );
  }

  listOf(tenantId: string, access: Access, childId: string): Promise<AuthorizationRow[]> {
    return this.prisma.unitOfWork(tenantId, async () => {
      await this.children.find(access, childId);
      return this.prisma.client.medicationAuthorization.findMany({
        where: { childId, deletedAt: null },
        include: WITH_BRANCH,
        orderBy: { id: 'desc' },
      });
    });
  }

  create(
    tenantId: string,
    access: Access,
    childId: string,
    fields: AuthorizationFields,
  ): Promise<AuthorizationRow> {
    return this.prisma.unitOfWork(tenantId, async () => {
      const child = await this.children.hold(access, childId);
      const { timezone } = await this.prisma.client.branch.findFirstOrThrow({
        where: { id: child.branchId },
        select: { timezone: true },
      });
      requireValid(checkDays(fields, todayIn(timezone)));
      const row = await this.prisma.client.medicationAuthorization.create({
        data: {
          tenantId,
          childId,
          medicationName: fields.medication_name,
          dosage: fields.dose,
          route: fields.route,
          instructions: fields.instructions ?? null,
          windowStart: toTimeColumn(fields.window_start),
          windowEnd: toTimeColumn(fields.window_end),
          ...daysToInstants(fields.valid_from, fields.valid_until, timezone),
          ...(await this.signature(access, child, fields.signature)),
        },
        include: WITH_BRANCH,
      });
      await this.audited('MED-AUTH-CREATED', row);
      return row;
    });
  }

  /** So that nobody approves something other than what they read, it takes the version. */
  approve(
    tenantId: string,
    access: Access,
    childId: string,
    id: string,
    version: number,
  ): Promise<AuthorizationRow> {
    return this.prisma.unitOfWork(tenantId, async () => {
      const before = await this.hold(access, childId, id);
      if (before.status === 'APPROVED') return before;
      if (before.status !== 'PENDING') throw new AppError('STATE_TRANSITION_INVALID');
      requireVersion(before, version);
      const row = await this.write(before, {
        status: 'APPROVED',
        approvedAt: new Date(),
        approvedBy: access.userId,
      });
      await this.audited('MED-AUTH-APPROVED', row);
      return row;
    });
  }

  /** Always possible and at once: a family that changes its mind waits for nobody. */
  revoke(
    tenantId: string,
    access: Access,
    childId: string,
    id: string,
    reason: string,
  ): Promise<AuthorizationRow> {
    return this.prisma.unitOfWork(tenantId, async () => {
      const before = await this.hold(access, childId, id);
      if (before.status === 'REVOKED') return before;
      const row = await this.write(before, {
        status: 'REVOKED',
        revokedAt: new Date(),
        revokedBy: access.userId,
        revokeReason: reason,
      });
      await this.audited('MED-AUTH-REVOKED', row);
      return row;
    });
  }

  /** With the child locked, so that no dose is given while this changes. */
  private async hold(access: Access, childId: string, id: string): Promise<AuthorizationRow> {
    await this.children.lock(access, childId);
    const row = await this.prisma.client.medicationAuthorization.findFirst({
      where: { id, childId, deletedAt: null },
      include: WITH_BRANCH,
    });
    if (!row) throw await this.tripwire.notFound('medication_authorizations', id);
    return row;
  }

  private async write(
    { id, version }: AuthorizationRow,
    data: Prisma.MedicationAuthorizationUncheckedUpdateManyInput,
  ): Promise<AuthorizationRow> {
    const { count } = await this.prisma.client.medicationAuthorization.updateMany({
      where: { id, version },
      data: { ...data, version: { increment: 1 } },
    });
    requireWritten(count);
    return this.prisma.client.medicationAuthorization.findFirstOrThrow({
      where: { id },
      include: WITH_BRANCH,
    });
  }

  /** Parents sign for themselves. Staff say whose paper they hold. */
  private async signature(
    access: Access,
    child: ChildRow,
    { signed_name: signedName, guardian_id: named }: AuthorizationFields['signature'],
  ) {
    const pointer = '/signature/guardian_id';
    const own = child.guardians[0]?.guardianId;
    if (access.rolesAt(child).size === 0 && own !== undefined) {
      if (named !== undefined)
        requireValid({ pointer, code: 'not_allowed', message: 'you sign for yourself' });
      return { signedBy: own, signedName, signatureRef: `account:${access.userId}` };
    }
    if (named === undefined)
      throw new AppError('VALIDATION_FAILED', {
        errors: [{ pointer, code: 'required', message: 'say which guardian signed' }],
      });
    const link = await this.prisma.client.childGuardian.findFirst({
      where: { childId: child.id, guardianId: named, guardian: { deletedAt: null } },
      select: { guardianId: true },
    });
    if (!link)
      requireValid({ pointer, code: 'unknown', message: 'must be a guardian of this child' });
    return { signedBy: named, signedName, signatureRef: `${PAPER}${access.userId}` };
  }

  /** Medical, so the log holds no values, only that it happened and to which record. */
  private audited(action: string, row: AuthorizationRow): Promise<void> {
    return this.audit.write({
      action,
      entityType: 'medication_authorizations',
      entityId: row.id,
      branchId: row.child.branchId,
      after: { status: row.status, version: row.version },
    });
  }
}
