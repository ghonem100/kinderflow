import {
  Body,
  Controller,
  Get,
  Header,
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
import { DiscountRulesService } from '../application/discount-rules.service.ts';
import { FeeAssignmentsService, seesAnyAmounts } from '../application/fee-assignments.service.ts';
import { FeePlansService } from '../application/fee-plans.service.ts';
import { assignmentView, planView, ruleView } from './plan-views.ts';
import {
  DiscountRuleCreateDto,
  DiscountRuleUpdateDto,
  FeeAssignmentCreateDto,
  FeeAssignmentUpdateDto,
  FeePlanCreateDto,
  FeePlanListQueryDto,
  FeePlanUpdateDto,
} from './plans.dto.ts';

const scope = 'tenant';

/** Plans belong to the nursery and not to a branch. The reception sees their names. */
@Controller('fee-plans')
export class FeePlansController {
  constructor(
    private readonly plans: FeePlansService,
    private readonly paginator: Paginator,
  ) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  @ApiContract(fromContract(OPERATIONS, 'feePlanList', { scope }))
  list(@Req() req: Request, @Query() query: FeePlanListQueryDto) {
    const archived = query['filter[archived]'] ?? false;
    const shows = seesAnyAmounts(accessOf(req));
    return this.paginator.page(
      'fee-plans',
      query,
      (keyset) => this.plans.list(tenantOf(req), archived, keyset),
      (row) => planView(row, shows),
    );
  }

  @Post()
  @ApiContract(fromContract(OPERATIONS, 'feePlanCreate', { scope }))
  async create(@Req() req: Request, @Body() body: FeePlanCreateDto) {
    return { data: planView(await this.plans.create(tenantOf(req), body), true) };
  }

  @Get(':id')
  @Header('Cache-Control', 'private, no-store')
  @ApiContract(fromContract(OPERATIONS, 'feePlanGet', { scope }))
  async get(@Req() req: Request, @Param('id', IdParamPipe) id: string) {
    const row = await this.plans.get(tenantOf(req), id);
    return { data: planView(row, seesAnyAmounts(accessOf(req))) };
  }

  @Patch(':id')
  @ApiContract(fromContract(OPERATIONS, 'feePlanUpdate', { scope }))
  async update(
    @Req() req: Request,
    @Param('id', IdParamPipe) id: string,
    @Body() body: FeePlanUpdateDto,
  ) {
    const row = await this.plans.update(tenantOf(req), id, versionOf(req), body);
    return { data: planView(row, true) };
  }

  @Post(':id/archive')
  @HttpCode(200)
  @ApiContract(fromContract(OPERATIONS, 'feePlanArchive', { scope }))
  async archive(@Req() req: Request, @Param('id', IdParamPipe) id: string) {
    const row = await this.plans.archive(tenantOf(req), id, versionOf(req));
    return { data: planView(row, true) };
  }
}

@Controller('discount-rules')
export class DiscountRulesController {
  constructor(private readonly rules: DiscountRulesService) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  @ApiContract(fromContract(OPERATIONS, 'discountRuleList', { scope }))
  async list(@Req() req: Request) {
    // FL-03: what it holds is amounts, so the reception gets none.
    if (!seesAnyAmounts(accessOf(req))) return { data: [] };
    return { data: (await this.rules.list(tenantOf(req))).map(ruleView) };
  }

  @Post()
  @ApiContract(fromContract(OPERATIONS, 'discountRuleCreate', { scope }))
  async create(@Req() req: Request, @Body() body: DiscountRuleCreateDto) {
    return { data: ruleView(await this.rules.create(tenantOf(req), body)) };
  }

  @Patch(':id')
  @ApiContract(fromContract(OPERATIONS, 'discountRuleUpdate', { scope }))
  async update(
    @Req() req: Request,
    @Param('id', IdParamPipe) id: string,
    @Body() body: DiscountRuleUpdateDto,
  ) {
    return { data: ruleView(await this.rules.update(tenantOf(req), id, versionOf(req), body)) };
  }

  @Post(':id/archive')
  @HttpCode(200)
  @ApiContract(fromContract(OPERATIONS, 'discountRuleArchive', { scope }))
  async archive(@Req() req: Request, @Param('id', IdParamPipe) id: string) {
    return { data: ruleView(await this.rules.archive(tenantOf(req), id, versionOf(req))) };
  }
}

@Controller('children/:id')
export class FeeAssignmentsController {
  constructor(private readonly assignments: FeeAssignmentsService) {}

  @Get('fee-assignments')
  @Header('Cache-Control', 'private, no-store')
  @ApiContract(fromContract(OPERATIONS, 'childFeeAssignmentList', { scope: 'child' }))
  async list(@Req() req: Request, @Param('id', IdParamPipe) id: string) {
    const rows = await this.assignments.list(tenantOf(req), accessOf(req), id);
    return { data: rows.map(assignmentView) };
  }

  @Post('fee-assignment')
  @ApiContract(fromContract(OPERATIONS, 'childFeeAssignmentCreate', { scope: 'child' }))
  async create(
    @Req() req: Request,
    @Param('id', IdParamPipe) id: string,
    @Body() body: FeeAssignmentCreateDto,
  ) {
    const row = await this.assignments.create(tenantOf(req), accessOf(req), id, body);
    return { data: assignmentView(row) };
  }

  @Patch('fee-assignment')
  @ApiContract(fromContract(OPERATIONS, 'childFeeAssignmentUpdate', { scope: 'child' }))
  async update(
    @Req() req: Request,
    @Param('id', IdParamPipe) id: string,
    @Body() body: FeeAssignmentUpdateDto,
  ) {
    const [tenantId, access, version] = [tenantOf(req), accessOf(req), versionOf(req)];
    const row = await this.assignments.update(tenantId, access, id, version, body);
    return { data: assignmentView(row) };
  }
}
