import { Body, Controller, Get, Param, Post, Query, Req, Res } from '@nestjs/common';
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
import type { Tenant } from '../../tenancy/index.ts';
import { TenantService } from '../application/tenant.service.ts';
import { TenantCreateDto, TenantListQueryDto } from './tenant.dto.ts';

type Schemas = components['schemas'];

const scope = 'platform';

const tenantView = (row: Tenant): Schemas['PlatformTenant'] => ({
  id: row.id,
  slug: row.slug,
  name: { ar: row.nameAr, en: row.nameEn },
  status: row.status,
  contact_email: row.contactEmail,
  contact_phone: row.contactPhone,
  version: row.version,
  created_at: row.createdAt.toISOString(),
  updated_at: row.updatedAt.toISOString(),
});

@Controller('platform/tenants')
export class TenantController {
  constructor(
    private readonly tenants: TenantService,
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
    return { data: tenantView(await this.tenants.get(id)) };
  }
}
