import { Body, Controller, Get, Header, Patch, Req } from '@nestjs/common';
import { OPERATIONS } from '@kf/contracts';
import type { Request } from 'express';

import { ApiContract, fromContract } from '../../../shared-kernel/auth/api-contract.decorator.ts';
import { tenantOf } from '../../../shared-kernel/auth/principal.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { AppError } from '../../../shared-kernel/errors/app-error.ts';
import { versionOf } from '../../../shared-kernel/http/if-match.ts';
import { FeatureFlags } from '../application/feature-flags.service.ts';
import { OrganizationService } from '../application/organization.service.ts';
import { StorageQuota } from '../application/storage-quota.ts';
import { PlanService } from '../application/plan.service.ts';
import { OrganizationUpdateDto, SettingsUpdateDto } from './tenancy.dto.ts';
import { organizationView, settingsView, subscriptionView } from './views.ts';

const scope = 'tenant';

/** One organization, one set of settings and one plan per tenant, so no ids. */
@Controller()
export class OrganizationController {
  constructor(
    private readonly organizations: OrganizationService,
    private readonly plans: PlanService,
    private readonly storage: StorageQuota,
    private readonly flags: FeatureFlags,
    private readonly prisma: PrismaService,
  ) {}

  @Get('organization')
  @ApiContract(fromContract(OPERATIONS, 'organizationGet', { scope }))
  async organization(@Req() req: Request) {
    return { data: organizationView(await this.organizations.get(tenantOf(req))) };
  }

  @Patch('organization')
  @ApiContract(fromContract(OPERATIONS, 'organizationUpdate', { scope }))
  async updateOrganization(@Req() req: Request, @Body() body: OrganizationUpdateDto) {
    const row = await this.organizations.update(tenantOf(req), versionOf(req), body);
    return { data: organizationView(row) };
  }

  @Get('settings')
  @Header('Cache-Control', 'private, no-cache')
  @ApiContract(fromContract(OPERATIONS, 'settingsGet', { scope }))
  async settings(@Req() req: Request) {
    return { data: settingsView(await this.organizations.settings(tenantOf(req))) };
  }

  @Patch('settings')
  @ApiContract(fromContract(OPERATIONS, 'settingsUpdate', { scope }))
  async updateSettings(@Req() req: Request, @Body() body: SettingsUpdateDto) {
    const row = await this.organizations.updateSettings(tenantOf(req), versionOf(req), body);
    return { data: settingsView(row) };
  }

  @Get('subscription')
  @ApiContract(fromContract(OPERATIONS, 'subscriptionGet', { scope }))
  async subscription(@Req() req: Request) {
    return this.prisma.unitOfWork(tenantOf(req), async () => {
      const active = await this.plans.active();
      if (!active) throw new AppError('RESOURCE_NOT_FOUND');
      const children = await this.plans.childrenInUse();
      const storage_bytes = await this.storage.inUse();
      return { data: subscriptionView(active, { children, storage_bytes }) };
    });
  }

  @Get('feature-flags')
  @ApiContract(fromContract(OPERATIONS, 'featureFlagsGet', { scope }))
  async featureFlags(@Req() req: Request) {
    return { data: await this.flags.all(tenantOf(req)) };
  }
}
