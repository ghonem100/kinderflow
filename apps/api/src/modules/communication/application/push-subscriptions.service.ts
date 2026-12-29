/** The browsers of a person that take push notifications (KF-S5-NOTIF-001). */
import { Injectable } from '@nestjs/common';

import type { PushSubscription } from '../../../generated/prisma/client.ts';
import { CrossTenantTripwire } from '../../../shared-kernel/auth/tripwire.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { requireValid } from '../../../shared-kernel/database/versioned.ts';
import { isPushService } from '../domain/notification.ts';

/** Each one is a request with each notification. The oldest give way. */
const PER_PERSON = 10;

export interface Browser {
  readonly endpoint: string;
  readonly keys: { readonly p256dh: string; readonly auth: string };
}

@Injectable()
export class PushSubscriptionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tripwire: CrossTenantTripwire,
  ) {}

  /** A browser belongs to whoever signed in to it last. The one before hears nothing there. */
  create(
    tenantId: string,
    userId: string,
    { endpoint, keys: { p256dh, auth } }: Browser,
  ): Promise<PushSubscription> {
    if (!isPushService(endpoint))
      requireValid({
        pointer: '/endpoint',
        code: 'push_service',
        message: 'is not at the push service of a browser',
      });
    return this.prisma.unitOfWork(tenantId, async () => {
      const db = this.prisma.client;
      const row = await db.pushSubscription.upsert({
        where: { tenantId_endpoint: { tenantId, endpoint } },
        create: { tenantId, userId, endpoint, p256dh, auth },
        update: { userId, p256dh, auth },
      });
      const others = await db.pushSubscription.findMany({
        where: { userId, id: { not: row.id } },
        orderBy: { updatedAt: 'desc' },
        skip: PER_PERSON - 1,
        select: { id: true },
      });
      await db.pushSubscription.deleteMany({ where: { id: { in: others.map(({ id }) => id) } } });
      return row;
    });
  }

  remove(tenantId: string, userId: string, id: string): Promise<void> {
    return this.prisma.unitOfWork(tenantId, async () => {
      const { count } = await this.prisma.client.pushSubscription.deleteMany({
        where: { id, userId },
      });
      if (count === 0) throw await this.tripwire.notFound('push_subscriptions', id);
    });
  }
}
