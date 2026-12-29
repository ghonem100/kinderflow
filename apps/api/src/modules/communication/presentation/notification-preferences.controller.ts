import { Body, Controller, Get, Header, Put, Req } from '@nestjs/common';
import { OPERATIONS } from '@kf/contracts';
import type { Request } from 'express';

import { ApiContract, fromContract } from '../../../shared-kernel/auth/api-contract.decorator.ts';
import { principalOf, tenantOf } from '../../../shared-kernel/auth/principal.ts';
import { NotificationPreferencesService } from '../application/notification-preferences.service.ts';
import { PreferencesUpdateDto } from './notifications.dto.ts';

const scope = 'self';

@Controller('notification-preferences')
export class NotificationPreferencesController {
  constructor(private readonly preferences: NotificationPreferencesService) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  @ApiContract(fromContract(OPERATIONS, 'notificationPreferencesGet', { scope }))
  async get(@Req() req: Request) {
    return { data: await this.preferences.get(tenantOf(req), principalOf(req).userId) };
  }

  @Put()
  @ApiContract(fromContract(OPERATIONS, 'notificationPreferencesUpdate', { scope }))
  async update(@Req() req: Request, @Body() { preferences }: PreferencesUpdateDto) {
    const { userId } = principalOf(req);
    return { data: await this.preferences.update(tenantOf(req), userId, preferences) };
  }
}
