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
import { isISO8601 } from 'class-validator';
import type { Request, Response } from 'express';

import { ApiContract, fromContract } from '../../../shared-kernel/auth/api-contract.decorator.ts';
import { accessOf, principalOf, tenantOf } from '../../../shared-kernel/auth/principal.ts';
import { Idempotency, idempotencyKeyOf } from '../../../shared-kernel/http/idempotency.ts';
import { IdParamPipe } from '../../../shared-kernel/http/id-param.pipe.ts';
import { Paginator } from '../../../shared-kernel/http/pagination.ts';
import { ReviewsService } from '../application/reviews.service.ts';
import { SyncStateService } from '../application/sync-state.service.ts';
import { SyncService } from '../application/sync.service.ts';
import {
  AttendanceReviewDto,
  AttendanceSyncDto,
  ReviewListQueryDto,
  SyncStateQueryDto,
  valuesOf,
} from './attendance.dto.ts';
import { dayDetailView, dayView, eventView, outcomeView, syncStateView } from './views.ts';

const scope = 'child';

@Controller()
export class AttendanceSyncController {
  constructor(
    private readonly sync: SyncService,
    private readonly states: SyncStateService,
    private readonly reviews: ReviewsService,
    private readonly paginator: Paginator,
    private readonly idempotency: Idempotency,
  ) {}

  @Post('attendance-events/sync')
  @HttpCode(200)
  @ApiContract(fromContract(OPERATIONS, 'attendanceEventSync', { scope }))
  receive(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() body: AttendanceSyncDto,
  ) {
    const request = {
      operation: 'attendanceEventSync',
      callerId: principalOf(req).userId,
      key: idempotencyKeyOf(req),
      body,
    };
    const batch = {
      deviceId: body.device_id,
      deviceTime: new Date(sentAt(req) ?? body.device_time),
      events: body.events,
    };
    return this.idempotency.run(request, res, async () => {
      const outcomes = await this.sync.receive(tenantOf(req), accessOf(req), batch);
      return { data: outcomes.map(outcomeView) };
    });
  }

  @Get('sync/state')
  @Header('Cache-Control', 'private, no-store')
  @ApiContract(fromContract(OPERATIONS, 'syncStateGet', { scope: 'classroom' }))
  async state(@Req() req: Request, @Query() query: SyncStateQueryDto) {
    const asked = { branchId: query.branch_id, since: query.since };
    return { data: syncStateView(await this.states.read(tenantOf(req), accessOf(req), asked)) };
  }

  @Get('attendance-reviews')
  @ApiContract(fromContract(OPERATIONS, 'attendanceReviewList', { scope }))
  waiting(@Req() req: Request, @Query() query: ReviewListQueryDto) {
    return this.paginator.page(
      'attendance-review',
      query,
      (keyset) =>
        this.reviews.list(tenantOf(req), accessOf(req), query['filter[branch_id]'], keyset),
      ({ event, day, names }) => ({ event: eventView(event, names), day: dayView(day) }),
    );
  }

  @Post('attendance-events/:id/review')
  @HttpCode(200)
  @ApiContract(fromContract(OPERATIONS, 'attendanceEventReview', { scope }))
  async review(
    @Req() req: Request,
    @Param('id', IdParamPipe) id: string,
    @Body() body: AttendanceReviewDto,
  ) {
    const detail = await this.reviews.decide(tenantOf(req), accessOf(req), id, {
      decision: body.decision,
      reason: body.reason,
      ...valuesOf(body),
    });
    return { data: dayDetailView(detail) };
  }
}

/** A batch that is sent again repeats its body, so the time in it may be old. */
function sentAt(req: Request): string | undefined {
  const time = req.header('x-device-time');
  return time !== undefined && isISO8601(time, { strict: true }) && !Number.isNaN(Date.parse(time))
    ? time
    : undefined;
}
