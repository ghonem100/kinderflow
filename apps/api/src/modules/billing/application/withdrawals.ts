/**
 * A child who leaves has no fee plan from the next day on (KF-S6-BILL-005), and drafts that
 * were made before say so. What is issued stays, for a credit note. Worker process.
 */
import { Injectable } from '@nestjs/common';

import { DomainEvents } from '../../../shared-kernel/outbox/domain-events.ts';
import { dayOf } from '../../../shared-kernel/time/calendar.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { AssignmentStore } from './assignment-store.ts';
import { BILLED_CHILD, CycleReader } from './cycle-reader.ts';
import { InvoiceStore, lockCalculation, WITH_LINES } from './invoice-store.ts';

@Injectable()
export class Withdrawals {
  constructor(
    events: DomainEvents,
    assignments: AssignmentStore,
    private readonly prisma: PrismaService,
    private readonly cycles: CycleReader,
    private readonly store: InvoiceStore,
  ) {
    events.on('ChildWithdrawn', async ({ data, tenantId }) => {
      await lockCalculation(tenantId);
      await assignments.endWith(data.child_id, data.branch_id, dayOf(data.withdrawn_on));
      await this.recalculate(data.child_id);
    });
  }

  private async recalculate(childId: string): Promise<void> {
    const drafts = await this.prisma.client.invoice.findMany({
      where: { childId, status: 'DRAFT', kind: 'CYCLE' },
      include: WITH_LINES,
      orderBy: { cycle: 'asc' },
    });
    if (drafts.length === 0) return;
    const child = await this.prisma.client.child.findFirstOrThrow({
      where: { id: childId },
      select: BILLED_CHILD,
    });
    for (const draft of drafts) {
      const terms = await this.cycles.terms(await this.cycles.cycle(draft.cycle));
      const input = (await this.cycles.inputs(terms, [child])).get(childId);
      const previous = await this.store.previous([childId], draft.cycle);
      await this.store.recalculate(draft, child, input, previous.get(childId) ?? null);
    }
  }
}
