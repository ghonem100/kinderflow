/**
 * The rows of each kind of export (KF-S7-ANLY-005). Every one of them is limited to the
 * branches of the request, `null` being the whole nursery. Days go by the calendar of the
 * branch, and money and the audit log by that of the nursery, as in the daily figures.
 */
import { Injectable } from '@nestjs/common';

import type { DataExport } from '../../../generated/prisma/client.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { rawSql } from '../../../shared-kernel/database/raw.ts';
import type { Cell, Table } from '../../../shared-kernel/files/table.ts';
import { dayOf, daysLater, isoDay, startOfDay } from '../../../shared-kernel/time/calendar.ts';
import { UserNames } from '../../iam/index.ts';
import type { AnyExportKind } from '../domain/exports.ts';

interface Period {
  readonly from: string;
  readonly to: string;
  /** The same in time, on the clock of the nursery. `ends` is not included. */
  readonly starts: string;
  readonly ends: string;
  readonly branches: string[] | null;
}
type Row = Record<string, Cell>;

const AT_ONCE = 500;
/** Of the daily figures. The rest of them is money, in the smallest unit of the currency. */
const COUNTS = [
  ...['date', 'branch_ar', 'branch_en', 'enrolled', 'capacity', 'present'],
  ...['reports_published', 'reports_opened', 'incidents'],
];

/** An empty table has a head too, so it does not come from the rows. */
const HEADS = {
  attendance: [
    ...['date', 'child_ar', 'child_en', 'branch_ar', 'branch_en', 'classroom_ar', 'classroom_en'],
    ...['first_check_in', 'last_check_out', 'late_by_minutes', 'day_status', 'needs_review'],
  ],
  children: [
    ...['child_ar', 'child_en', 'date_of_birth', 'branch_ar', 'branch_en'],
    ...['classroom_ar', 'classroom_en', 'status', 'enrolled_on', 'withdrawn_on'],
  ],
  invoices: [
    ...['number', 'kind', 'status', 'cycle', 'child_ar', 'child_en', 'branch_ar', 'branch_en'],
    ...['issued_on', 'due_date', 'currency', 'subtotal', 'discount', 'adjustment', 'total'],
    ...['paid', 'credited', 'balance'],
  ],
  payments: [
    ...['number', 'received_on', 'guardian', 'method', 'reference', 'currency', 'amount'],
    ...['reverses', 'reason'],
  ],
  kpis: [
    ...COUNTS,
    ...['issued', 'credited', 'collected', 'cycle_billed', 'cycle_paid', 'not_due'],
    ...['days_1_30', 'days_31_60', 'days_61_90', 'days_over_90'],
  ],
  audit_log: [
    ...['occurred_at', 'action', 'actor', 'actor_id', 'entity_type', 'entity_id', 'branch_id'],
    ...['changes', 'ip', 'trace_id', 'break_glass_id'],
  ],
} as const satisfies Partial<Record<AnyExportKind, readonly string[]>>;

const REPORT_HEAD = [
  ...['date', 'child_ar', 'child_en', 'branch_ar', 'branch_en', 'classroom_ar', 'classroom_en'],
  ...['report_ar', 'report_en', 'approved_by', 'approved_at', 'published_at'],
];

@Injectable()
export class ExportTables {
  constructor(
    private readonly prisma: PrismaService,
    private readonly users: UserNames,
  ) {}

  async of(tenantId: string, row: DataExport): Promise<Table> {
    const kind = row.kind as AnyExportKind;
    if (kind === 'daily_reports') return this.reports(tenantId, row);
    const rows = await this.prisma.unitOfWork(tenantId, async () => {
      const period = await this.periodOf(row);
      switch (kind) {
        case 'attendance':
          return attendance(period);
        case 'children':
          return children(period);
        case 'invoices':
          return invoices(period);
        case 'payments':
          return payments(period);
        case 'kpis':
          return kpis(period);
        case 'audit_log':
          return auditLog(period, row);
      }
    });
    const all: readonly string[] = HEADS[kind];
    const head = kind === 'kpis' && !row.withMoney ? COUNTS : all;
    return { head, rows: rows.map((it) => head.map((name) => it[name]!)) };
  }

  private async periodOf({ fromDay, toDay, ...row }: DataExport): Promise<Period> {
    const settings = await this.prisma.client.tenantSettings.findFirst();
    const zone = settings?.timezone ?? 'UTC';
    const [from, to] = [isoDay(fromDay), isoDay(toDay)];
    return {
      from,
      to,
      starts: startOfDay(zone, fromDay).toISOString(),
      ends: startOfDay(zone, dayOf(daysLater(to, 1))).toISOString(),
      branches: branchesOf(row),
    };
  }

  /** Only what a person approved (BR-13), oldest first. */
  private async reports(tenantId: string, row: DataExport): Promise<Table> {
    const branches = branchesOf(row);
    const rows: Cell[][] = [];
    for (let after: string | null = null; ;) {
      const page = await this.prisma.unitOfWork(tenantId, async () => {
        const reports = await this.prisma.client.dailyReport.findMany({
          where: {
            status: 'PUBLISHED',
            date: { gte: row.fromDay, lte: row.toDay },
            ...(branches !== null && { branchId: { in: branches } }),
            ...(after !== null && { id: { gt: after } }),
          },
          include: {
            child: { select: { nameAr: true, nameEn: true } },
            branch: { select: { nameAr: true, nameEn: true } },
            classroom: { select: { nameAr: true, nameEn: true } },
          },
          orderBy: { id: 'asc' },
          take: AT_ONCE,
        });
        const names = await this.users.of(reports.map((report) => report.approvedBy!));
        return reports.map((report) => ({ report, approver: names.get(report.approvedBy!) }));
      });
      for (const { report, approver } of page)
        rows.push([
          isoDay(report.date),
          ...[report.child, report.branch, report.classroom].flatMap((it) => [
            it.nameAr,
            it.nameEn,
          ]),
          report.contentAr,
          report.contentEn,
          approver ?? null,
          report.approvedAt!.toISOString(),
          report.publishedAt!.toISOString(),
        ]);
      after = page.at(-1)?.report.id ?? null;
      if (page.length < AT_ONCE) break;
    }
    rows.sort(([a], [b]) => (a! < b! ? -1 : a! > b! ? 1 : 0));
    return { head: REPORT_HEAD, rows };
  }
}

const branchesOf = ({
  branchId,
  branchIds,
}: Pick<DataExport, 'branchId' | 'branchIds'>): string[] | null => {
  if (branchId !== null) return [branchId];
  return branchIds.length > 0 ? branchIds : null;
};

/** What counts after every correction, by the clock of the branch. */
const attendance = ({ from, to, branches }: Period) => rawSql().$queryRaw<Row[]>`
  SELECT d.date::text AS date, c.name_ar AS child_ar, c.name_en AS child_en,
         b.name_ar AS branch_ar, b.name_en AS branch_en,
         r.name_ar AS classroom_ar, r.name_en AS classroom_en,
         to_char(e.first_in AT TIME ZONE b.timezone, 'HH24:MI') AS first_check_in,
         to_char(e.last_out AT TIME ZONE b.timezone, 'HH24:MI') AS last_check_out,
         e.late AS late_by_minutes, d.status::text AS day_status, d.needs_review
    FROM attendance_days d
    JOIN children c ON c.id = d.child_id
    JOIN branches b ON b.id = d.branch_id
    LEFT JOIN classrooms r ON r.id = d.classroom_id
    CROSS JOIN LATERAL (
      SELECT min(occurred_at) FILTER (WHERE direction = 'CHECK_IN') AS first_in,
             max(occurred_at) FILTER (WHERE direction = 'CHECK_OUT') AS last_out,
             max(late_by_minutes) AS late
        FROM attendance_entries
       WHERE tenant_id = d.tenant_id AND attendance_day_id = d.id) e
   WHERE d.date BETWEEN ${from}::date AND ${to}::date
     AND (${branches}::uuid[] IS NULL OR d.branch_id = ANY (${branches}::uuid[]))
     AND e.first_in IS NOT NULL
   ORDER BY d.date, b.id, c.name_ar, c.id`;

/** Who was in care on a day of the period, a paused child included. */
const children = ({ from, to, branches }: Period) => rawSql().$queryRaw<Row[]>`
  SELECT c.name_ar AS child_ar, c.name_en AS child_en, c.date_of_birth::text AS date_of_birth,
         b.name_ar AS branch_ar, b.name_en AS branch_en,
         r.name_ar AS classroom_ar, r.name_en AS classroom_en, c.status::text AS status,
         c.enrolled_on::text AS enrolled_on, c.withdrawn_on::text AS withdrawn_on
    FROM children c
    JOIN branches b ON b.id = c.branch_id
    LEFT JOIN classrooms r ON r.id = c.classroom_id
   WHERE c.deleted_at IS NULL AND c.enrolled_on <= ${to}::date
     AND (c.withdrawn_on IS NULL OR c.withdrawn_on >= ${from}::date)
     AND (${branches}::uuid[] IS NULL OR c.branch_id = ANY (${branches}::uuid[]))
   ORDER BY b.id, c.name_ar, c.id`;

/** By the day of issue. Drafts are nobody's debt yet. */
const invoices = ({ starts, ends, branches }: Period) => rawSql().$queryRaw<Row[]>`
  SELECT i.number, i.kind::text AS kind, i.status::text AS status, i.cycle,
         c.name_ar AS child_ar, c.name_en AS child_en,
         b.name_ar AS branch_ar, b.name_en AS branch_en,
         to_char(i.issued_at AT TIME ZONE coalesce(s.timezone, 'UTC'), 'YYYY-MM-DD') AS issued_on,
         i.due_date::text AS due_date, i.currency,
         i.subtotal_minor / 100.0::float8 AS subtotal, i.discount_minor / 100.0::float8 AS discount,
         i.adjustment_minor / 100.0::float8 AS adjustment, i.total_minor / 100.0::float8 AS total,
         i.paid_minor / 100.0::float8 AS paid, i.credited_minor / 100.0::float8 AS credited,
         i.balance_minor / 100.0::float8 AS balance
    FROM invoices i
    JOIN children c ON c.id = i.child_id
    JOIN branches b ON b.id = i.branch_id
    LEFT JOIN tenant_settings s ON s.tenant_id = i.tenant_id
   WHERE i.status <> 'DRAFT'
     AND i.issued_at >= ${starts}::timestamptz AND i.issued_at < ${ends}::timestamptz
     AND (${branches}::uuid[] IS NULL OR i.branch_id = ANY (${branches}::uuid[]))
   ORDER BY i.sequence`;

/** A payment is the guardian's. It is of a branch when an invoice of that branch got some of it. */
const payments = ({ starts, ends, branches }: Period) => rawSql().$queryRaw<Row[]>`
  SELECT p.number,
         to_char(p.received_at AT TIME ZONE coalesce(s.timezone, 'UTC'), 'YYYY-MM-DD') AS received_on,
         g.full_name AS guardian, p.method::text AS method, p.reference, p.currency,
         p.amount_minor / 100.0::float8 AS amount, o.number AS reverses, p.reason
    FROM payments p
    JOIN guardians g ON g.id = p.guardian_id
    LEFT JOIN payments o ON o.id = p.reverses_id
    LEFT JOIN tenant_settings s ON s.tenant_id = p.tenant_id
   WHERE p.received_at >= ${starts}::timestamptz AND p.received_at < ${ends}::timestamptz
     AND (${branches}::uuid[] IS NULL OR EXISTS (
       SELECT 1 FROM payment_allocations a JOIN invoices i ON i.id = a.invoice_id
        WHERE a.payment_id IN (p.id, p.reverses_id) AND i.branch_id = ANY (${branches}::uuid[])))
   ORDER BY p.sequence`;

const kpis = ({ from, to, branches }: Period) => rawSql().$queryRaw<Row[]>`
  SELECT k.date::text AS date, b.name_ar AS branch_ar, b.name_en AS branch_en,
         k.enrolled, k.capacity, k.present, k.reports_published, k.reports_opened, k.incidents,
         k.issued_minor / 100.0::float8 AS issued, k.credited_minor / 100.0::float8 AS credited,
         k.collected_minor / 100.0::float8 AS collected,
         k.cycle_billed_minor / 100.0::float8 AS cycle_billed,
         k.cycle_paid_minor / 100.0::float8 AS cycle_paid,
         k.not_due_minor / 100.0::float8 AS not_due,
         k.days_1_30_minor / 100.0::float8 AS days_1_30,
         k.days_31_60_minor / 100.0::float8 AS days_31_60,
         k.days_61_90_minor / 100.0::float8 AS days_61_90,
         k.days_over_90_minor / 100.0::float8 AS days_over_90
    FROM kpi_daily_snapshots k JOIN branches b ON b.id = k.branch_id
   WHERE k.date BETWEEN ${from}::date AND ${to}::date
     AND (${branches}::uuid[] IS NULL OR k.branch_id = ANY (${branches}::uuid[]))
   ORDER BY k.date, b.id`;

const auditLog = ({ starts, ends }: Period, { entityType, actorId }: DataExport) =>
  rawSql().$queryRaw<Row[]>`
  SELECT to_char(l.occurred_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS occurred_at,
         l.action, u.full_name AS actor, l.actor_id::text AS actor_id, l.entity_type,
         l.entity_id::text AS entity_id, l.branch_id::text AS branch_id, l.diff::text AS changes,
         l.ip, l.trace_id, l.break_glass_id::text AS break_glass_id
    FROM audit_log l LEFT JOIN users u ON u.id = l.actor_id
   WHERE l.occurred_at >= ${starts}::timestamptz AND l.occurred_at < ${ends}::timestamptz
     AND (${entityType}::text IS NULL OR l.entity_type = ${entityType}::text)
     AND (${actorId}::uuid IS NULL OR l.actor_id = ${actorId}::uuid)
   ORDER BY l.chain_seq`;
