/**
 * What the invoices of a branch came to as each day ended, for the daily figures
 * (KF-S7-ANLY-002; BRD §8.1). Worked out from what moved an invoice and when, so a day of the
 * past gives the same answer today as it did then.
 *
 * Days are those of the nursery, as for every other question about invoices.
 */
import { Injectable } from '@nestjs/common';
import { OVERDUE_BUCKET, type OverdueBucket } from '@kf/contracts';

import { Prisma } from '../../../generated/prisma/client.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { rawSql } from '../../../shared-kernel/database/raw.ts';
import { dayOf, spansOf, type DaySpan } from '../../../shared-kernel/time/calendar.ts';
import { bucketOf } from '../domain/aging.ts';
import { cycleBefore, cycleOfDay } from '../domain/cycle.ts';

export interface CycleSums {
  /** The invoices of the cycle, less credit notes. */
  readonly billed: bigint;
  readonly paid: bigint;
}
export interface OpenBalance {
  readonly balance: bigint;
  readonly invoices: number;
}
/** Sums in minor units. */
export interface DayMoney {
  readonly issued: bigint;
  readonly credited: bigint;
  readonly collected: bigint;
  readonly cycle: CycleSums;
  readonly previousCycle: CycleSums;
  readonly open: Readonly<Record<OverdueBucket, OpenBalance>>;
}

/** What moves the balance of an invoice. Paid and credited are below zero. */
const moves = (which: Prisma.Sql): Prisma.Sql => Prisma.sql`
  SELECT i.id AS invoice_id, i.due_date, i.cycle, 'issued' AS kind, i.issued_at AS at,
         i.total_minor AS amount
    FROM invoices i WHERE i.status <> 'DRAFT' AND ${which}
  UNION ALL
  SELECT i.id, i.due_date, i.cycle, 'paid', a.created_at, -a.amount_minor
    FROM invoices i
    JOIN payment_allocations a ON a.tenant_id = i.tenant_id AND a.invoice_id = i.id
   WHERE ${which}
  UNION ALL
  SELECT i.id, i.due_date, i.cycle, 'credited', n.decided_at, -n.amount_minor
    FROM invoices i
    JOIN credit_notes n ON n.tenant_id = i.tenant_id AND n.invoice_id = i.id
   WHERE n.status = 'APPROVED' AND ${which}`;

const spans = (days: readonly DaySpan[]): Prisma.Sql => Prisma.sql`
  unnest(${days.map(({ date }) => date)}::date[],
         ${days.map(({ start }) => start.toISOString())}::timestamptz[],
         ${days.map(({ end }) => end.toISOString())}::timestamptz[]) AS d(date, starts, ends)`;

@Injectable()
export class MoneyFacts {
  constructor(private readonly prisma: PrismaService) {}

  /** In a unit of work. */
  async of(branchId: string, dates: readonly string[]): Promise<ReadonlyMap<string, DayMoney>> {
    const settings = await this.prisma.client.tenantSettings.findFirstOrThrow();
    const days = spansOf(settings.timezone, dates);
    const flows = await this.flows(branchId, days);
    const open = await this.open(branchId, days);
    const months = new Map(
      dates.map((date) => [date, cycleOfDay(date, settings.billingCycleDay).current]),
    );
    const sums = await this.cycles(branchId, days, months);
    return new Map(
      dates.map((date) => {
        const month = months.get(date)!;
        return [
          date,
          {
            issued: flows.get(`${date} issued`) ?? 0n,
            // Both count what was taken off, and are asked for as a positive amount.
            credited: -(flows.get(`${date} credited`) ?? 0n),
            collected: -(flows.get(`${date} paid`) ?? 0n),
            cycle: sums(date, month),
            previousCycle: sums(date, cycleBefore(month)),
            open: open(date),
          },
        ];
      }),
    );
  }

  private async flows(
    branchId: string,
    days: readonly DaySpan[],
  ): Promise<ReadonlyMap<string, bigint>> {
    const rows = await rawSql().$queryRaw<{ date: string; kind: string; amount: bigint }[]>`
      SELECT d.date::text AS date, m.kind, sum(m.amount)::bigint AS amount
        FROM ${spans(days)}
        JOIN (${moves(ofBranch(branchId))}) m ON m.at >= d.starts AND m.at < d.ends
       GROUP BY d.date, m.kind`;
    return new Map(rows.map(({ date, kind, amount }) => [`${date} ${kind}`, amount]));
  }

  private async cycles(
    branchId: string,
    days: readonly DaySpan[],
    months: ReadonlyMap<string, string>,
  ): Promise<(date: string, month: string) => CycleSums> {
    const wanted = [...new Set([...months.values()].flatMap((it) => [it, cycleBefore(it)]))];
    const which = Prisma.sql`${ofBranch(branchId)} AND i.cycle = ANY (${wanted})`;
    const rows = await rawSql().$queryRaw<
      { date: string; cycle: string; billed: bigint | null; paid: bigint | null }[]
    >`
      SELECT d.date::text AS date, m.cycle::text AS cycle,
             (sum(m.amount) FILTER (WHERE m.kind <> 'paid'))::bigint AS billed,
             (-sum(m.amount) FILTER (WHERE m.kind = 'paid'))::bigint AS paid
        FROM ${spans(days)} JOIN (${moves(which)}) m ON m.at < d.ends
       GROUP BY d.date, m.cycle`;
    const found = new Map(
      rows.map(({ date, cycle, billed, paid }) => [
        `${date} ${cycle}`,
        { billed: billed ?? 0n, paid: paid ?? 0n },
      ]),
    );
    return (date, month) => found.get(`${date} ${month}`) ?? { billed: 0n, paid: 0n };
  }

  /** One row for each due date, so that `bucketOf` stays the only place that knows the ages. */
  private async open(
    branchId: string,
    days: readonly DaySpan[],
  ): Promise<(date: string) => DayMoney['open']> {
    // What was settled before the first day and did not move since is zero on all of them.
    const which = Prisma.sql`${ofBranch(branchId)}
      AND (i.balance_minor > 0 OR i.updated_at >= ${days[0]!.start})`;
    const rows = await rawSql().$queryRaw<
      { date: string; due: string; balance: bigint; invoices: number }[]
    >`
      SELECT o.date::text AS date, o.due_date::text AS due,
             sum(o.balance)::bigint AS balance, count(*)::int AS invoices
        FROM (SELECT d.date, m.invoice_id, m.due_date, sum(m.amount) AS balance
                FROM ${spans(days)} JOIN (${moves(which)}) m ON m.at < d.ends
               GROUP BY d.date, m.invoice_id, m.due_date) o
       WHERE o.balance > 0
       GROUP BY o.date, o.due_date`;
    return (date) => {
      const some = rows
        .filter((row) => row.date === date)
        .map((row) => ({ ...row, bucket: bucketOf(dayOf(row.due), dayOf(date)) }));
      return Object.fromEntries(
        OVERDUE_BUCKET.map((bucket) => {
          const its = some.filter((row) => row.bucket === bucket);
          return [
            bucket,
            {
              balance: its.reduce((sum, row) => sum + row.balance, 0n),
              invoices: its.reduce((sum, row) => sum + row.invoices, 0),
            },
          ];
        }),
      ) as unknown as DayMoney['open'];
    };
  }
}

const ofBranch = (branchId: string): Prisma.Sql => Prisma.sql`i.branch_id = ${branchId}::uuid`;
