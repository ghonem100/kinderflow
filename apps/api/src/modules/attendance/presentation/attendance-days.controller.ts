import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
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
import { Paginator } from '../../../shared-kernel/http/pagination.ts';
import { AmendmentsService } from '../application/amendments.service.ts';
import { DaysService } from '../application/days.service.ts';
import { PresenceService } from '../application/presence.service.ts';
import {
  AmendmentListQueryDto,
  AttendanceAmendmentCreateDto,
  AttendanceRejectDto,
  DayHistoryQueryDto,
  DayListQueryDto,
} from './attendance.dto.ts';
import { amendmentView, dayDetailView, dayView, presenceView } from './views.ts';

const scope = 'child';

@Controller()
export class AttendanceDaysController {
  constructor(
    private readonly days: DaysService,
    private readonly amendments: AmendmentsService,
    private readonly presence: PresenceService,
    private readonly paginator: Paginator,
    private readonly idempotency: Idempotency,
  ) {}

  @Get('attendance-days')
  @ApiContract(fromContract(OPERATIONS, 'attendanceDayList', { scope }))
  list(@Req() req: Request, @Query() query: DayListQueryDto) {
    const needsReview = query['filter[needs_review]'];
    const filter = {
      date: query['filter[date]'],
      branchId: query['filter[branch_id]'],
      classroomId: query['filter[classroom_id]'],
      needsReview: needsReview === undefined ? undefined : needsReview === 'true',
    };
    return this.paginator.page(
      'attendance-day',
      query,
      (keyset) => this.days.list(tenantOf(req), accessOf(req), filter, keyset),
      dayView,
    );
  }

  @Get('children/:id/attendance-days')
  @ApiContract(fromContract(OPERATIONS, 'childAttendanceDayList', { scope }))
  history(
    @Req() req: Request,
    @Param('id', IdParamPipe) id: string,
    @Query() query: DayHistoryQueryDto,
  ) {
    const range = { from: query['filter[from]'], to: query['filter[to]'] };
    return this.paginator.page(
      'attendance-history',
      query,
      (keyset) => this.days.history(tenantOf(req), accessOf(req), id, range, keyset),
      dayView,
    );
  }

  @Get('attendance-days/:id')
  @ApiContract(fromContract(OPERATIONS, 'attendanceDayGet', { scope }))
  async get(@Req() req: Request, @Param('id', IdParamPipe) id: string) {
    return { data: dayDetailView(await this.days.get(tenantOf(req), accessOf(req), id)) };
  }

  @Post('attendance-days/:id/amendments')
  @ApiContract(fromContract(OPERATIONS, 'attendanceAmendmentCreate', { scope }))
  amend(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param('id', IdParamPipe) id: string,
    @Body() body: AttendanceAmendmentCreateDto,
  ) {
    const form = {
      kind: body.kind,
      entryId: body.entry_id,
      direction: body.direction,
      occurredAt: body.occurred_at === undefined ? undefined : new Date(body.occurred_at),
      pickupPersonId: body.pickup_person_id,
      presentedPerson: body.presented_person,
      reason: body.reason,
    };
    const create = async () => ({
      data: amendmentView(await this.amendments.create(tenantOf(req), accessOf(req), id, form)),
    });
    if (!hasIdempotencyKey(req)) return create();
    const request = {
      operation: 'attendanceAmendmentCreate',
      callerId: principalOf(req).userId,
      key: idempotencyKeyOf(req),
      body: { id, ...body },
    };
    return this.idempotency.run(request, res, create);
  }

  @Get('attendance-amendments')
  @ApiContract(fromContract(OPERATIONS, 'attendanceAmendmentList', { scope }))
  listAmendments(@Req() req: Request, @Query() query: AmendmentListQueryDto) {
    const filter = { status: query['filter[status]'], branchId: query['filter[branch_id]'] };
    return this.paginator.page(
      'attendance-amendment',
      query,
      (keyset) => this.amendments.list(tenantOf(req), accessOf(req), filter, keyset),
      (item) => ({ amendment: amendmentView(item), day: dayView(item.day) }),
    );
  }

  @Post('attendance-amendments/:id/approve')
  @HttpCode(200)
  @ApiContract(fromContract(OPERATIONS, 'attendanceAmendmentApprove', { scope }))
  async approve(@Req() req: Request, @Param('id', IdParamPipe) id: string) {
    return { data: amendmentView(await this.amendments.approve(tenantOf(req), accessOf(req), id)) };
  }

  @Post('attendance-amendments/:id/reject')
  @HttpCode(200)
  @ApiContract(fromContract(OPERATIONS, 'attendanceAmendmentReject', { scope }))
  async reject(
    @Req() req: Request,
    @Param('id', IdParamPipe) id: string,
    @Body() { reason }: AttendanceRejectDto,
  ) {
    const rejected = await this.amendments.reject(tenantOf(req), accessOf(req), id, reason);
    return { data: amendmentView(rejected) };
  }

  @Get('branches/:id/presence')
  @Header('Cache-Control', 'private, no-store')
  // For staff only: to a parent, the service answers that there is no such branch.
  @ApiContract(fromContract(OPERATIONS, 'branchPresenceGet', { scope }))
  async present(@Req() req: Request, @Param('id', IdParamPipe) id: string) {
    return { data: presenceView(await this.presence.of(tenantOf(req), accessOf(req), id)) };
  }
}
