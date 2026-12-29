/**
 * Records of a period as a file (KF-S7-ANLY-005; KF-S4-RPT-005; SEC-DATA-001). The request is
 * written down, the worker makes the file (`export-worker.ts`), and only the person who asked
 * can download it, through a link that expires.
 */
import { Injectable } from '@nestjs/common';
import type { ExportFormat, ExportKind } from '@kf/contracts';

import type { DataExport, Prisma } from '../../../generated/prisma/client.ts';
import { AuditWriter } from '../../../shared-kernel/audit/audit-writer.ts';
import type { Access } from '../../../shared-kernel/auth/access.ts';
import type { Principal } from '../../../shared-kernel/auth/principal.ts';
import { CrossTenantTripwire } from '../../../shared-kernel/auth/tripwire.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { requireValid } from '../../../shared-kernel/database/versioned.ts';
import { AppError } from '../../../shared-kernel/errors/app-error.ts';
import { TABLE_FILES } from '../../../shared-kernel/files/table.ts';
import type { Keyset } from '../../../shared-kernel/http/pagination.ts';
import { QueueRegistry } from '../../../shared-kernel/queue/queue.registry.ts';
import type { TenantJobData } from '../../../shared-kernel/tenancy/worker-tenancy.ts';
import { DAY_MS, dayOf } from '../../../shared-kernel/time/calendar.ts';
import { UserNames } from '../../iam/index.ts';
import { MadeFiles, MediaOwners } from '../../media/index.ts';
import { kindsOf, seesMoney, type AnyExportKind } from '../domain/exports.ts';
import { MAX_DAYS } from '../domain/range.ts';

export const EXPORTS_QUEUE = 'exports';
const FILE_OWNER = 'report_export';

export interface ExportJob extends TenantJobData {
  readonly exportId: string;
}
export interface ExportAsk {
  readonly kind: AnyExportKind;
  readonly format: ExportFormat;
  readonly from: string;
  /** Included. */
  readonly to: string;
  readonly branchId?: string | undefined;
  readonly entityType?: string | undefined;
  readonly actorId?: string | undefined;
}
export type ExportRow = DataExport & { readonly requesterName: string | null };
type Limits = Pick<Prisma.DataExportUncheckedCreateInput, 'branchIds' | 'withMoney'>;

@Injectable()
export class ExportsService {
  constructor(
    owners: MediaOwners,
    private readonly prisma: PrismaService,
    private readonly files: MadeFiles,
    private readonly queues: QueueRegistry,
    private readonly users: UserNames,
    private readonly tripwire: CrossTenantTripwire,
    private readonly audit: AuditWriter,
  ) {
    owners.register(FILE_OWNER, {
      create: 'analytics:export',
      read: 'analytics:export',
      mayAdd: () =>
        Promise.reject(
          new AppError('VALIDATION_FAILED', {
            errors: [
              { pointer: '/owner_type', code: 'not_allowed', message: 'nobody uploads an export' },
            ],
          }),
        ),
      // Its owner is the person who asked, who has to be somebody who may ask.
      sight: (access, { ownerId }) =>
        Promise.resolve(
          ownerId === access.userId ? { branchId: null, childIds: [], consented: true } : null,
        ),
      removed: () => Promise.resolve(),
    });
  }

  /** `requestKey` names the request: the same one gets the same export. */
  async request(
    tenantId: string,
    access: Access,
    ask: ExportAsk,
    requestKey: string,
  ): Promise<ExportRow> {
    const days = (dayOf(ask.to).getTime() - dayOf(ask.from).getTime()) / DAY_MS + 1;
    const wrong = (code: string, message: string) => ({ pointer: '/to', code, message });
    if (days < 1) requireValid(wrong('too_early', 'must not be before from'));
    if (days > MAX_DAYS) requireValid(wrong('too_late', `at most ${MAX_DAYS} days in all`));
    const row = await this.prisma.unitOfWork(tenantId, async () => {
      const limits = await this.limits(access, ask);
      const { row: file, isNew } = await this.files.announce({
        ownerType: FILE_OWNER,
        ownerId: access.userId,
        filename: `${ask.kind.replaceAll('_', '-')}_${ask.from}_${ask.to}.${ask.format}`,
        mime: TABLE_FILES[ask.format].mime,
        requestKey,
      });
      const db = this.prisma.client.dataExport;
      if (!isNew) return this.named(await db.findFirstOrThrow({ where: { mediaId: file.id } }));
      const made = await db.create({
        data: {
          tenantId,
          kind: ask.kind,
          format: ask.format,
          fromDay: dayOf(ask.from),
          toDay: dayOf(ask.to),
          branchId: ask.branchId ?? null,
          entityType: ask.entityType ?? null,
          actorId: ask.actorId ?? null,
          requestedBy: access.userId,
          mediaId: file.id,
          ...limits,
        },
      });
      const named = await this.named(made);
      const after = {
        state: 'requested',
        kind: ask.kind,
        format: ask.format,
        from: ask.from,
        to: ask.to,
      };
      await this.audit.write({
        action: 'SEC-DATA-001',
        entityType: 'data_exports',
        entityId: made.id,
        branchId: made.branchId,
        after,
        recordValues: Object.keys(after),
      });
      return named;
    });
    // One job for one file. A repeated request brings back a job that got lost.
    if (row.status === 'pending')
      await this.queues
        .queue<ExportJob>(EXPORTS_QUEUE)
        .add(row.kind, { tenantId, exportId: row.id }, { jobId: row.id, removeOnComplete: true });
    return row;
  }

  /** Newest first. The owner sees all of them, anyone else their own. */
  list({ tenantId, userId, roles }: Principal, { after, take }: Keyset): Promise<ExportRow[]> {
    return this.prisma.unitOfWork(tenantId!, async () => {
      const rows = await this.prisma.client.dataExport.findMany({
        where: {
          ...(after !== null && { id: { lt: after } }),
          ...(!roles.includes('OWNER') && { requestedBy: userId }),
        },
        orderBy: { id: 'desc' },
        take,
      });
      const names = await this.users.of(rows.map(({ requestedBy }) => requestedBy));
      return rows.map((row) => ({ ...row, requesterName: names.get(row.requestedBy) ?? null }));
    });
  }

  /** What the file may hold: the branches where a role of theirs allows this kind. */
  private async limits(access: Access, { kind, branchId }: ExportAsk): Promise<Limits> {
    // `audit:export` is the owner's, and they read the whole log.
    if (kind === 'audit_log') return { withMoney: true };
    const branches = await this.prisma.client.branch.findMany({ select: { id: true } });
    if (branchId !== undefined && !branches.some(({ id }) => id === branchId))
      throw await this.tripwire.notFound('branches', branchId);
    if (branchId !== undefined && !access.coversBranch(branchId))
      throw await this.tripwire.outOfScope('branches', branchId);
    const roles = (id: string) => access.rolesAt({ branchId: id });
    const open = branches
      .map(({ id }) => id)
      .filter((id) => kindsOf(roles(id)).has(kind as ExportKind));
    const wanted = branchId === undefined ? open : open.filter((id) => id === branchId);
    if (wanted.length === 0) {
      // A nursery without a branch has nothing to export, which is not a refusal.
      if (branches.length > 0 || !access.tenant) throw new AppError('SCOPE_DENIED');
      return { withMoney: seesMoney(roles('')) };
    }
    return {
      // Null is all of it, what belongs to no branch included.
      ...(wanted.length < branches.length && { branchIds: wanted }),
      withMoney: wanted.every((id) => seesMoney(roles(id))),
    };
  }

  private async named(row: DataExport): Promise<ExportRow> {
    const names = await this.users.of([row.requestedBy]);
    return { ...row, requesterName: names.get(row.requestedBy) ?? null };
  }
}
