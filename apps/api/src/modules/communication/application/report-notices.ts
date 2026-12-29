/**
 * Who hears about daily reports. Worker process only. The family, that the report of a day
 * is there (KF-S4-FE-PAR-003). The owners, that somebody took reports along (SEC-DATA-001).
 */
import { Injectable } from '@nestjs/common';

import { DomainEvents } from '../../../shared-kernel/outbox/domain-events.ts';
import { ChildContactList } from '../../children/index.ts';
import { BranchLeads } from '../../iam/index.ts';
import { Notifier } from './notifier.ts';

@Injectable()
export class ReportNotices {
  constructor(
    events: DomainEvents,
    contacts: ChildContactList,
    leads: BranchLeads,
    notifier: Notifier,
  ) {
    events.on('ReportPublished', async (event) => {
      const { guardians } = await contacts.of(event.tenantId, event.data.child_id);
      const users = guardians.map(({ userId }) => userId);
      return notifier.tell('REPORTS', event, users);
    });
    events.on('ReportsExported', async (event) => {
      const owners = await leads.owners();
      const users = owners.map(({ userId }) => userId);
      return notifier.tell('REPORTS', event, [event.data.requested_by, ...users]);
    });
  }
}
