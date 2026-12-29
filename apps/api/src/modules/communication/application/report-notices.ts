/**
 * The family hears that the report of a day is there (KF-S4-FE-PAR-003). Worker process only.
 */
import { Injectable } from '@nestjs/common';

import { DomainEvents } from '../../../shared-kernel/outbox/domain-events.ts';
import { ChildContactList } from '../../children/index.ts';
import { Notifier } from './notifier.ts';

@Injectable()
export class ReportNotices {
  constructor(events: DomainEvents, contacts: ChildContactList, notifier: Notifier) {
    events.on('ReportPublished', async (event) => {
      const { guardians } = await contacts.of(event.tenantId, event.data.child_id);
      const users = guardians.map(({ userId }) => userId);
      return notifier.tell('REPORTS', event, users);
    });
  }
}
