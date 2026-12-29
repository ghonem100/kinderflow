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
  Res,
} from '@nestjs/common';
import { OPERATIONS } from '@kf/contracts';
import type { Request, Response } from 'express';

import { ApiContract, fromContract } from '../../../shared-kernel/auth/api-contract.decorator.ts';
import { accessOf, principalOf, tenantOf } from '../../../shared-kernel/auth/principal.ts';
import { deviceTimeOf } from '../../../shared-kernel/http/device-time.ts';
import { Idempotency, idempotencyKeyOf } from '../../../shared-kernel/http/idempotency.ts';
import { IdParamPipe } from '../../../shared-kernel/http/id-param.pipe.ts';
import { versionOf } from '../../../shared-kernel/http/if-match.ts';
import { Paginator } from '../../../shared-kernel/http/pagination.ts';
import { ActivitiesService } from '../application/activities.service.ts';
import { ActivityRecorder } from '../application/recorder.ts';
import {
  ActivityBatchDto,
  ActivityEntryCreateDto,
  ActivityEntryUpdateDto,
  ActivityListQueryDto,
  activityOf,
  ActivitySyncDto,
} from './activities.dto.ts';
import { entryView, outcomeView } from './views.ts';

const scope = 'classroom';

@Controller()
export class ActivitiesController {
  constructor(
    private readonly recorder: ActivityRecorder,
    private readonly activities: ActivitiesService,
    private readonly paginator: Paginator,
    private readonly idempotency: Idempotency,
  ) {}

  @Post('activity-entries')
  @ApiContract(fromContract(OPERATIONS, 'activityEntryCreate', { scope }))
  create(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() body: ActivityEntryCreateDto,
  ) {
    const target = { clientEventId: body.client_event_id, childId: body.child_id };
    return this.once('activityEntryCreate', req, res, body, async () =>
      entryView(await this.recorder.one(tenantOf(req), accessOf(req), target, activityOf(body))),
    );
  }

  @Post('activity-entries/batch')
  @HttpCode(200)
  @ApiContract(fromContract(OPERATIONS, 'activityEntryBatchCreate', { scope }))
  batch(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() body: ActivityBatchDto,
  ) {
    const targets = body.items.map((item) => ({
      clientEventId: item.client_event_id,
      childId: item.child_id,
    }));
    return this.once('activityEntryBatchCreate', req, res, body, async () =>
      (await this.recorder.many(tenantOf(req), accessOf(req), targets, activityOf(body))).map(
        outcomeView,
      ),
    );
  }

  @Post('activity-entries/sync')
  @HttpCode(200)
  @ApiContract(fromContract(OPERATIONS, 'activityEntrySync', { scope }))
  sync(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() body: ActivitySyncDto,
  ) {
    const batch = {
      deviceId: body.device_id,
      deviceTime: new Date(deviceTimeOf(req) ?? body.device_time),
      events: body.events,
    };
    return this.once('activityEntrySync', req, res, body, async () =>
      (await this.recorder.receive(tenantOf(req), accessOf(req), batch)).map(outcomeView),
    );
  }

  @Patch('activity-entries/:id')
  @ApiContract(fromContract(OPERATIONS, 'activityEntryUpdate', { scope }))
  async update(
    @Req() req: Request,
    @Param('id', IdParamPipe) id: string,
    @Body() body: ActivityEntryUpdateDto,
  ) {
    const changes = {
      payload: body.payload,
      occurredAt: body.occurred_at === undefined ? undefined : new Date(body.occurred_at),
    };
    const [tenantId, access, version] = [tenantOf(req), accessOf(req), versionOf(req)];
    return {
      data: entryView(await this.activities.update(tenantId, access, id, version, changes)),
    };
  }

  @Delete('activity-entries/:id')
  @HttpCode(204)
  @ApiContract(fromContract(OPERATIONS, 'activityEntryRemove', { scope }))
  remove(@Req() req: Request, @Param('id', IdParamPipe) id: string) {
    return this.activities.remove(tenantOf(req), accessOf(req), id);
  }

  @Get('classrooms/:id/activity-entries')
  // Parents hold the permission for their own feed. Here they find no classroom of theirs.
  @ApiContract(fromContract(OPERATIONS, 'classroomActivityList', { scope: 'child' }))
  list(
    @Req() req: Request,
    @Param('id', IdParamPipe) id: string,
    @Query() query: ActivityListQueryDto,
  ) {
    const filter = { date: query['filter[date]'], childId: query['filter[child_id]'] };
    return this.paginator.page(
      'classroom-activities',
      query,
      (keyset) => this.activities.list(tenantOf(req), accessOf(req), id, filter, keyset),
      entryView,
    );
  }

  private once<T>(
    operation: string,
    req: Request,
    res: Response,
    body: object,
    handle: () => Promise<T>,
  ): Promise<{ data: T }> {
    const request = {
      operation,
      callerId: principalOf(req).userId,
      key: idempotencyKeyOf(req),
      body,
    };
    return this.idempotency.run(request, res, async () => ({ data: await handle() }));
  }
}
