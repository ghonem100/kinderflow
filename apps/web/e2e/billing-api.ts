/**
 * A stand-in for the billing endpoints that keeps the rules the screens rely on: a draft
 * is issued once and in the version that was read, the oldest invoice is paid first, what
 * is left is credit (BR-09), and the same key does its work once.
 */
import type { components } from '@kf/contracts';
import { Money, settleInOrder } from '@kf/shared';
import type { BrowserContext } from '@playwright/test';
import { BRANCH, LAYLA, MONA, child, defaults, fakeChildren, guardian } from './children-api';
import { problem } from './support';

type Schemas = components['schemas'];
type Invoice = Schemas['InvoiceDetail'];
type Payment = Schemas['Payment'];
type Line = Schemas['InvoiceLine'];
type Child = Schemas['ChildReference'];

export const uuid = (kind: string, n: number) =>
  `0198f2c4-7d1e-7abc-8def-${kind}${String(n).padStart(12 - kind.length, '0')}`;
export const invoiceId = (n: number) => uuid('f1', n);
export const paymentId = (n: number) => uuid('f2', n);
export const OMAR = '0198f2c4-7d1e-7abc-8def-0000000000c2';
export const CYCLE = '2027-01';
const PERIOD = { from: '2027-01-01', to: '2027-01-31' };
const ACCOUNTANT = { id: uuid('f9', 1), display_name: 'نادية فوزي' };
const at = '2027-01-03T09:00:00Z';

const egp = (minor: number) => Money.of(minor, 'EGP');
const sum = (minors: readonly number[]) => Money.sum(minors.map(egp), 'EGP').minor;
const less = (from: number, ...taken: number[]) => egp(from).minus(egp(sum(taken))).minor;

export const component = (
  n: number,
  ar: string,
  en: string,
  amount_minor: number,
  more: Partial<Schemas['FeeComponent']> = {},
): Schemas['FeeComponent'] => ({
  id: uuid('f3', n),
  name: { ar, en },
  type: 'TUITION',
  amount_minor,
  period: 'MONTHLY',
  discountable: true,
  ...more,
});

export const plan = (n: number, more: Partial<Schemas['FeePlan']> = {}): Schemas['FeePlan'] => ({
  id: uuid('f4', n),
  name: { ar: 'الخطة الكاملة', en: 'Full day' },
  currency: 'EGP',
  components: [
    component(1, 'المصروفات الشهرية', 'Monthly tuition', 300_000),
    component(2, 'الوجبات', 'Meals', 50_000, { type: 'MEALS', discountable: false }),
  ],
  active_assignments: 2,
  archived_at: null,
  version: 1,
  ...more,
});

export const line = (amount_minor: number, more: Partial<Line> = {}): Line => ({
  id: crypto.randomUUID(),
  type: 'TUITION',
  description: { ar: 'المصروفات الشهرية', en: 'Monthly tuition' },
  amount_minor,
  reason: null,
  snapshot: null,
  ...more,
});

export const SNAPSHOT: NonNullable<Line['snapshot']> = {
  fee_plan_id: null,
  component_id: null,
  discount_rule_id: null,
  full_amount_minor: null,
  days: null,
  of_days: null,
  base_minor: null,
  rate_bp: null,
  sibling_rank: null,
};

/** A draft for Layla unless told otherwise. The totals follow from the lines. */
export const draft = (n: number, more: Partial<Invoice> = {}): Invoice => {
  const lines = more.lines ?? [line(300_000)];
  const total = sum(lines.map((row) => row.amount_minor));
  return {
    id: invoiceId(n),
    view: 'full',
    kind: 'CYCLE',
    number: null,
    status: 'DRAFT',
    child: { id: LAYLA, name: { ar: 'ليلى أحمد', en: 'Layla Ahmed' } },
    branch_id: BRANCH,
    cycle: CYCLE,
    period: PERIOD,
    issued_at: null,
    due_date: null,
    overdue_days: null,
    currency: 'EGP',
    subtotal_minor: total,
    discount_minor: 0,
    adjustment_minor: 0,
    total_minor: total,
    paid_minor: 0,
    credited_minor: 0,
    balance_minor: total,
    lines,
    payments: [],
    credit_notes: [],
    flags: [],
    needs_discount_approval: false,
    late_fee_for: null,
    version: 1,
    ...more,
  };
};

export const numberOf = (n: number) => `INV-2027-${String(n).padStart(6, '0')}`;

export const issued = (n: number, more: Partial<Invoice> = {}): Invoice =>
  draft(n, {
    number: numberOf(n),
    status: 'ISSUED',
    issued_at: at,
    due_date: '2027-01-10',
    ...more,
  });

type Bucket = Schemas['OverdueBucket'];
const bucketOf = ({ overdue_days: days }: Invoice): Bucket =>
  !days
    ? 'not_due'
    : days <= 30
      ? 'days_1_30'
      : days <= 60
        ? 'days_31_60'
        : days <= 90
          ? 'days_61_90'
          : 'days_over_90';
const isOpen = ({ status, balance_minor }: Invoice) => status !== 'DRAFT' && balance_minor > 0;

export interface Family {
  readonly guardian: Schemas['GuardianFull'];
  readonly children: readonly string[];
}

export interface Seed {
  children?: Schemas['Child'][];
  families?: Family[];
  plans?: Schemas['FeePlan'][];
  rules?: Schemas['DiscountRule'][];
  /** By child. */
  assignments?: Record<string, Schemas['FeeAssignment'][]>;
  invoices?: Invoice[];
  creditNotes?: Schemas['CreditNote'][];
  payments?: Payment[];
  /** What one step of a run makes, so that a screen can show how far it is. */
  runStep?: number;
  /** Every so many drafts of a run have an unusual amount. */
  flagEvery?: number;
  view?: 'full' | 'family' | 'status';
  instructions?: Schemas['LocalizedText'] | null;
}

export async function fakeBilling(context: BrowserContext, seed: Seed = {}) {
  const data = defaults();
  if (seed.children) data.children = seed.children;
  const state = {
    families: seed.families ?? [
      {
        guardian: guardian(MONA, 'منى سالم'),
        children: data.children.slice(0, 2).map(({ id }) => id),
      },
    ],
    plans: seed.plans ?? [plan(1)],
    rules: seed.rules ?? [],
    assignments: seed.assignments ?? {},
    invoices: seed.invoices ?? [],
    creditNotes: seed.creditNotes ?? [],
    payments: seed.payments ?? [],
    runs: [] as Schemas['InvoiceRun'][],
    /** Children for whom a run makes a draft, by cycle. */
    instructions: seed.instructions ?? null,
  };
  const view = seed.view ?? 'full';
  const answered = new Map<string, object>();
  let next = 1_000;
  let receipts = state.payments.length;

  const nameOf = (id: string): Child => {
    const { name } = data.children.find((row) => row.id === id)!;
    return { id, name };
  };
  const put = (invoice: Invoice) => {
    state.invoices = state.invoices.map((row) => (row.id === invoice.id ? invoice : row));
    return invoice;
  };
  const shown = (invoice: Invoice) => {
    const { id, number, status, due_date, currency, total_minor, balance_minor } = invoice;
    if (view === 'status') {
      return { id, view, number, status, due_date, currency, total_minor, balance_minor };
    }
    if (view === 'full') return invoice;
    return {
      ...invoice,
      view,
      flags: [],
      lines: invoice.lines.map((row) => ({ ...row, reason: null })),
      credit_notes: invoice.credit_notes.filter((note) => note.status === 'APPROVED'),
    };
  };
  const summary = (invoice: Invoice) => {
    const row: Record<string, unknown> = { ...shown(invoice) };
    for (const part of ['lines', 'payments', 'credit_notes', 'period', 'late_fee_for'])
      delete row[part];
    for (const part of ['subtotal_minor', 'discount_minor', 'adjustment_minor']) delete row[part];
    return row;
  };
  const settle = (invoice: Invoice): Invoice => {
    const paid_minor = sum(invoice.payments.map((row) => row.amount_minor));
    const balance_minor = less(invoice.total_minor, paid_minor, invoice.credited_minor);
    return put({
      ...invoice,
      paid_minor,
      balance_minor,
      status:
        balance_minor === 0
          ? invoice.credited_minor > 0
            ? 'CREDIT_ADJUSTED'
            : 'PAID'
          : invoice.overdue_days
            ? 'OVERDUE'
            : paid_minor > 0
              ? 'PARTIALLY_PAID'
              : 'ISSUED',
    });
  };
  const issue = (invoice: Invoice): Invoice =>
    put({
      ...invoice,
      status: 'ISSUED',
      number: numberOf((next += 1)),
      issued_at: at,
      due_date: '2027-01-10',
      version: invoice.version + 1,
    });
  const openOf = (family: Family) =>
    state.invoices
      .filter((row) => isOpen(row) && family.children.includes(row.child.id))
      .sort((a, b) => `${a.due_date}${a.number}`.localeCompare(`${b.due_date}${b.number}`));
  const balanceOf = (family: Family): Schemas['GuardianBalance'] => {
    const open = openOf(family);
    const owed_minor = sum(open.map((row) => row.balance_minor));
    const credit_minor = sum(
      state.payments
        .filter((row) => row.guardian.id === family.guardian.id)
        .map((row) => row.unallocated_minor),
    );
    return {
      guardian: { id: family.guardian.id, name: family.guardian.full_name },
      currency: 'EGP',
      owed_minor,
      overdue_minor: sum(open.filter((row) => row.overdue_days).map((row) => row.balance_minor)),
      credit_minor,
      balance_minor: less(owed_minor, credit_minor),
      next_due_date: open[0]?.due_date ?? null,
      open_invoices: open.map((row) => ({
        id: row.id,
        number: row.number!,
        status: row.status,
        child: row.child,
        cycle: row.cycle,
        due_date: row.due_date!,
        total_minor: row.total_minor,
        balance_minor: row.balance_minor,
      })),
      payment_instructions: state.instructions,
    };
  };
  const cover = (
    payment: Pick<Payment, 'id' | 'number' | 'received_at'>,
    invoice: Invoice,
    amount_minor: number,
  ): Schemas['PaymentAllocation'] => {
    const { id: payment_id, number, received_at } = payment;
    settle({
      ...invoice,
      payments: [...invoice.payments, { payment_id, number, received_at, amount_minor }],
    });
    const { id, number: invoice_number, child: whose, cycle } = invoice;
    return {
      invoice_id: id,
      invoice_number: invoice_number!,
      child: whose,
      cycle,
      amount_minor,
    };
  };
  const invalid = (pointer: string, code: string) => {
    const answer = problem(422, 'VALIDATION_FAILED');
    return { ...answer, json: { ...answer.json, errors: [{ pointer, code, message: '' }] } };
  };
  /** Allocations of a request, or the open invoices from the oldest. */
  const split = (
    family: Family,
    amount_minor: number,
    asked: readonly Schemas['AllocationInput'][] | undefined,
  ): (readonly [Invoice, number])[] => {
    const open = openOf(family);
    if (asked) {
      return asked.map((row) => [open.find(({ id }) => id === row.invoice_id)!, row.amount_minor]);
    }
    const { parts } = settleInOrder(
      egp(amount_minor),
      open.map((row) => egp(row.balance_minor)),
    );
    return open.flatMap((row, index) =>
      parts[index]!.isZero ? [] : [[row, parts[index]!.minor] as const],
    );
  };
  const withoutInvoice = (cycle: string, branch: string | null) => {
    const mine = data.children.filter((row) => !branch || row.branch_id === branch);
    const planned = mine.filter(({ id }) => state.assignments[id]?.length);
    const has = (id: string) =>
      state.invoices.some(
        (row) => row.child.id === id && row.cycle === cycle && row.kind === 'CYCLE',
      );
    return {
      mine,
      missing: mine.filter(({ id }) => !state.assignments[id]?.length),
      waiting: planned.filter(({ id }) => !has(id)),
    };
  };
  const stepRun = (run: Schemas['InvoiceRun']) => {
    if (run.status === 'COMPLETED') return run;
    const { waiting } = withoutInvoice(run.cycle, run.branch_id);
    const now = waiting.slice(0, seed.runStep ?? waiting.length);
    for (const [index, row] of now.entries()) {
      const { components: fees } = state.assignments[row.id]![0]!.fee_plan;
      state.invoices.push(
        draft((next += 1), {
          child: nameOf(row.id),
          cycle: run.cycle,
          flags:
            seed.flagEvery && (run.created + index) % seed.flagEvery === 0
              ? ['unusual_amount']
              : [],
          lines: (fees ?? []).map((fee) =>
            line(fee.amount_minor, { type: fee.type, description: fee.name }),
          ),
        }),
      );
    }
    const left = waiting.length - now.length;
    const after = {
      ...run,
      created: run.created + now.length,
      done: run.total - left,
      status: left > 0 ? ('RUNNING' as const) : ('COMPLETED' as const),
      finished_at: left > 0 ? null : at,
    };
    state.runs = state.runs.map((one) => (one.id === run.id ? after : one));
    return after;
  };
  const countOf = (rows: readonly Invoice[]) => ({
    count: rows.length,
    currency: 'EGP',
    total_minor: sum(rows.map((row) => row.total_minor)),
  });
  const ok = (found: unknown, status = 200) => ({ status, json: { data: found } });
  const list = (rows: readonly unknown[]) => ({
    json: { data: rows, meta: { limit: 100, next_cursor: null } },
  });

  const api = await fakeChildren(context, data, ({ method, path, query, body: sent, headers }) => {
    const [, root, id, step] = path.split('/');
    const body = (sent ?? {}) as Record<string, unknown>;
    const stale = (version: number) => headers['if-match'] !== `"${version}"`;
    const conflict = problem(409, 'VERSION_CONFLICT');
    const missing = problem(404, 'RESOURCE_NOT_FOUND');
    const once = (work: () => object) => {
      const key = headers['idempotency-key']!;
      if (!answered.has(key)) answered.set(key, work());
      return answered.get(key)!;
    };
    const filter = (name: string) => query.get(`filter[${name}]`);
    switch (root) {
      case 'notifications':
        return {
          json: {
            data: [],
            meta: { limit: 25, next_cursor: null, unread_count: 0, unacknowledged_count: 0 },
          },
        };
      case 'fee-plans':
      case 'discount-rules': {
        const kind = root === 'fee-plans' ? 'plans' : 'rules';
        const rows = state[kind] as (Schemas['FeePlan'] | Schemas['DiscountRule'])[];
        const save = (row: object, status = 200) => {
          const saved = row as Schemas['FeePlan'];
          state[kind] = (
            rows.some((one) => one.id === saved.id)
              ? rows.map((one) => (one.id === saved.id ? saved : one))
              : [...rows, saved]
          ) as never;
          return ok(saved, status);
        };
        if (!id && method === 'GET') {
          const archived = filter('archived') === 'true';
          const found = rows.filter((row) => Boolean(row.archived_at) === archived);
          return kind === 'plans' ? list(found) : ok(found);
        }
        const withIds = (change: Record<string, unknown>) =>
          change.components
            ? {
                ...change,
                components: (change.components as object[]).map((row) => ({
                  id: crypto.randomUUID(),
                  discountable: true,
                  ...row,
                })),
              }
            : change;
        if (!id) {
          const blank =
            kind === 'plans'
              ? { currency: 'EGP', active_assignments: 0 }
              : { fee_plan_id: null, amount_minor: null, rate_bp: null, tiers: [] };
          const base = { id: crypto.randomUUID(), archived_at: null, version: 1 };
          return save({ ...base, ...blank, ...withIds(body) }, 201);
        }
        const row = rows.find((one) => one.id === id);
        if (!row) return missing;
        if (method === 'GET') return ok(row);
        if (stale(row.version)) return conflict;
        if (step === 'archive') {
          if ('active_assignments' in row && row.active_assignments > 0)
            return invalid('', 'active_assignments');
          return save({ ...row, archived_at: at, version: row.version + 1 });
        }
        return save({ ...row, ...withIds(body), version: row.version + 1 });
      }
      case 'children': {
        if (!step?.startsWith('fee-assignment')) return undefined;
        const rows = state.assignments[id!] ?? [];
        if (method === 'GET') return ok(rows);
        const [latest] = rows;
        if (method === 'PATCH') {
          if (!latest || stale(latest.version)) return conflict;
          const changed = { ...latest, ...body, version: latest.version + 1 };
          state.assignments[id!] = [changed as Schemas['FeeAssignment'], ...rows.slice(1)];
          return ok(changed);
        }
        const { fee_plan_id, starts_on, ends_on } = body as Record<string, string>;
        if (latest && (!latest.ends_on || latest.ends_on >= starts_on!))
          return problem(409, 'DUPLICATE_RESOURCE');
        const made = assign(
          id!,
          state.plans.find((row) => row.id === fee_plan_id)!,
          {
            starts_on: starts_on!,
            ends_on: ends_on ?? null,
          },
        );
        state.assignments[id!] = [made, ...rows];
        return ok(made, 201);
      }
      case 'invoice-cycles': {
        const branch = filter('branch_id');
        const { mine, missing: without, waiting } = withoutInvoice(id!, branch);
        const rows = state.invoices.filter(
          (row) => row.cycle === id && (!branch || row.branch_id === branch),
        );
        const drafts = rows.filter(({ status }) => status === 'DRAFT');
        return ok({
          cycle: id,
          branch_id: branch,
          period: PERIOD,
          children: mine.length,
          to_create: waiting.length,
          drafts: countOf(drafts),
          issued: countOf(rows.filter(({ status }) => status !== 'DRAFT')),
          waiting_for_approval: drafts.filter((row) => row.needs_discount_approval).length,
          missing_assignment: without.map((row) => nameOf(row.id)),
          latest_run: state.runs.filter((run) => run.cycle === id).at(-1) ?? null,
        } satisfies Schemas['InvoiceCycle'] | object);
      }
      case 'invoice-runs': {
        const run = state.runs.find((one) => one.id === id);
        return run ? ok(stepRun(run)) : missing;
      }
      case 'invoice-aging': {
        const rows = state.invoices.filter(isOpen);
        const names: Bucket[] = [
          'not_due',
          'days_1_30',
          'days_31_60',
          'days_61_90',
          'days_over_90',
        ];
        return ok({
          as_of: '2027-01-15',
          branch_id: filter('branch_id'),
          currency: 'EGP',
          buckets: names.map((bucket) => {
            const inside = rows.filter((row) => bucketOf(row) === bucket);
            return {
              bucket,
              invoices: inside.length,
              balance_minor: sum(inside.map((row) => row.balance_minor)),
            };
          }),
          total_minor: sum(rows.map((row) => row.balance_minor)),
          overdue_minor: sum(
            rows.filter((row) => row.overdue_days).map((row) => row.balance_minor),
          ),
        });
      }
      case 'invoices': {
        if (id === 'generate-cycle') {
          return once(() => {
            const {
              cycle_month,
              branch_id = null,
              refresh_drafts,
            } = body as never as {
              cycle_month: string;
              branch_id?: string | null;
              refresh_drafts: boolean;
            };
            const { waiting, missing: without } = withoutInvoice(cycle_month, branch_id);
            const drafts = state.invoices.filter(
              (row) => row.cycle === cycle_month && row.status === 'DRAFT',
            );
            const run: Schemas['InvoiceRun'] = {
              id: crypto.randomUUID(),
              cycle: cycle_month,
              branch_id,
              refresh_drafts,
              status: 'QUEUED',
              total: waiting.length,
              done: 0,
              created: 0,
              refreshed: refresh_drafts ? drafts.length : 0,
              kept: state.invoices.filter((row) => row.cycle === cycle_month).length,
              missing_assignment: without.length,
              failed: 0,
              requested_at: at,
              finished_at: null,
            };
            state.runs.push(run);
            return ok(run, 202);
          });
        }
        if (id === 'issue-batch') {
          return once(() => {
            const asked = body.invoices as { id: string; version: number }[];
            return ok(
              asked.map((one) => {
                const row = state.invoices.find((invoice) => invoice.id === one.id);
                const code = !row
                  ? 'RESOURCE_NOT_FOUND'
                  : row.version !== one.version
                    ? 'VERSION_CONFLICT'
                    : row.needs_discount_approval
                      ? 'discount_not_approved'
                      : null;
                return code
                  ? { id: one.id, result: 'FAILED', number: null, code }
                  : { id: one.id, result: 'ISSUED', number: issue(row!).number, code: null };
              }),
            );
          });
        }
        if (!id) {
          const q = query.get('q');
          return list(
            state.invoices
              .filter(
                (row) =>
                  (view === 'full' || row.status !== 'DRAFT') &&
                  (!filter('status') || row.status === filter('status')) &&
                  (!filter('cycle') || row.cycle === filter('cycle')) &&
                  (!filter('child_id') || row.child.id === filter('child_id')) &&
                  (!filter('branch_id') || row.branch_id === filter('branch_id')) &&
                  (!filter('flag') || row.flags.includes(filter('flag') as 'prorated')) &&
                  (!filter('open') || isOpen(row)) &&
                  (!filter('needs_discount_approval') || row.needs_discount_approval) &&
                  (!filter('overdue_bucket') ||
                    (isOpen(row) && bucketOf(row) === filter('overdue_bucket'))) &&
                  (!q || row.number?.includes(q) || row.child.name.ar.includes(q)),
              )
              .map(summary),
          );
        }
        const row = state.invoices.find((one) => one.id === id);
        if (!row) return missing;
        if (method === 'GET') return ok(shown(row));
        if (stale(row.version)) return conflict;
        if (row.status !== 'DRAFT') return problem(422, 'INVOICE_IMMUTABLE');
        if (step === 'issue') return ok(issue(row));
        if (step === 'discard') {
          state.invoices = state.invoices.filter((one) => one !== row);
          return { status: 204 };
        }
        const version = row.version + 1;
        if (step === 'approve-discount')
          return ok(put({ ...row, needs_discount_approval: false, version }));
        const adjustments = body.adjustments as Schemas['InvoiceAdjustmentInput'][];
        const lines = [
          ...row.lines.filter(({ type }) => type !== 'ADJUSTMENT'),
          ...adjustments.map(({ amount_minor, ...texts }) =>
            line(amount_minor, { type: 'ADJUSTMENT', ...texts }),
          ),
        ];
        const total_minor = sum(lines.map((one) => one.amount_minor));
        return ok(
          put({
            ...row,
            lines,
            total_minor,
            balance_minor: total_minor,
            needs_discount_approval: adjustments.some((one) => one.amount_minor < 0),
            version,
          }),
        );
      }
      case 'credit-notes': {
        if (!id && method === 'GET')
          return list(
            state.creditNotes.filter((row) => !filter('status') || row.status === filter('status')),
          );
        if (!id) {
          return once(() => {
            const { invoice_id, amount_minor, reason } = body as never as {
              invoice_id: string;
              amount_minor: number;
              reason: string;
            };
            const invoice = state.invoices.find((row) => row.id === invoice_id)!;
            if (amount_minor > less(invoice.total_minor, invoice.credited_minor))
              return invalid('/amount_minor', 'too_big');
            const note = creditNote(state.creditNotes.length + 1, invoice, amount_minor, reason);
            state.creditNotes.push(note);
            put({ ...invoice, credit_notes: [...invoice.credit_notes, note] });
            return ok(note, 201);
          });
        }
        const note = state.creditNotes.find((row) => row.id === id)!;
        const decided: Schemas['CreditNote'] = {
          ...note,
          status: step === 'approve' ? 'APPROVED' : 'REJECTED',
          number: step === 'approve' ? 'CN-2027-000001' : null,
          decided_at: at,
          decision_note: (body.note as string | undefined) ?? null,
        };
        state.creditNotes = state.creditNotes.map((row) => (row === note ? decided : row));
        const invoice = state.invoices.find((row) => row.id === note.invoice.id);
        if (invoice) {
          const credit_notes = invoice.credit_notes.map((row) => (row.id === id ? decided : row));
          const approved = credit_notes.filter(({ status }) => status === 'APPROVED');
          const credited_minor = sum(approved.map((row) => row.amount_minor));
          settle({ ...invoice, credit_notes, credited_minor });
        }
        return ok(decided);
      }
      case 'guardians': {
        if (!id) {
          const q = query.get('q') ?? '';
          return list(
            state.families
              .filter(({ guardian: who }) => who.full_name.includes(q) || who.phone.includes(q))
              .map((family) => ({
                guardian: family.guardian,
                children: family.children.map(nameOf),
              })),
          );
        }
        const family = state.families.find((row) => row.guardian.id === id);
        if (!family) return missing;
        if (step === 'balance') return ok(balanceOf(family));
        if (step !== 'apply-credit') return undefined;
        return once(() => {
          const { credit_minor } = balanceOf(family);
          if (openOf(family).length === 0) return invalid('', 'no_open_invoice');
          const asked = body.allocations as Schemas['AllocationInput'][] | undefined;
          for (const [invoice, amount_minor] of split(family, credit_minor, asked)) {
            const source = state.payments.find(
              (row) => row.guardian.id === id && row.unallocated_minor >= amount_minor,
            )!;
            const allocation = cover(source, invoice, amount_minor);
            source.allocations.push(allocation);
            source.unallocated_minor = less(source.unallocated_minor, amount_minor);
          }
          return ok(balanceOf(family));
        });
      }
      case 'me':
        return id === 'balance' ? ok(balanceOf(state.families[0]!)) : undefined;
      case 'payments': {
        if (!id && method === 'GET')
          return list(
            state.payments
              .filter(
                (row) =>
                  (!filter('guardian_id') || row.guardian.id === filter('guardian_id')) &&
                  (!filter('method') || row.method === filter('method')) &&
                  (!filter('from') || row.received_at.slice(0, 10) >= filter('from')!) &&
                  (!filter('to') || row.received_at.slice(0, 10) <= filter('to')!),
              )
              .reverse(),
          );
        if (!id) {
          return once(() => {
            const asked = body as never as Schemas['PaymentCreateRequest'];
            const family = state.families.find((row) => row.guardian.id === asked.guardian_id)!;
            if (openOf(family).length === 0) return invalid('', 'no_open_invoice');
            const shares = split(family, asked.amount_minor, asked.allocations);
            if (shares.some(([invoice, part]) => part > invoice.balance_minor))
              return problem(422, 'ALLOCATION_EXCEEDS_BALANCE');
            const made = payment((receipts += 1), family.guardian, asked.amount_minor, {
              method: asked.method,
              reference: asked.reference ?? null,
              received_at: asked.received_at,
            });
            made.allocations = shares.map(([invoice, part]) => cover(made, invoice, part));
            made.unallocated_minor = less(
              asked.amount_minor,
              ...made.allocations.map((row) => row.amount_minor),
            );
            state.payments.push(made);
            return ok(made, 201);
          });
        }
        const row = state.payments.find((one) => one.id === id);
        if (!row) return missing;
        if (step === 'reverse') {
          return once(() => {
            const counter = payment(
              (receipts += 1),
              row.guardian,
              egp(row.amount_minor).negated().minor,
              {
                method: row.method,
                reverses: { id: row.id, number: row.number },
                reason: body.reason as string,
              },
            );
            for (const { invoice_id } of row.allocations) {
              const invoice = state.invoices.find((one) => one.id === invoice_id)!;
              settle({
                ...invoice,
                payments: invoice.payments.filter((one) => one.payment_id !== row.id),
              });
            }
            Object.assign(row, {
              allocations: [],
              unallocated_minor: 0,
              reversed_by: { id: counter.id, number: counter.number },
            });
            state.payments.push(counter);
            return ok(counter, 201);
          });
        }
        return ok(view === 'family' ? { ...row, recorded_by: null } : row);
      }
      default:
        return undefined;
    }
  });
  return Object.assign(api, { state });
}

export const payment = (
  n: number,
  who: { id: string; full_name?: string; name?: string },
  amount_minor: number,
  more: Partial<Payment> = {},
): Payment => ({
  id: paymentId(n),
  number: `REC-2027-${String(n).padStart(6, '0')}`,
  guardian: { id: who.id, name: (who.full_name ?? who.name)! },
  currency: 'EGP',
  amount_minor,
  method: 'CASH',
  reference: null,
  received_at: at,
  recorded_at: at,
  recorded_by: ACCOUNTANT,
  allocations: [],
  unallocated_minor: 0,
  reverses: null,
  reversed_by: null,
  reason: null,
  ...more,
});

export const creditNote = (
  n: number,
  { id, number, child: whose }: Invoice,
  amount_minor: number,
  reason: string,
): Schemas['CreditNote'] => ({
  id: uuid('f5', n),
  number: null,
  status: 'PENDING',
  invoice: { id, number: number!, child: whose },
  currency: 'EGP',
  amount_minor,
  reason,
  created_at: at,
  created_by: ACCOUNTANT,
  decided_at: null,
  decided_by: null,
  decision_note: null,
});

export const assign = (
  child_id: string,
  { id, name, currency, components: fees }: Schemas['FeePlan'],
  more: Partial<Schemas['FeeAssignment']> = {},
): Schemas['FeeAssignment'] => ({
  id: crypto.randomUUID(),
  child_id,
  fee_plan: { id, name, currency, components: fees },
  starts_on: '2026-09-01',
  ends_on: null,
  version: 1,
  ...more,
});

/** A nursery of so many children, each with a plan and a parent. */
export function nursery(size: number) {
  const full = plan(1, { active_assignments: size });
  const children = Array.from({ length: size }, (_, index) => {
    const n = String(index + 1).padStart(3, '0');
    return child(uuid('c1', index + 1), `طفل ${n}`, `Child ${n}`);
  });
  return {
    children,
    plans: [full],
    assignments: Object.fromEntries(children.map(({ id }) => [id, [assign(id, full)]])),
    families: children.map(({ id }, index) => ({
      guardian: guardian(uuid('d1', index + 1), `ولي أمر ${String(index + 1).padStart(3, '0')}`),
      children: [id],
    })),
  } satisfies Seed;
}
