/** Flags and health of the platform (§2.17). */
import { Body, Controller, Delete, Get, Param, Patch, Put, Query } from '@nestjs/common';
import { OPERATIONS } from '@kf/contracts';

import { ApiContract, fromContract } from '../../../shared-kernel/auth/api-contract.decorator.ts';
import { IdParamPipe } from '../../../shared-kernel/http/id-param.pipe.ts';
import { PageQueryDto, Paginator } from '../../../shared-kernel/http/pagination.ts';
import { FlagAdmin } from '../application/flag-admin.service.ts';
import { HealthService } from '../application/health.service.ts';
import { FlagUpdateDto } from './tenant.dto.ts';
import { flagView, healthView } from './views.ts';

const scope = 'platform';

@Controller('platform')
export class OperationsController {
  constructor(
    private readonly flags: FlagAdmin,
    private readonly health: HealthService,
    private readonly paginator: Paginator,
  ) {}

  @Get('feature-flags')
  @ApiContract(fromContract(OPERATIONS, 'platformFlagList', { scope }))
  async list() {
    return { data: (await this.flags.list()).map(flagView) };
  }

  @Patch('feature-flags/:key')
  @ApiContract(fromContract(OPERATIONS, 'platformFlagUpdate', { scope }))
  async update(@Param('key') key: string, @Body() body: FlagUpdateDto) {
    return { data: flagView(await this.flags.set(key, null, body)) };
  }

  @Put('feature-flags/:key/overrides/:tenant_id')
  @ApiContract(fromContract(OPERATIONS, 'platformFlagOverrideSet', { scope }))
  async override(
    @Param('key') key: string,
    @Param('tenant_id', IdParamPipe) tenantId: string,
    @Body() body: FlagUpdateDto,
  ) {
    return { data: flagView(await this.flags.set(key, tenantId, body)) };
  }

  @Delete('feature-flags/:key/overrides/:tenant_id')
  @ApiContract(fromContract(OPERATIONS, 'platformFlagOverrideRemove', { scope }))
  async remove(@Param('key') key: string, @Param('tenant_id', IdParamPipe) tenantId: string) {
    return { data: flagView(await this.flags.removeOverride(key, tenantId)) };
  }

  @Get('health')
  @ApiContract(fromContract(OPERATIONS, 'platformHealthGet', { scope }))
  async state(@Query() query: PageQueryDto) {
    const [services, queues, tenants] = await Promise.all([
      this.health.services(),
      this.health.queueCounts(),
      this.paginator.page(
        'platform-health',
        query,
        (keyset) => this.health.tenants(keyset),
        healthView,
      ),
    ]);
    const data = { as_of: new Date().toISOString(), services, queues, tenants: tenants.data };
    return { data, meta: tenants.meta };
  }
}
