/**
 * The money that came in and what it covers (KF-S6-PAY-001, -002, -003). Entries are added
 * and never changed: what an invoice, a payment or a guardian has is always a sum.
 *
 * CONCURRENCY (PAY-002). Whatever moves money in a nursery goes through `inTurn`: one at a
 * time, by a lock that ends with the transaction. So two payments cannot both see the same
 * balance as open. The triggers of the database would refuse the second one anyway.
 *
 * Those who wait in the same process wait before they take a connection. Otherwise a rush at
 * one nursery holds every connection of the pool, and the others get none.
 */
import { Injectable } from '@nestjs/common';
import { Money, type Currency } from '@kf/shared';

import type { Prisma } from '../../../generated/prisma/client.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { AppError } from '../../../shared-kernel/errors/app-error.ts';
import { getTenantStore } from '../../../shared-kernel/tenancy/tenant-context.ts';
import type { Allocation, Debt, Source } from '../domain/settle.ts';
import { CURRENCY } from '../domain/terms.ts';
import { OPEN } from './invoice-sight.ts';
import { lockInvoices, lockNumbers } from './locks.ts';

const ATTEMPTS = 3;

/** A payment that can still be used: no counter-entry, and none against it. */
const STANDS = { reversesId: null, reversedBy: null } as const satisfies Prisma.PaymentWhereInput;

const CHILD_NAME = { id: true, nameAr: true, nameEn: true } as const;
const WITH_CHILD = { child: { select: CHILD_NAME } } as const satisfies Prisma.InvoiceInclude;
export type OpenInvoiceRow = Prisma.InvoiceGetPayload<{ include: typeof WITH_CHILD }>;

@Injectable()
export class Ledger {
  /** The last one in the queue of each nursery. */
  private readonly last = new Map<string, Promise<unknown>>();

  constructor(private readonly prisma: PrismaService) {}

  /** A unit of work that moves money. */
  async inTurn<T>(tenantId: string, fn: () => Promise<T>): Promise<T> {
    const before = this.last.get(tenantId) ?? Promise.resolve();
    const mine = before.then(() => this.attempt(tenantId, fn));
    // Whoever is next waits for the end, however it ends.
    const over = mine.then(
      () => undefined,
      () => undefined,
    );
    this.last.set(tenantId, over);
    try {
      return await mine;
    } finally {
      if (this.last.get(tenantId) === over) this.last.delete(tenantId);
    }
  }

  /** It runs again when the database gives up on it. */
  private async attempt<T>(tenantId: string, fn: () => Promise<T>): Promise<T> {
    for (let attempt = 1; ; attempt += 1) {
      try {
        return await this.prisma.unitOfWork(tenantId, async () => {
          await lockNumbers('payments');
          return fn();
        });
      } catch (error) {
        if (!isConflict(error)) throw error;
        if (attempt >= ATTEMPTS)
          throw new AppError('VERSION_CONFLICT', {
            detail: 'Others were changing the same balance. Try again.',
            cause: error,
          });
      }
    }
  }

  /**
   * What the children of this guardian owe, in the order in which payments settle it. The
   * children who left are among them.
   */
  openInvoices(guardianId: string): Promise<OpenInvoiceRow[]> {
    return this.prisma.client.invoice.findMany({
      where: {
        ...OPEN,
        currency: CURRENCY,
        child: { deletedAt: null, guardians: { some: { guardianId } } },
      },
      include: WITH_CHILD,
      orderBy: [{ dueDate: 'asc' }, { sequence: 'asc' }],
    });
  }

  /** The same, locked until the end, as debts. */
  async debts(guardianId: string): Promise<Debt[]> {
    await lockInvoices((await this.openInvoices(guardianId)).map(({ id }) => id));
    return (await this.openInvoices(guardianId)).map((row) => ({
      invoiceId: row.id,
      balance: Money.of(row.balanceMinor, CURRENCY),
    }));
  }

  /** What is left of the payments of a guardian, the oldest first. Its sum is the credit. */
  async credit(guardianId: string): Promise<Source[]> {
    const rows = await this.prisma.client.payment.findMany({
      where: { ...STANDS, guardianId, currency: CURRENCY },
      select: { id: true, amountMinor: true, allocations: { select: { amountMinor: true } } },
      orderBy: [{ receivedAt: 'asc' }, { id: 'asc' }],
    });
    return rows
      .map((row) => ({
        paymentId: row.id,
        left: Money.of(row.amountMinor, CURRENCY).minus(netOf(row.allocations, CURRENCY)),
      }))
      .filter(({ left }) => left.isPositive);
  }

  /** What covers an invoice now, in the order in which it was put there. */
  async covering(invoiceId: string): Promise<Source[]> {
    const rows = await this.prisma.client.paymentAllocation.findMany({
      where: { invoiceId },
      select: { paymentId: true, amountMinor: true },
      orderBy: [{ createdAt: 'asc' }, { payment: { receivedAt: 'asc' } }, { id: 'asc' }],
    });
    return netBy(rows, ({ paymentId }) => paymentId).map(([paymentId, left]) => ({
      paymentId,
      left,
    }));
  }

  /** `initial`: with the payment itself, and not later out of its credit. */
  async add(allocations: readonly Allocation[], { initial = false } = {}): Promise<void> {
    if (allocations.length === 0) return;
    const { tenantId } = getTenantStore()!;
    await this.prisma.client.paymentAllocation.createMany({
      data: allocations.map(({ paymentId, invoiceId, amount }) => ({
        tenantId: tenantId!,
        paymentId,
        invoiceId,
        amountMinor: amount.minor,
        initial,
      })),
    });
  }
}

interface Entry {
  readonly amountMinor: number;
}
export const netOf = (entries: readonly Entry[], currency: Currency): Money =>
  Money.sum(
    entries.map(({ amountMinor }) => Money.of(amountMinor, currency)),
    currency,
  );

/** The entries of each key together, without those that were taken back. */
export function netBy<T extends Entry>(
  entries: readonly T[],
  key: (entry: T) => string,
): [string, Money][] {
  const groups = new Map<string, T[]>();
  for (const entry of entries) groups.set(key(entry), [...(groups.get(key(entry)) ?? []), entry]);
  return [...groups]
    .map(([id, group]): [string, Money] => [id, netOf(group, CURRENCY)])
    .filter(([, net]) => !net.isZero);
}

interface DatabaseError {
  readonly code?: string;
  readonly meta?: { readonly driverAdapterError?: { readonly cause?: { readonly kind?: string } } };
}
/** A deadlock, or a serialization failure. */
export function isConflict(error: unknown): boolean {
  const { code, meta } = (error ?? {}) as DatabaseError;
  return code === 'P2034' || meta?.driverAdapterError?.cause?.kind === 'TransactionWriteConflict';
}
