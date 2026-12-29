/** A child who leaves has no fee plan from the next day on (KF-S6-BILL-005). Worker process. */
import { Injectable } from '@nestjs/common';

import { DomainEvents } from '../../../shared-kernel/outbox/domain-events.ts';
import { dayOf } from '../../../shared-kernel/time/calendar.ts';
import { AssignmentStore } from './assignment-store.ts';

@Injectable()
export class Withdrawals {
  constructor(events: DomainEvents, assignments: AssignmentStore) {
    events.on('ChildWithdrawn', async ({ data }) => {
      await assignments.endWith(data.child_id, data.branch_id, dayOf(data.withdrawn_on));
    });
  }
}
