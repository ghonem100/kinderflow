import { Body, Controller, Get, HttpCode, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { OPERATIONS } from '@kf/contracts';
import type { Request } from 'express';

import { ApiContract, fromContract } from '../../../shared-kernel/auth/api-contract.decorator.ts';
import { accessOf, tenantOf } from '../../../shared-kernel/auth/principal.ts';
import { IdParamPipe } from '../../../shared-kernel/http/id-param.pipe.ts';
import { versionOf } from '../../../shared-kernel/http/if-match.ts';
import { Paginator } from '../../../shared-kernel/http/pagination.ts';
import { BranchService } from '../application/branch.service.ts';
import { BranchCreateDto, BranchListQueryDto, BranchUpdateDto } from './tenancy.dto.ts';
import { branchView } from './views.ts';

const scope = 'branch';

@Controller('branches')
export class BranchController {
  constructor(
    private readonly branches: BranchService,
    private readonly paginator: Paginator,
  ) {}

  @Get()
  @ApiContract(fromContract(OPERATIONS, 'branchList', { scope }))
  list(@Req() req: Request, @Query() query: BranchListQueryDto) {
    const filter = { status: query['filter[status]'] };
    return this.paginator.page(
      'branch',
      query,
      (keyset) => this.branches.list(tenantOf(req), accessOf(req), filter, keyset),
      branchView,
    );
  }

  @Post()
  @ApiContract(fromContract(OPERATIONS, 'branchCreate', { scope }))
  async create(@Req() req: Request, @Body() body: BranchCreateDto) {
    return { data: branchView(await this.branches.create(tenantOf(req), accessOf(req), body)) };
  }

  @Get(':id')
  @ApiContract(fromContract(OPERATIONS, 'branchGet', { scope }))
  async get(@Req() req: Request, @Param('id', IdParamPipe) id: string) {
    return { data: branchView(await this.branches.get(tenantOf(req), accessOf(req), id)) };
  }

  @Patch(':id')
  @ApiContract(fromContract(OPERATIONS, 'branchUpdate', { scope }))
  async update(
    @Req() req: Request,
    @Param('id', IdParamPipe) id: string,
    @Body() body: BranchUpdateDto,
  ) {
    const version = versionOf(req);
    const row = await this.branches.update(tenantOf(req), accessOf(req), id, version, body);
    return { data: branchView(row) };
  }

  @Post(':id/archive')
  @HttpCode(200)
  @ApiContract(fromContract(OPERATIONS, 'branchArchive', { scope }))
  async archive(@Req() req: Request, @Param('id', IdParamPipe) id: string) {
    const row = await this.branches.archive(tenantOf(req), accessOf(req), id, versionOf(req));
    return { data: branchView(row) };
  }
}
