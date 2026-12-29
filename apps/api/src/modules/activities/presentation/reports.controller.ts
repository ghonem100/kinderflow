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
import { DayParamPipe } from '../../../shared-kernel/http/day-param.pipe.ts';
import { IdParamPipe } from '../../../shared-kernel/http/id-param.pipe.ts';
import { versionOf } from '../../../shared-kernel/http/if-match.ts';
import { PageQueryDto, Paginator } from '../../../shared-kernel/http/pagination.ts';
import { FeedService } from '../application/feed.service.ts';
import { FamilyReports } from '../application/family-reports.ts';
import { ReportsService } from '../application/reports.service.ts';
import { ReportListQueryDto, ReportRejectDto, ReportUpdateDto } from './reports.dto.ts';
import { feedDayView, publishedView, reportView, summaryView } from './report-views.ts';

/** A parent holds `report:read` too, and finds nothing among the reports of staff. */
const scope = 'child';

@Controller('daily-reports')
export class ReportsController {
  constructor(
    private readonly reports: ReportsService,
    private readonly paginator: Paginator,
  ) {}

  @Get()
  @ApiContract(fromContract(OPERATIONS, 'dailyReportList', { scope }))
  list(@Req() req: Request, @Query() query: ReportListQueryDto) {
    const filter = {
      date: query['filter[date]'],
      classroomId: query['filter[classroom_id]'],
      status: query['filter[status]'],
    };
    return this.paginator.page(
      'daily-reports',
      query,
      (keyset) => this.reports.list(tenantOf(req), accessOf(req), filter, keyset),
      summaryView,
    );
  }

  @Get(':id')
  @ApiContract(fromContract(OPERATIONS, 'dailyReportGet', { scope }))
  async get(@Req() req: Request, @Param('id', IdParamPipe) id: string) {
    return { data: reportView(await this.reports.get(tenantOf(req), accessOf(req), id)) };
  }

  @Patch(':id')
  @ApiContract(fromContract(OPERATIONS, 'dailyReportUpdate', { scope: 'classroom' }))
  async edit(
    @Req() req: Request,
    @Param('id', IdParamPipe) id: string,
    @Body() { content }: ReportUpdateDto,
  ) {
    const [tenantId, access, version] = [tenantOf(req), accessOf(req), versionOf(req)];
    return { data: reportView(await this.reports.edit(tenantId, access, id, version, content)) };
  }

  @Post(':id/open')
  @HttpCode(200)
  @ApiContract(fromContract(OPERATIONS, 'dailyReportOpen', { scope: 'classroom' }))
  async open(@Req() req: Request, @Param('id', IdParamPipe) id: string) {
    return { data: reportView(await this.reports.open(tenantOf(req), accessOf(req), id)) };
  }

  @Post(':id/request-draft')
  @HttpCode(200)
  @ApiContract(fromContract(OPERATIONS, 'dailyReportDraftRequest', { scope: 'classroom' }))
  async requestDraft(@Req() req: Request, @Param('id', IdParamPipe) id: string) {
    const [tenantId, access, version] = [tenantOf(req), accessOf(req), versionOf(req)];
    return { data: reportView(await this.reports.requestDraft(tenantId, access, id, version)) };
  }

  @Post(':id/approve')
  @HttpCode(200)
  @ApiContract(fromContract(OPERATIONS, 'dailyReportApprove', { scope: 'classroom' }))
  async approve(@Req() req: Request, @Param('id', IdParamPipe) id: string) {
    const [tenantId, access, version] = [tenantOf(req), accessOf(req), versionOf(req)];
    return { data: reportView(await this.reports.approve(tenantId, access, id, version)) };
  }

  @Post(':id/reject')
  @HttpCode(200)
  @ApiContract(fromContract(OPERATIONS, 'dailyReportReject', { scope: 'classroom' }))
  async reject(
    @Req() req: Request,
    @Param('id', IdParamPipe) id: string,
    @Body() { note }: ReportRejectDto,
  ) {
    const [tenantId, access, version] = [tenantOf(req), accessOf(req), versionOf(req)];
    return { data: reportView(await this.reports.reject(tenantId, access, id, version, note)) };
  }
}

@Controller('children/:id')
export class FamilyReportsController {
  constructor(
    private readonly reports: FamilyReports,
    private readonly days: FeedService,
    private readonly paginator: Paginator,
  ) {}

  @Get('feed')
  @Header('Cache-Control', 'private, no-store')
  @ApiContract(fromContract(OPERATIONS, 'childFeedList', { scope }))
  feed(@Req() req: Request, @Param('id', IdParamPipe) id: string, @Query() query: PageQueryDto) {
    return this.paginator.page(
      'child-feed',
      query,
      (keyset) => this.days.list(tenantOf(req), accessOf(req), id, keyset),
      feedDayView,
    );
  }

  @Get('daily-reports')
  @ApiContract(fromContract(OPERATIONS, 'childDailyReportList', { scope }))
  list(@Req() req: Request, @Param('id', IdParamPipe) id: string, @Query() query: PageQueryDto) {
    return this.paginator.page(
      'child-daily-reports',
      query,
      (keyset) => this.reports.list(tenantOf(req), accessOf(req), id, keyset),
      (family) => publishedView(family),
    );
  }

  @Get('daily-reports/:date')
  @ApiContract(fromContract(OPERATIONS, 'childDailyReportGet', { scope }))
  async get(
    @Req() req: Request,
    @Param('id', IdParamPipe) id: string,
    @Param('date', DayParamPipe) date: string,
  ) {
    return { data: publishedView(await this.reports.get(tenantOf(req), accessOf(req), id, date)) };
  }
}
