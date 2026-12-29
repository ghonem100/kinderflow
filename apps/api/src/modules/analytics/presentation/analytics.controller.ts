import { Controller, Get, Header, Query, Req } from '@nestjs/common';
import { OPERATIONS } from '@kf/contracts';
import type { Request } from 'express';

import { ApiContract, fromContract } from '../../../shared-kernel/auth/api-contract.decorator.ts';
import { accessOf, tenantOf } from '../../../shared-kernel/auth/principal.ts';
import { OverviewService, type FigureFilter } from '../application/overview.service.ts';
import { TrendsService } from '../application/trends.service.ts';
import { FigureBranchDto, FigureMonthsDto, FigureRangeDto } from './analytics.dto.ts';

const scope = 'branch';
const DEFAULT_MONTHS = 12;

const filterOf = (query: FigureRangeDto): FigureFilter => ({
  branchId: query['filter[branch_id]'] ?? null,
  from: query['filter[from]'],
  to: query['filter[to]'],
});

@Controller('analytics')
export class AnalyticsController {
  constructor(
    private readonly overviews: OverviewService,
    private readonly trends: TrendsService,
  ) {}

  @Get('overview')
  @Header('Cache-Control', 'private, no-store')
  @ApiContract(fromContract(OPERATIONS, 'analyticsOverviewGet', { scope }))
  async overview(@Req() req: Request, @Query() query: FigureRangeDto) {
    return { data: await this.overviews.of(tenantOf(req), accessOf(req), filterOf(query)) };
  }

  @Get('attendance-trends')
  @Header('Cache-Control', 'private, no-store')
  @ApiContract(fromContract(OPERATIONS, 'analyticsAttendanceTrendsGet', { scope }))
  async attendance(@Req() req: Request, @Query() query: FigureRangeDto) {
    return { data: await this.trends.attendance(tenantOf(req), accessOf(req), filterOf(query)) };
  }

  @Get('engagement')
  @Header('Cache-Control', 'private, no-store')
  @ApiContract(fromContract(OPERATIONS, 'analyticsEngagementGet', { scope }))
  async engagement(@Req() req: Request, @Query() query: FigureRangeDto) {
    return { data: await this.trends.engagement(tenantOf(req), accessOf(req), filterOf(query)) };
  }

  @Get('revenue-trends')
  @Header('Cache-Control', 'private, no-store')
  @ApiContract(fromContract(OPERATIONS, 'analyticsRevenueTrendsGet', { scope }))
  async revenue(@Req() req: Request, @Query() query: FigureMonthsDto) {
    const filter = {
      branchId: query['filter[branch_id]'] ?? null,
      months: query['filter[months]'] ?? DEFAULT_MONTHS,
    };
    return { data: await this.trends.revenue(tenantOf(req), accessOf(req), filter) };
  }

  @Get('aging')
  @Header('Cache-Control', 'private, no-store')
  @ApiContract(fromContract(OPERATIONS, 'analyticsAgingGet', { scope }))
  async aging(@Req() req: Request, @Query() query: FigureBranchDto) {
    const branchId = query['filter[branch_id]'] ?? null;
    return { data: await this.trends.aging(tenantOf(req), accessOf(req), branchId) };
  }
}
