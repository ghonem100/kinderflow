import { Body, Controller, Get, HttpCode, Param, Post, Query, Req, Res } from '@nestjs/common';
import { OPERATIONS, type components } from '@kf/contracts';
import type { Request, Response } from 'express';

import { ApiContract, fromContract } from '../../../shared-kernel/auth/api-contract.decorator.ts';
import { principalOf } from '../../../shared-kernel/auth/principal.ts';
import {
  fingerprintOf,
  Idempotency,
  idempotencyKeyOf,
} from '../../../shared-kernel/http/idempotency.ts';
import { IdParamPipe } from '../../../shared-kernel/http/id-param.pipe.ts';
import { Paginator } from '../../../shared-kernel/http/pagination.ts';
import { versionOf } from '../../../shared-kernel/http/if-match.ts';
import { LifecycleService } from '../application/lifecycle.service.ts';
import { TenantService } from '../application/tenant.service.ts';
import {
  TenantCreateDto,
  TenantDeletionDto,
  TenantListQueryDto,
  TenantReactivateDto,
  TenantSuspendDto,
} from './tenant.dto.ts';
import { detailView, setupView, tenantView } from './views.ts';

type Schemas = components['schemas'];

const scope = 'platform';

@Controller('platform/tenants')
export class TenantController {
  constructor(
    private readonly tenants: TenantService,
    private readonly lifecycle: LifecycleService,
    private readonly paginator: Paginator,
    private readonly idempotency: Idempotency,
  ) {}

  @Get()
  @ApiContract(fromContract(OPERATIONS, 'platformTenantList', { scope }))
  list(@Query() query: TenantListQueryDto) {
    return this.paginator.page(
      'platform-tenant',
      query,
      (keyset) => this.tenants.list(query['filter[status]'], keyset),
      tenantView,
    );
  }

  @Post()
  @ApiContract(fromContract(OPERATIONS, 'platformTenantCreate', { scope }))
  create(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() body: TenantCreateDto,
  ): Promise<{ data: Schemas['PlatformTenantProvisioned'] }> {
    const request = {
      operation: 'platformTenantCreate',
      callerId: principalOf(req).userId,
      key: idempotencyKeyOf(req),
      body,
    };
    return this.idempotency.run(request, res, async () => {
      const { tenant, owner } = await this.tenants.provision(fingerprintOf(request), body);
      return {
        data: {
          tenant: tenantView(tenant),
          plan: body.plan,
          owner: {
            user_id: owner.userId,
            email: owner.email,
            invitation_expires_at: owner.expiresAt.toISOString(),
          },
        },
      };
    });
  }

  @Get(':id')
  @ApiContract(fromContract(OPERATIONS, 'platformTenantGet', { scope }))
  async get(@Param('id', IdParamPipe) id: string) {
    return { data: detailView(await this.lifecycle.get(id)) };
  }

  @Get(':id/setup')
  @ApiContract(fromContract(OPERATIONS, 'platformTenantSetupGet', { scope }))
  async setup(@Param('id', IdParamPipe) id: string) {
    return { data: setupView(await this.lifecycle.get(id)) };
  }

  @Post(':id/suspend')
  @HttpCode(200)
  @ApiContract(fromContract(OPERATIONS, 'platformTenantSuspend', { scope }))
  async suspend(
    @Req() req: Request,
    @Param('id', IdParamPipe) id: string,
    @Body() body: TenantSuspendDto,
  ) {
    return { data: detailView(await this.lifecycle.suspend(id, versionOf(req), body)) };
  }

  @Post(':id/reactivate')
  @HttpCode(200)
  @ApiContract(fromContract(OPERATIONS, 'platformTenantReactivate', { scope }))
  async reactivate(
    @Req() req: Request,
    @Param('id', IdParamPipe) id: string,
    @Body() body: TenantReactivateDto,
  ) {
    return { data: detailView(await this.lifecycle.reactivate(id, versionOf(req), body.reason)) };
  }

  @Post(':id/request-deletion')
  @HttpCode(200)
  @ApiContract(fromContract(OPERATIONS, 'platformTenantRequestDeletion', { scope }))
  async requestDeletion(
    @Req() req: Request,
    @Param('id', IdParamPipe) id: string,
    @Body() body: TenantDeletionDto,
  ) {
    return { data: detailView(await this.lifecycle.requestDeletion(id, versionOf(req), body)) };
  }
}
