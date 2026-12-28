import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import { OPERATIONS } from '@kf/contracts';
import type { Request, Response } from 'express';

import { ApiContract, fromContract } from '../../../shared-kernel/auth/api-contract.decorator.ts';
import { accessOf, principalOf, tenantOf } from '../../../shared-kernel/auth/principal.ts';
import {
  hasIdempotencyKey,
  Idempotency,
  idempotencyKeyOf,
} from '../../../shared-kernel/http/idempotency.ts';
import { IdParamPipe } from '../../../shared-kernel/http/id-param.pipe.ts';
import { versionOf } from '../../../shared-kernel/http/if-match.ts';
import { Paginator } from '../../../shared-kernel/http/pagination.ts';
import { ChildService } from '../application/child.service.ts';
import {
  ChildCreateDto,
  ChildListQueryDto,
  ChildUpdateDto,
  ChildWithdrawDto,
} from './children.dto.ts';
import { childView } from './views.ts';

const scope = 'child';

@Controller('children')
export class ChildrenController {
  constructor(
    private readonly children: ChildService,
    private readonly paginator: Paginator,
    private readonly idempotency: Idempotency,
  ) {}

  @Get()
  @ApiContract(fromContract(OPERATIONS, 'childList', { scope }))
  list(@Req() req: Request, @Query() query: ChildListQueryDto) {
    const access = accessOf(req);
    const filter = {
      q: query.q,
      branchId: query['filter[branch_id]'],
      classroomId: query['filter[classroom_id]'],
      status: query['filter[status]'],
    };
    return this.paginator.page(
      'child',
      query,
      (keyset) => this.children.list(tenantOf(req), access, filter, keyset),
      (row) => childView(access, row),
    );
  }

  @Post()
  @ApiContract(fromContract(OPERATIONS, 'childCreate', { scope }))
  create(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() body: ChildCreateDto,
  ) {
    const access = accessOf(req);
    const admit = async () => ({
      data: childView(access, await this.children.admit(tenantOf(req), access, body)),
    });
    if (!hasIdempotencyKey(req)) return admit();
    const request = {
      operation: 'childCreate',
      callerId: principalOf(req).userId,
      key: idempotencyKeyOf(req),
      body,
    };
    return this.idempotency.run(request, res, admit);
  }

  @Get(':id')
  @ApiContract(fromContract(OPERATIONS, 'childGet', { scope }))
  async get(@Req() req: Request, @Param('id', IdParamPipe) id: string) {
    const access = accessOf(req);
    return { data: childView(access, await this.children.get(tenantOf(req), access, id)) };
  }

  @Patch(':id')
  @ApiContract(fromContract(OPERATIONS, 'childUpdate', { scope }))
  async update(
    @Req() req: Request,
    @Param('id', IdParamPipe) id: string,
    @Body() body: ChildUpdateDto,
  ) {
    const access = accessOf(req);
    const row = await this.children.update(tenantOf(req), access, id, versionOf(req), body);
    return { data: childView(access, row) };
  }

  @Post(':id/withdraw')
  @HttpCode(200)
  @ApiContract(fromContract(OPERATIONS, 'childWithdraw', { scope }))
  async withdraw(
    @Req() req: Request,
    @Param('id', IdParamPipe) id: string,
    @Body() body: ChildWithdrawDto,
  ) {
    const access = accessOf(req);
    const row = await this.children.withdraw(tenantOf(req), access, id, versionOf(req), body);
    return { data: childView(access, row) };
  }
}
