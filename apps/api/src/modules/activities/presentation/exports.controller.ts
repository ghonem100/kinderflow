import { Body, Controller, HttpCode, Post, Req, Res } from '@nestjs/common';
import { OPERATIONS } from '@kf/contracts';
import { IsIn, IsUUID } from 'class-validator';
import type { Request, Response } from 'express';

import { ApiContract, fromContract } from '../../../shared-kernel/auth/api-contract.decorator.ts';
import { accessOf, principalOf, tenantOf } from '../../../shared-kernel/auth/principal.ts';
import {
  fingerprintOf,
  Idempotency,
  idempotencyKeyOf,
} from '../../../shared-kernel/http/idempotency.ts';
import { IfPresent, IsDay } from '../../../shared-kernel/http/validators.ts';
import { fileView } from '../../media/index.ts';
import { ReportExports } from '../application/report-exports.ts';

export class ExportRequestDto {
  /** The other kinds and formats of the contract come with KF-S7-ANLY-005. */
  @IsIn(['daily_reports'])
  readonly kind!: 'daily_reports';

  @IfPresent()
  @IsIn(['csv'])
  readonly format?: 'csv';

  @IsDay()
  readonly from!: string;

  @IsDay()
  readonly to!: string;

  @IfPresent()
  @IsUUID()
  readonly branch_id?: string;
}

/** Sprint 7 adds the other kinds, and moves it to Analytics with them. */
@Controller('analytics/exports')
export class ExportsController {
  constructor(
    private readonly exports: ReportExports,
    private readonly idempotency: Idempotency,
  ) {}

  @Post()
  @HttpCode(202)
  @ApiContract(fromContract(OPERATIONS, 'analyticsExportCreate', { scope: 'tenant' }))
  create(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() body: ExportRequestDto,
  ) {
    const request = {
      operation: 'analyticsExportCreate',
      callerId: principalOf(req).userId,
      key: idempotencyKeyOf(req),
      body,
    };
    const filter = { from: body.from, to: body.to, branch_id: body.branch_id ?? null };
    return this.idempotency.run(request, res, async () => ({
      data: fileView(
        await this.exports.request(tenantOf(req), accessOf(req), filter, fingerprintOf(request)),
      ),
    }));
  }
}
