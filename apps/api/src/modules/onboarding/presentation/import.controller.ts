import { Body, Controller, HttpCode, Param, Post, Req } from '@nestjs/common';
import { OPERATIONS } from '@kf/contracts';
import type { Request } from 'express';

import { ApiContract, fromContract } from '../../../shared-kernel/auth/api-contract.decorator.ts';
import { accessOf, tenantOf } from '../../../shared-kernel/auth/principal.ts';
import { IdParamPipe } from '../../../shared-kernel/http/id-param.pipe.ts';
import { ImportCheckService } from '../application/import-check.service.ts';
import { ImportService } from '../application/import.service.ts';
import { ChildImportDto, ImportCheckDto } from './import.dto.ts';

const bytesOf = ({ file }: ImportCheckDto): Buffer => Buffer.from(file, 'base64');

@Controller()
export class ImportController {
  constructor(
    private readonly imports: ImportService,
    private readonly checks: ImportCheckService,
  ) {}

  @Post('children/import')
  @HttpCode(200)
  @ApiContract(fromContract(OPERATIONS, 'childImport', { scope: 'tenant' }))
  async import(@Req() req: Request, @Body() body: ChildImportDto) {
    const access = accessOf(req);
    // It also makes fee plans, in every branch.
    access.requireTenant();
    const { confirm = false } = body;
    return { data: await this.imports.run(tenantOf(req), access, bytesOf(body), confirm) };
  }

  @Post('platform/tenants/:id/import-check')
  @HttpCode(200)
  @ApiContract(fromContract(OPERATIONS, 'platformTenantImportCheck', { scope: 'platform' }))
  async check(@Param('id', IdParamPipe) id: string, @Body() body: ImportCheckDto) {
    return { data: await this.checks.check(id, bytesOf(body)) };
  }
}
