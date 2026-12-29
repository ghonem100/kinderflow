/** Full exports of a nursery (§2.17). */
import { Body, Controller, Get, HttpCode, Param, Post, Query, Req, Res } from '@nestjs/common';
import { OPERATIONS, type components } from '@kf/contracts';
import type { Request, Response } from 'express';

import type { TenantArchive } from '../../../generated/prisma/client.ts';
import { ApiContract, fromContract } from '../../../shared-kernel/auth/api-contract.decorator.ts';
import { principalOf } from '../../../shared-kernel/auth/principal.ts';
import {
  fingerprintOf,
  Idempotency,
  idempotencyKeyOf,
} from '../../../shared-kernel/http/idempotency.ts';
import { IdParamPipe } from '../../../shared-kernel/http/id-param.pipe.ts';
import { PageQueryDto, Paginator } from '../../../shared-kernel/http/pagination.ts';
import { ArchivesService } from '../application/archives.service.ts';
import { TenantExportDto } from './tenant.dto.ts';

type View = components['schemas']['TenantExport'];
const scope = 'platform';

const archiveView = (row: TenantArchive): View => ({
  id: row.id,
  tenant_id: row.tenantId,
  // The sweep comes once an hour.
  status:
    row.status === 'ready' && row.expiresAt! <= new Date()
      ? 'expired'
      : (row.status as View['status']),
  reason: row.reason,
  requested_at: row.requestedAt.toISOString(),
  finished_at: row.finishedAt?.toISOString() ?? null,
  expires_at: row.expiresAt?.toISOString() ?? null,
  size_bytes: row.sizeBytes === null ? null : Number(row.sizeBytes),
  checksum: row.checksum,
});

@Controller('platform/tenants/:id/exports')
export class TenantArchiveController {
  constructor(
    private readonly archives: ArchivesService,
    private readonly paginator: Paginator,
    private readonly idempotency: Idempotency,
  ) {}

  @Get()
  @ApiContract(fromContract(OPERATIONS, 'platformTenantExportList', { scope }))
  list(@Param('id', IdParamPipe) id: string, @Query() query: PageQueryDto) {
    return this.paginator.page(
      'tenant-archives',
      query,
      (keyset) => this.archives.list(id, keyset),
      archiveView,
    );
  }

  @Post()
  @HttpCode(202)
  @ApiContract(fromContract(OPERATIONS, 'platformTenantExportCreate', { scope }))
  create(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param('id', IdParamPipe) id: string,
    @Body() body: TenantExportDto,
  ) {
    const callerId = principalOf(req).userId;
    const { reason } = body;
    const operation = 'platformTenantExportCreate';
    const request = { operation, callerId, key: idempotencyKeyOf(req), body: { id, reason } };
    return this.idempotency.run(request, res, async () => ({
      data: archiveView(
        await this.archives.request(id, { staffId: callerId, reason }, fingerprintOf(request)),
      ),
    }));
  }
}

@Controller('platform/tenant-exports')
export class ArchiveController {
  constructor(private readonly archives: ArchivesService) {}

  @Post(':id/download')
  @HttpCode(200)
  @ApiContract(fromContract(OPERATIONS, 'platformTenantExportDownload', { scope }))
  async download(@Req() req: Request, @Param('id', IdParamPipe) id: string) {
    const link = await this.archives.download(principalOf(req).userId, id);
    return { data: { url: link.url, expires_at: link.expiresAt.toISOString(), key: link.key } };
  }
}
