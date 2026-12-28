/**
 * Tells the primary guardians by email that the pickup list changed (SEC-SAFE-003).
 * Worker process only. The notification centre takes over in Sprint 5.
 */
import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { mailLocale, Mailer } from '../../../shared-kernel/mail/mailer.ts';
import { DomainEvents, type DomainEvent } from '../../../shared-kernel/outbox/domain-events.ts';

@Injectable()
export class PickupNotices {
  constructor(
    events: DomainEvents,
    private readonly prisma: PrismaService,
    private readonly mailer: Mailer,
  ) {
    events.on('PickupListChanged', (event) => this.tell(event));
  }

  private async tell({ data, tenantId }: DomainEvent<'PickupListChanged'>) {
    const db = this.prisma.client;
    const [pickup, links, nursery] = [
      // A removed entry is still there.
      await db.authorizedPickup.findFirst({
        where: { id: data.pickup_id, childId: data.child_id },
        select: { fullName: true, approvedAt: true, child: true },
      }),
      await db.childGuardian.findMany({
        where: { childId: data.child_id, isPrimary: true, guardian: { deletedAt: null } },
        select: {
          guardian: {
            select: { fullName: true, email: true, user: { select: { locale: true } } },
          },
        },
        orderBy: { id: 'asc' },
      }),
      await db.organization.findFirstOrThrow({
        where: { id: tenantId },
        select: { nameAr: true, nameEn: true, settings: { select: { locale: true } } },
      }),
    ];
    if (!pickup) return;
    const { child } = pickup;
    // An addition that is approved already needs no second look.
    const waiting = data.change !== 'removed' && pickup.approvedAt === null;
    return () =>
      Promise.all(
        links.flatMap(({ guardian }) =>
          guardian.email === null
            ? []
            : [
                this.mailer.send({
                  template: 'pickup-list-changed',
                  to: guardian.email,
                  locale: mailLocale(guardian.user?.locale ?? nursery.settings?.locale),
                  params: {
                    name: guardian.fullName,
                    nursery: { ar: nursery.nameAr, en: nursery.nameEn },
                    child: { ar: child.nameAr, en: child.nameEn },
                    person: pickup.fullName,
                    change: data.change,
                    waiting,
                  },
                }),
              ],
        ),
      );
  }
}
