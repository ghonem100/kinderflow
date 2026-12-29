/** Reading the audit log (KF-S1-AUDIT-002; API Contract §2.15). */
import { Injectable } from '@nestjs/common';

import type { AuditLog, Prisma } from '../../../generated/prisma/client.ts';
import { AuditWriter } from '../../../shared-kernel/audit/audit-writer.ts';
import type { Access } from '../../../shared-kernel/auth/access.ts';
import type { Principal } from '../../../shared-kernel/auth/principal.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import type { Keyset } from '../../../shared-kernel/http/pagination.ts';
import { UserNames } from '../../iam/index.ts';
import { FINANCIAL_ENTITIES, subsetOf, type AuditSubset } from '../domain/subsets.ts';

export interface AuditFilter {
  readonly entityType: string | undefined;
  readonly actorId: string | undefined;
  readonly action: string | undefined;
  readonly range: { readonly from: Date; readonly to: Date } | undefined;
}

/** `actorName` is null for platform staff, who are not users of this nursery. */
export type AuditRow = AuditLog & { readonly actorName: string | null };

@Injectable()
export class AuditLogService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly names: UserNames,
    private readonly audit: AuditWriter,
  ) {}

  list(
    caller: Principal,
    access: Access,
    { entityType, actorId, action, range }: AuditFilter,
    { after, take }: Keyset,
  ): Promise<AuditRow[]> {
    return this.prisma.unitOfWork(caller.tenantId!, async () => {
      const log = this.prisma.client.auditLog;
      // `chain_seq` is the order in which things happened; two entries can share a time.
      const last =
        after === null
          ? null
          : await log.findFirstOrThrow({ where: { id: after }, select: { chainSeq: true } });
      const rows = await log.findMany({
        where: {
          AND: [visible(subsetOf(caller.roles, access.branchIds))],
          ...(last && { chainSeq: { lt: last.chainSeq } }),
          ...(entityType !== undefined && { entityType }),
          ...(actorId !== undefined && { actorId }),
          ...(action !== undefined && { action }),
          ...(range && { occurredAt: { gte: range.from, lt: range.to } }),
        },
        orderBy: { chainSeq: 'desc' },
        take,
      });
      const names = await this.names.of(rows.flatMap((row) => row.actorId ?? []));
      // RBAC §6 lists the log itself among the things whose reading is recorded.
      await this.audit.write({
        action: 'AUDIT-LOG-READ',
        after: {
          entity_type: entityType,
          actor_id: actorId,
          action,
          from: range?.from.toISOString(),
          to: range?.to.toISOString(),
        },
        recordValues: ['entity_type', 'actor_id', 'action', 'from', 'to'],
      });
      return rows.map((row) => ({
        ...row,
        actorName: (row.actorId && names.get(row.actorId)) ?? null,
      }));
    });
  }
}

function visible({ all, financial, branchIds }: AuditSubset): Prisma.AuditLogWhereInput {
  if (all) return {};
  const money: Prisma.AuditLogWhereInput = {
    OR: [{ entityType: { in: [...FINANCIAL_ENTITIES] } }, { action: { startsWith: 'SEC-FIN-' } }],
  };
  // An empty OR matches nothing.
  return {
    OR: [
      ...(financial ? [money] : []),
      ...(branchIds.length > 0
        ? [
            {
              branchId: { in: [...branchIds] },
              AND: [notMoney],
            } satisfies Prisma.AuditLogWhereInput,
          ]
        : []),
    ],
  };
}

/** NOT IN is unknown for a NULL, and an entry about no table at all is not about money. */
const notMoney: Prisma.AuditLogWhereInput = {
  OR: [{ entityType: null }, { entityType: { notIn: [...FINANCIAL_ENTITIES] } }],
  NOT: { action: { startsWith: 'SEC-FIN-' } },
};
