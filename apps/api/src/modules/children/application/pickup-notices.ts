/**
 * Tells the primary guardians by email that the pickup list changed (SEC-SAFE-003).
 * Worker process only. The notification centre takes over in Sprint 5.
 */
import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { mailLocale, Mailer } from '../../../shared-kernel/mail/mailer.ts';
import { DomainEvents, type DomainEvent } from '../../../shared-kernel/outbox/domain-events.ts';
import { ChildContactList } from './child-contacts.ts';

@Injectable()
export class PickupNotices {
  constructor(
    events: DomainEvents,
    private readonly prisma: PrismaService,
    private readonly contacts: ChildContactList,
    private readonly mailer: Mailer,
  ) {
    events.on('PickupListChanged', (event) => this.tell(event));
  }

  private async tell({ data, tenantId }: DomainEvent<'PickupListChanged'>) {
    // A removed entry is still there.
    const pickup = await this.prisma.client.authorizedPickup.findFirst({
      where: { id: data.pickup_id, childId: data.child_id },
      select: { fullName: true, approvedAt: true },
    });
    if (!pickup) return;
    const { child, nursery, guardians } = await this.contacts.of(tenantId, data.child_id);
    // An addition that is approved already needs no second look.
    const waiting = data.change !== 'removed' && pickup.approvedAt === null;
    return () =>
      Promise.all(
        guardians.flatMap(({ fullName: name, email, isPrimary, locale }) =>
          email === null || !isPrimary
            ? []
            : [
                this.mailer.send({
                  template: 'pickup-list-changed',
                  to: email,
                  locale: mailLocale(locale),
                  params: {
                    name,
                    nursery,
                    child,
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
