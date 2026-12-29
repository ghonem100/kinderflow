/** Exports of records and of the audit log (§2.13, §2.15). */
import { Body, Controller, Get, HttpCode, Post, Query, Req, Res } from '@nestjs/common';
import { OPERATIONS, type components } from '@kf/contracts';
import type { Request, Response } from 'express';

import { ApiContract, fromContract } from '../../../shared-kernel/auth/api-contract.decorator.ts';
import { accessOf, principalOf, tenantOf } from '../../../shared-kernel/auth/principal.ts';
import {
  fingerprintOf,
  Idempotency,
  idempotencyKeyOf,
} from '../../../shared-kernel/http/idempotency.ts';
import { PageQueryDto, Paginator } from '../../../shared-kernel/http/pagination.ts';
import { isoDay } from '../../../shared-kernel/time/calendar.ts';
import { ExportsService, type ExportAsk, type ExportRow } from '../application/exports.service.ts';
import { goneAt, kindsOf, shownStatus } from '../domain/exports.ts';
import { AuditExportRequestDto, ExportRequestDto } from './analytics.dto.ts';

type Schemas = components['schemas'];

const exportView =
  (callerId: string) =>
  (row: ExportRow): Schemas['DataExport'] => {
    const status = shownStatus(row, new Date());
    const isThere = status === 'ready' || status === 'expired';
    return {
      id: row.id,
      kind: row.kind as Schemas['ExportKind'],
      format: row.format as Schemas['ExportFormat'],
      from: isoDay(row.fromDay),
      to: isoDay(row.toDay),
      branch_id: row.branchId,
      status,
      rows: row.rowCount,
      requested_by: { id: row.requestedBy, name: row.requesterName },
      requested_at: row.createdAt.toISOString(),
      expires_at: isThere ? goneAt(row.createdAt).toISOString() : null,
      media_id: status === 'ready' && row.requestedBy === callerId ? row.mediaId : null,
    };
  };

@Controller()
export class ExportsController {
  constructor(
    private readonly exports: ExportsService,
    private readonly paginator: Paginator,
    private readonly idempotency: Idempotency,
  ) {}

  @Get('analytics/exports')
  @ApiContract(fromContract(OPERATIONS, 'analyticsExportList', { scope: 'branch' }))
  async list(@Req() req: Request, @Query() query: PageQueryDto) {
    const caller = principalOf(req);
    const { data, meta } = await this.paginator.page(
      'exports',
      query,
      (keyset) => this.exports.list(caller, keyset),
      exportView(caller.userId),
    );
    const kinds: Schemas['ExportKind'][] = [...kindsOf(caller.roles)];
    if (caller.permissions.has('audit:export')) kinds.push('audit_log');
    return { data, meta: { ...meta, allowed_kinds: kinds } };
  }

  @Post('analytics/exports')
  @HttpCode(202)
  @ApiContract(fromContract(OPERATIONS, 'analyticsExportCreate', { scope: 'branch' }))
  create(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() body: ExportRequestDto,
  ) {
    const { branch_id: branchId, format = 'csv', ...rest } = body;
    return this.ask(req, res, 'analyticsExportCreate', body, { ...rest, format, branchId });
  }

  @Post('audit-log/exports')
  @HttpCode(202)
  @ApiContract(fromContract(OPERATIONS, 'auditLogExportCreate', { scope: 'tenant' }))
  createOfLog(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() body: AuditExportRequestDto,
  ) {
    const { from, to, format = 'csv', entity_type: entityType, actor_id: actorId } = body;
    const ask = { kind: 'audit_log' as const, from, to, format, entityType, actorId };
    return this.ask(req, res, 'auditLogExportCreate', body, ask);
  }

  private ask(req: Request, res: Response, operation: string, body: object, ask: ExportAsk) {
    const callerId = principalOf(req).userId;
    const request = { operation, callerId, key: idempotencyKeyOf(req), body };
    return this.idempotency.run(request, res, async () => ({
      data: exportView(callerId)(
        await this.exports.request(tenantOf(req), accessOf(req), ask, fingerprintOf(request)),
      ),
    }));
  }
}
