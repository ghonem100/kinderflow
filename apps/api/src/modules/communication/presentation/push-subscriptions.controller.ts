import { Body, Controller, Delete, HttpCode, Param, Post, Req } from '@nestjs/common';
import { OPERATIONS } from '@kf/contracts';
import type { Request } from 'express';

import { ApiContract, fromContract } from '../../../shared-kernel/auth/api-contract.decorator.ts';
import { principalOf, tenantOf } from '../../../shared-kernel/auth/principal.ts';
import { IdParamPipe } from '../../../shared-kernel/http/id-param.pipe.ts';
import { PushSubscriptionsService } from '../application/push-subscriptions.service.ts';
import { PushSubscriptionDto } from './notifications.dto.ts';

const scope = 'self';

@Controller('push-subscriptions')
export class PushSubscriptionsController {
  constructor(private readonly subscriptions: PushSubscriptionsService) {}

  @Post()
  @ApiContract(fromContract(OPERATIONS, 'pushSubscriptionCreate', { scope }))
  async create(@Req() req: Request, @Body() body: PushSubscriptionDto) {
    const { userId } = principalOf(req);
    const { id, createdAt } = await this.subscriptions.create(tenantOf(req), userId, body);
    return { data: { id, created_at: createdAt.toISOString() } };
  }

  @Delete(':id')
  @HttpCode(204)
  @ApiContract(fromContract(OPERATIONS, 'pushSubscriptionRemove', { scope }))
  remove(@Req() req: Request, @Param('id', IdParamPipe) id: string): Promise<void> {
    return this.subscriptions.remove(tenantOf(req), principalOf(req).userId, id);
  }
}
