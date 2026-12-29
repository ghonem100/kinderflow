import { Body, Controller, Get, Header, HttpCode, Param, Post, Query, Req } from '@nestjs/common';
import { OPERATIONS, type components } from '@kf/contracts';
import type { Request } from 'express';

import { ApiContract, fromContract } from '../../../shared-kernel/auth/api-contract.decorator.ts';
import { accessOf, principalOf, tenantOf } from '../../../shared-kernel/auth/principal.ts';
import { IdParamPipe } from '../../../shared-kernel/http/id-param.pipe.ts';
import { Paginator } from '../../../shared-kernel/http/pagination.ts';
import { InboxService, type Notice } from '../application/inbox.service.ts';
import { MarkReadDto, NotificationListQueryDto } from './notifications.dto.ts';

const scope = 'self';

const noticeView = ({
  notification: it,
  child,
}: Notice): components['schemas']['Notification'] => ({
  id: it.id,
  type: it.type,
  category: it.category,
  child: child && { id: child.id, name: { ar: child.nameAr, en: child.nameEn } },
  data: it.data as Record<string, unknown>,
  read_at: it.readAt?.toISOString() ?? null,
  acknowledged_at: it.acknowledgedAt?.toISOString() ?? null,
  created_at: it.createdAt.toISOString(),
});

@Controller('notifications')
export class NotificationsController {
  constructor(
    private readonly inbox: InboxService,
    private readonly paginator: Paginator,
  ) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  @ApiContract(fromContract(OPERATIONS, 'notificationList', { scope }))
  async list(@Req() req: Request, @Query() query: NotificationListQueryDto) {
    const [tenantId, access] = [tenantOf(req), accessOf(req)];
    const filter = {
      unread: query['filter[unread]'] === 'true',
      unacknowledged: query['filter[unacknowledged]'] === 'true',
    };
    const { data, meta } = await this.paginator.page(
      'notifications',
      query,
      (keyset) => this.inbox.list(tenantId, access, filter, keyset),
      noticeView,
    );
    return {
      data,
      meta: { ...meta, ...(await this.inbox.counts(tenantId, access.userId)) },
    };
  }

  @Post('mark-read')
  @HttpCode(204)
  @ApiContract(fromContract(OPERATIONS, 'notificationMarkRead', { scope }))
  markRead(@Req() req: Request, @Body() { ids }: MarkReadDto): Promise<void> {
    return this.inbox.markRead(tenantOf(req), principalOf(req).userId, ids);
  }

  @Post(':id/acknowledge')
  @HttpCode(200)
  @ApiContract(fromContract(OPERATIONS, 'notificationAcknowledge', { scope }))
  async acknowledge(@Req() req: Request, @Param('id', IdParamPipe) id: string) {
    return { data: noticeView(await this.inbox.acknowledge(tenantOf(req), accessOf(req), id)) };
  }
}
