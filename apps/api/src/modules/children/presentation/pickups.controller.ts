import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { OPERATIONS } from '@kf/contracts';
import type { Request } from 'express';

import { ApiContract, fromContract } from '../../../shared-kernel/auth/api-contract.decorator.ts';
import { accessOf, tenantOf } from '../../../shared-kernel/auth/principal.ts';
import { IdParamPipe } from '../../../shared-kernel/http/id-param.pipe.ts';
import { versionOf } from '../../../shared-kernel/http/if-match.ts';
import { Paginator } from '../../../shared-kernel/http/pagination.ts';
import { PickupService } from '../application/pickup.service.ts';
import {
  PickupCreateDto,
  PickupIncludeQueryDto,
  PickupListQueryDto,
  PickupUpdateDto,
} from './children.dto.ts';
import { listedPickupView, pickupView } from './views.ts';

const scope = 'child';

@Controller('children/:id/authorized-pickups')
export class ChildPickupsController {
  constructor(private readonly pickups: PickupService) {}

  @Get()
  @ApiContract(fromContract(OPERATIONS, 'childPickupList', { scope }))
  async list(
    @Req() req: Request,
    @Param('id', IdParamPipe) id: string,
    @Query() query: PickupIncludeQueryDto,
  ) {
    const identity = query.include === 'national_id';
    const rows = await this.pickups.listOf(tenantOf(req), accessOf(req), id, { identity });
    return { data: rows.map(pickupView) };
  }

  @Post()
  @ApiContract(fromContract(OPERATIONS, 'childPickupCreate', { scope }))
  async add(
    @Req() req: Request,
    @Param('id', IdParamPipe) id: string,
    @Body() body: PickupCreateDto,
  ) {
    return { data: pickupView(await this.pickups.create(tenantOf(req), accessOf(req), id, body)) };
  }

  @Patch(':pickupId')
  @ApiContract(fromContract(OPERATIONS, 'childPickupUpdate', { scope }))
  async change(
    @Req() req: Request,
    @Param('id', IdParamPipe) id: string,
    @Param('pickupId', IdParamPipe) pickupId: string,
    @Body() body: PickupUpdateDto,
  ) {
    const [tenantId, access, version] = [tenantOf(req), accessOf(req), versionOf(req)];
    const row = await this.pickups.update(tenantId, access, id, pickupId, version, body);
    return { data: pickupView(row) };
  }

  @Delete(':pickupId')
  @HttpCode(204)
  @ApiContract(fromContract(OPERATIONS, 'childPickupRemove', { scope }))
  remove(
    @Req() req: Request,
    @Param('id', IdParamPipe) id: string,
    @Param('pickupId', IdParamPipe) pickupId: string,
  ): Promise<void> {
    return this.pickups.remove(tenantOf(req), accessOf(req), id, pickupId);
  }

  @Post(':pickupId/approve')
  @HttpCode(200)
  @ApiContract(fromContract(OPERATIONS, 'childPickupApprove', { scope }))
  async approve(
    @Req() req: Request,
    @Param('id', IdParamPipe) id: string,
    @Param('pickupId', IdParamPipe) pickupId: string,
  ) {
    const [tenantId, access, version] = [tenantOf(req), accessOf(req), versionOf(req)];
    const row = await this.pickups.approve(tenantId, access, id, pickupId, version);
    return { data: pickupView(row) };
  }
}

/** Across children: with a status filter, the queue of what waits for approval. */
@Controller('authorized-pickups')
export class PickupsController {
  constructor(
    private readonly pickups: PickupService,
    private readonly paginator: Paginator,
  ) {}

  @Get()
  @ApiContract(fromContract(OPERATIONS, 'pickupList', { scope }))
  list(@Req() req: Request, @Query() query: PickupListQueryDto) {
    const [tenantId, access, status] = [tenantOf(req), accessOf(req), query['filter[status]']];
    return this.paginator.page(
      'pickup',
      query,
      (keyset) => this.pickups.list(tenantId, access, status, keyset),
      listedPickupView,
    );
  }
}
