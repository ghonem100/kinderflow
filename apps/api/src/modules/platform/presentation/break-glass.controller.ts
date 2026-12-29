/** Break-glass: asking for access to a nursery (§2.17), and the owner's view of it (§2.15). */
import { Body, Controller, Get, HttpCode, Param, Post, Query, Req, Res } from '@nestjs/common';
import { OPERATIONS } from '@kf/contracts';
import type { Request, Response } from 'express';

import { ApiContract, fromContract } from '../../../shared-kernel/auth/api-contract.decorator.ts';
import { principalOf, tenantOf } from '../../../shared-kernel/auth/principal.ts';
import { Idempotency, idempotencyKeyOf } from '../../../shared-kernel/http/idempotency.ts';
import { IdParamPipe } from '../../../shared-kernel/http/id-param.pipe.ts';
import { PageQueryDto, Paginator } from '../../../shared-kernel/http/pagination.ts';
import { BreakGlassService, requireOwner } from '../application/break-glass.service.ts';
import { BreakGlassListQueryDto, BreakGlassRequestDto } from './tenant.dto.ts';
import { grantView, ownGrantView } from './views.ts';

const scope = 'platform';
const clock = () => ({ server_time: new Date().toISOString() });

@Controller('platform/break-glass')
export class BreakGlassController {
  constructor(
    private readonly grants: BreakGlassService,
    private readonly paginator: Paginator,
    private readonly idempotency: Idempotency,
  ) {}

  @Get()
  @ApiContract(fromContract(OPERATIONS, 'platformBreakGlassList', { scope }))
  async list(@Req() req: Request, @Query() query: BreakGlassListQueryDto) {
    const filter = { tenantId: query['filter[tenant_id]'], status: query['filter[status]'] };
    const { data, meta } = await this.paginator.page(
      'break-glass',
      query,
      (keyset) => this.grants.list(filter, keyset),
      grantView(principalOf(req).userId),
    );
    return { data, meta: { ...meta, ...clock() } };
  }

  @Post()
  @ApiContract(fromContract(OPERATIONS, 'platformBreakGlassCreate', { scope }))
  open(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() body: BreakGlassRequestDto,
  ) {
    const callerId = principalOf(req).userId;
    const key = idempotencyKeyOf(req);
    const request = { operation: 'platformBreakGlassCreate', callerId, key, body };
    return this.idempotency.run(request, res, async () => ({
      data: grantView(callerId)(await this.grants.open(callerId, body)),
    }));
  }

  @Get(':id')
  @ApiContract(fromContract(OPERATIONS, 'platformBreakGlassGet', { scope }))
  async get(@Req() req: Request, @Param('id', IdParamPipe) id: string) {
    return { data: grantView(principalOf(req).userId)(await this.grants.get(id)), meta: clock() };
  }

  @Post(':id/close')
  @HttpCode(200)
  @ApiContract(fromContract(OPERATIONS, 'platformBreakGlassClose', { scope }))
  async close(@Req() req: Request, @Param('id', IdParamPipe) id: string) {
    const { userId } = principalOf(req);
    return { data: grantView(userId)(await this.grants.close(userId, id)) };
  }
}

@Controller('break-glass-grants')
export class GrantHistoryController {
  constructor(
    private readonly grants: BreakGlassService,
    private readonly paginator: Paginator,
  ) {}

  @Get()
  @ApiContract(fromContract(OPERATIONS, 'breakGlassGrantList', { scope: 'branch' }))
  list(@Req() req: Request, @Query() query: PageQueryDto) {
    requireOwner(principalOf(req));
    return this.paginator.page(
      'break-glass-history',
      query,
      (keyset) => this.grants.history(tenantOf(req), keyset),
      ownGrantView,
    );
  }
}
