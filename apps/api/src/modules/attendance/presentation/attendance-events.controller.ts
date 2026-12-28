import { Body, Controller, Post, Req, Res } from '@nestjs/common';
import { OPERATIONS } from '@kf/contracts';
import type { Request, Response } from 'express';

import { ApiContract, fromContract } from '../../../shared-kernel/auth/api-contract.decorator.ts';
import { accessOf, principalOf, tenantOf } from '../../../shared-kernel/auth/principal.ts';
import { Idempotency, idempotencyKeyOf } from '../../../shared-kernel/http/idempotency.ts';
import { GateService } from '../application/gate.service.ts';
import { AttendanceEventCreateDto } from './attendance.dto.ts';
import { receiptView } from './views.ts';

@Controller('attendance-events')
export class AttendanceEventsController {
  constructor(
    private readonly gate: GateService,
    private readonly idempotency: Idempotency,
  ) {}

  @Post()
  @ApiContract(fromContract(OPERATIONS, 'attendanceEventCreate', { scope: 'child' }))
  record(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() body: AttendanceEventCreateDto,
  ) {
    const request = {
      operation: 'attendanceEventCreate',
      callerId: principalOf(req).userId,
      key: idempotencyKeyOf(req),
      body,
    };
    return this.idempotency.run(request, res, async () => ({
      data: receiptView(
        await this.gate.record(tenantOf(req), accessOf(req), body.child_id, captureOf(body)),
      ),
    }));
  }
}

const captureOf = (body: AttendanceEventCreateDto) => ({
  clientEventId: body.client_event_id,
  direction: body.direction,
  deviceRecordedAt: new Date(body.device_recorded_at),
  deviceId: body.device_id ?? null,
  pickupPersonId: body.pickup_person_id ?? null,
  presentedPerson: body.presented_person?.trim() || null,
  blockedAtGate: body.blocked_at_gate ?? false,
  acknowledgedAlertIds: body.acknowledged_alert_ids ?? [],
  note: body.note ?? null,
});
