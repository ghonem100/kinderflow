/** The family hears about its invoices and receipts (KF-S6-BILL-008, -011). Worker process only. */
import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { DomainEvents, type DomainEvent } from '../../../shared-kernel/outbox/domain-events.ts';
import { ChildContactList } from '../../children/index.ts';
import { Notifier } from './notifier.ts';

@Injectable()
export class BillingNotices {
  constructor(
    events: DomainEvents,
    contacts: ChildContactList,
    notifier: Notifier,
    prisma: PrismaService,
  ) {
    const tellFamily = async (
      event: DomainEvent<'InvoiceIssued' | 'InvoiceOverdue' | 'CreditIssued'>,
    ) => {
      const { guardians } = await contacts.of(event.tenantId, event.data.child_id);
      return notifier.tell(
        'BILLING',
        event,
        guardians.map(({ userId }) => userId),
      );
    };
    events.on('InvoiceIssued', tellFamily);
    events.on('InvoiceOverdue', tellFamily);
    events.on('CreditIssued', tellFamily);
    // The receipt is for whoever paid.
    events.on('PaymentRecorded', async (event) => {
      const payer = await prisma.client.guardian.findFirst({
        where: { id: event.data.guardian_id, deletedAt: null },
        select: { userId: true },
      });
      return notifier.tell('BILLING', event, [payer?.userId ?? null]);
    });
  }
}
