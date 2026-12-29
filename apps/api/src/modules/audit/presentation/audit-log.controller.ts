import { Controller, Get, Query, Req } from '@nestjs/common';
import { OPERATIONS, type components } from '@kf/contracts';
import type { Request } from 'express';

import { ApiContract, fromContract } from '../../../shared-kernel/auth/api-contract.decorator.ts';
import { accessOf, principalOf } from '../../../shared-kernel/auth/principal.ts';
import { AppError } from '../../../shared-kernel/errors/app-error.ts';
import { Paginator } from '../../../shared-kernel/http/pagination.ts';
import {
  AuditLogService,
  type AuditFilter,
  type AuditRow,
} from '../application/audit-log.service.ts';
import { AuditLogQueryDto } from './audit-log.dto.ts';

type Schemas = components['schemas'];

const entryView = (row: AuditRow): Schemas['AuditEntry'] => ({
  id: row.id,
  occurred_at: row.occurredAt.toISOString(),
  action: row.action,
  actor: row.actorId === null ? null : { id: row.actorId, display_name: row.actorName },
  entity_type: row.entityType,
  entity_id: row.entityId,
  branch_id: row.branchId,
  // Written by `buildAuditDiff` and by nothing else.
  changes: row.diff as Schemas['AuditEntry']['changes'],
  ip: row.ip,
  trace_id: row.traceId,
  break_glass_id: row.breakGlassId,
});

/** The pattern lets through dates that do not exist, and a range can be backwards. */
function rangeOf(text: string | undefined): AuditFilter['range'] {
  if (text === undefined) return undefined;
  const [from, to] = text.split('/').map((part) => new Date(part)) as [Date, Date];
  if (!(from < to))
    throw new AppError('VALIDATION_FAILED', {
      errors: [
        {
          pointer: '/filter[range]',
          code: 'range',
          message: 'must be two real times, the earlier one first',
        },
      ],
    });
  return { from, to };
}

@Controller('audit-log')
export class AuditLogController {
  constructor(
    private readonly log: AuditLogService,
    private readonly paginator: Paginator,
  ) {}

  @Get()
  @ApiContract(fromContract(OPERATIONS, 'auditLogList', { scope: 'branch' }))
  list(@Req() req: Request, @Query() query: AuditLogQueryDto) {
    const filter = {
      entityType: query['filter[entity_type]'],
      actorId: query['filter[actor_id]'],
      action: query['filter[action]'],
      range: rangeOf(query['filter[range]']),
    };
    return this.paginator.page(
      'audit-log',
      query,
      (keyset) => this.log.list(principalOf(req), accessOf(req), filter, keyset),
      entryView,
    );
  }
}
