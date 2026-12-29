/** The family hears about its invoices (KF-S6-BILL-008). Worker process only. */
import { Injectable } from '@nestjs/common';

import { DomainEvents } from '../../../shared-kernel/outbox/domain-events.ts';
import { ChildContactList } from '../../children/index.ts';
import { Notifier } from './notifier.ts';

@Injectable()
export class BillingNotices {
  constructor(events: DomainEvents, contacts: ChildContactList, notifier: Notifier) {
    events.on('InvoiceIssued', async (event) => {
      const { guardians } = await contacts.of(event.tenantId, event.data.child_id);
      return notifier.tell(
        'BILLING',
        event,
        guardians.map(({ userId }) => userId),
      );
    });
  }
}
