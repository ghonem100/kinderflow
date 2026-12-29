/** What a person was told, for that person only (API Contract §2.12). */
import { Injectable } from '@nestjs/common';

import type { Notification, Prisma } from '../../../generated/prisma/client.ts';
import type { Access } from '../../../shared-kernel/auth/access.ts';
import { CrossTenantTripwire } from '../../../shared-kernel/auth/tripwire.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { requireValid } from '../../../shared-kernel/database/versioned.ts';
import type { Keyset } from '../../../shared-kernel/http/pagination.ts';
import { ChildAccess } from '../../children/index.ts';

export interface Notice {
  readonly id: string;
  readonly notification: Notification;
  /** Null when it is about no child, or about one that the reader reaches no more. */
  readonly child: { readonly id: string; readonly nameAr: string; readonly nameEn: string } | null;
}

const childIn = ({ data }: Notification): string | null => {
  const id = (data as { child_id?: unknown }).child_id;
  return typeof id === 'string' ? id : null;
};

@Injectable()
export class InboxService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly children: ChildAccess,
    private readonly tripwire: CrossTenantTripwire,
  ) {}

  /** Newest first. */
  list(
    tenantId: string,
    access: Access,
    { unread, unacknowledged }: { readonly unread: boolean; readonly unacknowledged: boolean },
    { after, take }: Keyset,
  ): Promise<Notice[]> {
    return this.prisma.unitOfWork(tenantId, async () => {
      const rows = await this.prisma.client.notification.findMany({
        where: {
          ...inboxOf(access.userId),
          ...(unread && { readAt: null }),
          ...(unacknowledged && UNACKNOWLEDGED),
          ...(after === null ? {} : { id: { lt: after } }),
        },
        orderBy: { id: 'desc' },
        take,
      });
      return this.withChildren(access, rows);
    });
  }

  private async withChildren(access: Access, rows: readonly Notification[]): Promise<Notice[]> {
    const ids = rows.map(childIn).filter((id) => id !== null);
    const children = await this.prisma.client.child.findMany({
      where: { AND: [this.children.scope(access), { id: { in: ids } }] },
      select: { id: true, nameAr: true, nameEn: true },
    });
    const byId = new Map(children.map((child) => [child.id, child]));
    return rows.map((notification) => ({
      id: notification.id,
      notification,
      child: byId.get(childIn(notification) ?? '') ?? null,
    }));
  }

  counts(
    tenantId: string,
    userId: string,
  ): Promise<{ readonly unread_count: number; readonly unacknowledged_count: number }> {
    return this.prisma.unitOfWork(tenantId, async () => {
      const count = (where: Prisma.NotificationWhereInput) =>
        this.prisma.client.notification.count({ where: { ...inboxOf(userId), ...where } });
      return {
        unread_count: await count({ readAt: null }),
        unacknowledged_count: await count(UNACKNOWLEDGED),
      };
    });
  }

  /** A safety alert stays on top until then (KF-S5-NOTIF-004). The first time counts. */
  acknowledge(tenantId: string, access: Access, id: string): Promise<Notice> {
    return this.prisma.unitOfWork(tenantId, async () => {
      const db = this.prisma.client;
      const mine = { ...inboxOf(access.userId), id };
      const row = await db.notification.findFirst({ where: mine });
      if (!row) throw await this.tripwire.notFound('notifications', id);
      if (row.category !== 'SAFETY')
        requireValid({
          pointer: '/id',
          code: 'category',
          message: 'only a safety alert is acknowledged',
        });
      const now = new Date();
      await db.notification.updateMany({
        where: { ...mine, acknowledgedAt: null },
        data: { acknowledgedAt: now },
      });
      await db.notification.updateMany({ where: { ...mine, readAt: null }, data: { readAt: now } });
      const rows = await db.notification.findMany({ where: mine });
      return (await this.withChildren(access, rows))[0]!;
    });
  }

  /** An id that is not the caller's is passed over. The first time counts. */
  markRead(tenantId: string, userId: string, ids: readonly string[]): Promise<void> {
    return this.prisma.unitOfWork(tenantId, async () => {
      await this.prisma.client.notification.updateMany({
        where: { ...inboxOf(userId), id: { in: [...ids] }, readAt: null },
        data: { readAt: new Date() },
      });
    });
  }
}

const inboxOf = (userId: string) => ({ userId, channel: 'IN_APP' as const });
const UNACKNOWLEDGED = { category: 'SAFETY' as const, acknowledgedAt: null };
