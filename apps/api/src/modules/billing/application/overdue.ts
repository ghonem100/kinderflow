/**
 * What happens to an invoice that nobody paid in time (KF-S6-BILL-009; BR-10). Worker
 * process. It becomes overdue on the day after the due date, on the calendar of the nursery.
 * The family is told then, and again after the days that the nursery chose.
 *
 * A late fee is off unless the nursery turned it on. It never changes the invoice: it is a
 * draft of its own, once for each overdue invoice, and the accountant issues it or not.
 */
import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import { Money, WHOLE_BP } from '@kf/shared';
import { PinoLogger } from 'nestjs-pino';

import type { Invoice, TenantSettings } from '../../../generated/prisma/client.ts';
import { runWithAuditContext } from '../../../shared-kernel/audit/audit-context.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { Outbox } from '../../../shared-kernel/outbox/outbox.ts';
import { QueueRegistry } from '../../../shared-kernel/queue/queue.registry.ts';
import { todayIn } from '../../../shared-kernel/time/calendar.ts';
import { daysSince } from '../domain/aging.ts';
import { NO_SNAPSHOT, type Line } from '../domain/invoice.ts';
import { reminderFor } from '../domain/reminders.ts';
import { currencyOf, InvoiceStore } from './invoice-store.ts';
import { OPEN } from './invoice-sight.ts';
import { Ledger } from './ledger.ts';
import { lockInvoices } from './locks.ts';
import { NurseryClock } from './nursery-clock.ts';

export const REMINDERS_QUEUE = 'reminders';
const LOOK = 'overdue-invoices';
/** Nurseries live in different time zones, so there is no one nightly hour. */
const EVERY_MS = 15 * 60_000;
const AT_ONCE = 50;

@Injectable()
export class OverdueInvoices implements OnApplicationBootstrap {
  constructor(
    private readonly queues: QueueRegistry,
    private readonly prisma: PrismaService,
    private readonly ledger: Ledger,
    private readonly store: InvoiceStore,
    private readonly clock: NurseryClock,
    private readonly outbox: Outbox,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(OverdueInvoices.name);
  }

  async onApplicationBootstrap(): Promise<void> {
    this.queues.registerWorker(REMINDERS_QUEUE, () => this.tick());
    await this.queues
      .queue(REMINDERS_QUEUE)
      .upsertJobScheduler(
        LOOK,
        { every: EVERY_MS },
        { name: LOOK, data: {}, opts: { removeOnComplete: true } },
      );
  }

  /** The next tick is the retry. */
  private async tick(): Promise<void> {
    await this.look().catch((err: unknown) =>
      this.logger.error({ err }, 'overdue invoices could not be found; trying again'),
    );
  }

  /** Safe to run at any time, twice, or by two workers. */
  async look(now = new Date()): Promise<void> {
    const tenants = await this.prisma.base.$queryRaw<{ id: string }[]>`
      SELECT due_invoice_tenants() AS id`;
    for (const { id } of tenants)
      // A nursery with a problem must not hold up the others.
      await runWithAuditContext({ actorId: null, traceId: `overdue-${id}`, ip: null }, () =>
        this.inNursery(id, now),
      ).catch((err: unknown) =>
        this.logger.error({ err, tenantId: id }, 'overdue invoices of a nursery failed'),
      );
  }

  private async inNursery(tenantId: string, now: Date): Promise<void> {
    const { settings, ids } = await this.prisma.unitOfWork(tenantId, async () => {
      const found = await this.clock.settings();
      const late = await this.prisma.client.invoice.findMany({
        where: { ...OPEN, dueDate: { lt: todayIn(found.timezone, now) } },
        select: { id: true },
        orderBy: { id: 'asc' },
      });
      return { settings: found, ids: late.map(({ id }) => id) };
    });
    for (let at = 0; at < ids.length; at += AT_ONCE) {
      const some = ids.slice(at, at + AT_ONCE);
      await this.ledger.inTurn(tenantId, async () => {
        await lockInvoices(some);
        // Somebody may have paid since.
        const rows = await this.prisma.client.invoice.findMany({
          where: { ...OPEN, id: { in: some } },
          orderBy: { id: 'asc' },
        });
        for (const row of rows) await this.handle(row, settings, now);
      });
    }
  }

  private async handle(row: Invoice, settings: TenantSettings, now: Date): Promise<void> {
    const days = daysSince(row.dueDate!, todayIn(settings.timezone, now));
    const about = {
      invoice_id: row.id,
      child_id: row.childId,
      branch_id: row.branchId,
      days_overdue: days,
    };
    if (row.overdueSince === null) {
      await this.prisma.client.invoice.updateMany({
        where: { id: row.id },
        data: { overdueSince: now },
      });
      await this.outbox.publish('InvoiceOverdue', { ...about, is_reminder: false });
    } else {
      const toldOn = daysSince(row.dueDate!, todayIn(settings.timezone, row.overdueSince));
      const day = reminderFor(days, settings.billingReminderDays, toldOn);
      if (day !== null)
        await this.outbox.publishOnce(`${row.id}:${day}`, 'InvoiceOverdue', {
          ...about,
          is_reminder: true,
        });
    }
    await this.charge(row, days, settings);
  }

  /** AC2: a record of its own, and never a change to the total. */
  private async charge(row: Invoice, days: number, settings: TenantSettings): Promise<void> {
    if (settings.lateFeeType === null || row.kind !== 'CYCLE' || row.lateFeeAt !== null) return;
    if (days <= (settings.lateFeeGraceDays ?? 0)) return;
    const currency = currencyOf(row);
    const base = Money.of(row.balanceMinor, currency);
    const rateBp = settings.lateFeeType === 'PERCENTAGE' ? settings.lateFeeRateBp : null;
    const amount =
      rateBp === null
        ? Money.of(settings.lateFeeAmountMinor ?? 0, currency)
        : base.share(rateBp, WHOLE_BP);
    if (!amount.isPositive) return;
    const line: Line = {
      type: 'PENALTY',
      description: {
        ar: `غرامة تأخير عن الفاتورة ${row.number}`,
        en: `Late fee for invoice ${row.number}`,
      },
      amount,
      reason: null,
      componentId: null,
      snapshot: { ...NO_SNAPSHOT, base_minor: base.minor, rate_bp: rateBp },
    };
    await this.store.create(
      { id: row.childId, branchId: row.branchId },
      { month: row.cycle, from: row.periodFrom, to: row.periodTo },
      [line],
      { lateFeeForId: row.id },
    );
    await this.prisma.client.invoice.updateMany({
      where: { id: row.id },
      data: { lateFeeAt: new Date() },
    });
  }
}
