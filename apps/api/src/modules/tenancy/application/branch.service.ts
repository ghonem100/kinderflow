/** Branches (KF-S1-TENANT-003). A branch outside the caller's scope does not exist for them. */
import { Injectable } from '@nestjs/common';
import type { BranchStatus } from '@kf/contracts';

import type { Branch, Prisma } from '../../../generated/prisma/client.ts';
import { AuditWriter } from '../../../shared-kernel/audit/audit-writer.ts';
import type { Access } from '../../../shared-kernel/auth/access.ts';
import { CrossTenantTripwire } from '../../../shared-kernel/auth/tripwire.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import {
  present,
  requireVersion,
  requireWritten,
} from '../../../shared-kernel/database/versioned.ts';
import { AppError } from '../../../shared-kernel/errors/app-error.ts';
import type { Keyset } from '../../../shared-kernel/http/pagination.ts';
import { lockBranch } from '../infrastructure/row-lock.ts';
import { toTimeColumn } from '../../../shared-kernel/time/calendar.ts';

export interface BranchFields {
  readonly name: { readonly ar: string; readonly en: string };
  readonly address?: string | null;
  readonly phone?: string | null;
  readonly location?: { readonly latitude: number; readonly longitude: number } | null;
  readonly timezone?: string;
  readonly closing_time: string;
  readonly late_pickup_grace_minutes?: number;
}

const RECORDED = ['status', 'timezone', 'latePickupGraceMinutes', 'version'];

/** The columns to write. Leaves out what the request left out. */
const columns = (fields: Partial<BranchFields>) =>
  present({
    nameAr: fields.name?.ar,
    nameEn: fields.name?.en,
    address: fields.address,
    phone: fields.phone,
    latitude: fields.location === null ? null : fields.location?.latitude,
    longitude: fields.location === null ? null : fields.location?.longitude,
    timezone: fields.timezone,
    closingTime: fields.closing_time === undefined ? undefined : toTimeColumn(fields.closing_time),
    latePickupGraceMinutes: fields.late_pickup_grace_minutes,
  });

@Injectable()
export class BranchService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditWriter,
    private readonly tripwire: CrossTenantTripwire,
  ) {}

  list(
    tenantId: string,
    access: Access,
    filter: { readonly status?: BranchStatus | undefined },
    { after, take }: Keyset,
  ): Promise<Branch[]> {
    return this.prisma.unitOfWork(tenantId, () =>
      this.prisma.client.branch.findMany({
        where: {
          AND: [
            after === null ? {} : { id: { gt: after } },
            access.tenant ? {} : { id: { in: [...access.branchIds] } },
          ],
          ...present({ status: filter.status }),
        },
        orderBy: { id: 'asc' },
        take,
      }),
    );
  }

  get(tenantId: string, access: Access, id: string): Promise<Branch> {
    return this.prisma.unitOfWork(tenantId, () => this.find(access, id));
  }

  create(tenantId: string, access: Access, fields: BranchFields): Promise<Branch> {
    access.requireTenant();
    return this.prisma.unitOfWork(tenantId, async () => {
      const timezone =
        fields.timezone ??
        (await this.prisma.client.tenantSettings.findFirstOrThrow({ select: { timezone: true } }))
          .timezone;
      const branch = await this.prisma.client.branch.create({
        data: {
          ...columns(fields),
          nameAr: fields.name.ar,
          nameEn: fields.name.en,
          closingTime: toTimeColumn(fields.closing_time),
          timezone,
          tenantId,
        },
      });
      // Domain §2.1: an organization needs a branch before it is active.
      const { count } = await this.prisma.client.organization.updateMany({
        where: { id: tenantId, status: 'PROVISIONING' },
        data: { status: 'ACTIVE', version: { increment: 1 } },
      });
      await this.audited('BRANCH-CREATED', null, branch);
      if (count > 0)
        await this.audit.write({
          action: 'TENANT-ACTIVATED',
          entityType: 'organizations',
          entityId: tenantId,
          before: { status: 'PROVISIONING' },
          after: { status: 'ACTIVE' },
          recordValues: ['status'],
        });
      return branch;
    });
  }

  update(
    tenantId: string,
    access: Access,
    id: string,
    version: number,
    changes: Partial<BranchFields>,
  ): Promise<Branch> {
    return this.prisma.unitOfWork(tenantId, async () => {
      const before = await this.find(access, id);
      if (before.status === 'ARCHIVED') throw new AppError('STATE_TRANSITION_INVALID');
      requireVersion(before, version);
      const data = columns(changes);
      if (Object.keys(data).length === 0) return before;
      return this.write('BRANCH-UPDATED', before, data);
    });
  }

  archive(tenantId: string, access: Access, id: string, version: number): Promise<Branch> {
    return this.prisma.unitOfWork(tenantId, async () => {
      await this.find(access, id);
      await lockBranch(id);
      const before = await this.find(access, id);
      if (before.status === 'ARCHIVED') return before;
      requireVersion(before, version);
      const open = await this.prisma.client.classroom.count({
        where: { branchId: id, status: { not: 'ARCHIVED' } },
      });
      const waiting = await this.prisma.client.child.count({
        where: { branchId: id, withdrawnOn: null, deletedAt: null },
      });
      if (open + waiting > 0) throw new AppError('BRANCH_NOT_EMPTY');
      return this.write('BRANCH-ARCHIVED', before, { status: 'ARCHIVED' });
    });
  }

  private async find(access: Access, id: string): Promise<Branch> {
    const branch = await this.prisma.client.branch.findFirst({ where: { id } });
    if (!branch || !access.coversBranch(branch.id))
      throw await this.tripwire.notFound('branches', id);
    return branch;
  }

  private async write(
    action: string,
    before: Branch,
    data: Prisma.BranchUncheckedUpdateManyInput,
  ): Promise<Branch> {
    const { id, version } = before;
    const { count } = await this.prisma.client.branch.updateMany({
      where: { id, version },
      data: { ...data, version: { increment: 1 } },
    });
    requireWritten(count);
    const after = await this.prisma.client.branch.findFirstOrThrow({ where: { id } });
    await this.audited(action, before, after);
    return after;
  }

  private audited(action: string, before: Branch | null, after: Branch): Promise<void> {
    return this.audit.write({
      action,
      entityType: 'branches',
      entityId: after.id,
      branchId: after.id,
      before: before && { ...before, updatedAt: null },
      after: { ...after, updatedAt: null },
      recordValues: RECORDED,
    });
  }
}
