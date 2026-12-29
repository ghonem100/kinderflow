/**
 * Calculates an invoice (KF-S6-BILL-006; BR-06, BR-07). Pure: the same input always gives the
 * same lines, and each line says how its amount came about.
 *
 * PRORATION. A MONTHLY fee is billed for the days of the cycle on which the child was in care
 * and had the plan, out of all the days of the cycle, rounded once at the end. YEARLY and
 * ONCE fees are whole.
 */
import type { FeeComponentType, FeePeriod, InvoiceFlag, InvoiceLineType } from '@kf/contracts';
import { Money, type Currency } from '@kf/shared';

import { daysIn, overlap, type Period } from './cycle.ts';
import { discountsFor, type Rule } from './discounts.ts';

interface Name {
  readonly ar: string;
  readonly en: string;
}
export interface PlanComponent {
  readonly id: string;
  readonly name: Name;
  readonly type: FeeComponentType;
  readonly amount: Money;
  readonly period: FeePeriod;
  readonly discountable: boolean;
}
/** A plan that the child had, from when to when. */
export interface Assigned {
  readonly feePlanId: string;
  readonly from: Date;
  readonly to: Date | null;
  readonly components: readonly PlanComponent[];
}
export type NamedRule = Rule & { readonly name: Name };

export interface InvoiceInput {
  readonly period: Period;
  readonly currency: Currency;
  /** When the child was in care. */
  readonly care: { readonly from: Date; readonly to: Date | null };
  readonly assigned: readonly Assigned[];
  readonly rules: readonly NamedRule[];
  readonly siblingRank: number;
  /** ONCE and YEARLY components that an earlier invoice has billed already. */
  readonly billedBefore: ReadonlySet<string>;
}

/** The `InvoiceLineSnapshot` of the contract. */
export interface Snapshot {
  readonly fee_plan_id: string | null;
  readonly component_id: string | null;
  readonly discount_rule_id: string | null;
  readonly full_amount_minor: number | null;
  readonly days: number | null;
  readonly of_days: number | null;
  readonly base_minor: number | null;
  readonly rate_bp: number | null;
  readonly sibling_rank: number | null;
}
export interface Line {
  readonly type: InvoiceLineType;
  readonly description: Name;
  /** Below zero for what is taken off. */
  readonly amount: Money;
  readonly reason: string | null;
  readonly componentId: string | null;
  readonly snapshot: Snapshot | null;
}

export const NO_SNAPSHOT: Snapshot = {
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

interface Share {
  readonly feePlanId: string;
  readonly components: readonly PlanComponent[];
  readonly days: number;
}

/** The days of each plan in the period. A plan that the child had twice counts once. */
function sharesOf({ period, care, assigned }: InvoiceInput): Share[] {
  const present = overlap(period, care);
  const shares = new Map<string, Share>();
  if (present === null) return [];
  for (const plan of assigned) {
    const part = overlap(present, plan);
    if (part === null) continue;
    const days = daysIn(part) + (shares.get(plan.feePlanId)?.days ?? 0);
    shares.set(plan.feePlanId, { feePlanId: plan.feePlanId, components: plan.components, days });
  }
  return [...shares.values()];
}

/** Null when the child had no plan on any day of the period. */
export function linesOf(input: InvoiceInput): Line[] | null {
  const { currency, rules, siblingRank, billedBefore } = input;
  const ofDays = daysIn(input.period);
  const shares = sharesOf(input);
  if (shares.length === 0) return null;
  const lines: Line[] = [];
  for (const { feePlanId, components, days } of shares) {
    const isPart = days < ofDays;
    let discountable = Money.zero(currency);
    for (const it of components) {
      if (it.period !== 'MONTHLY' && billedBefore.has(it.id)) continue;
      const prorated = isPart && it.period === 'MONTHLY';
      const amount = prorated ? it.amount.share(days, ofDays) : it.amount;
      if (it.discountable) discountable = discountable.plus(amount);
      lines.push({
        type: it.type,
        description: it.name,
        amount,
        reason: null,
        componentId: it.id,
        snapshot: {
          ...NO_SNAPSHOT,
          fee_plan_id: feePlanId,
          component_id: it.id,
          full_amount_minor: it.amount.minor,
          ...(prorated && { days, of_days: ofDays }),
        },
      });
    }
    const part = { days, ofDays };
    for (const it of discountsFor({ feePlanId, discountable, rules, siblingRank, part })) {
      const rule = rules.find(({ id }) => id === it.ruleId)!;
      lines.push({
        type: 'DISCOUNT',
        description: rule.name,
        amount: it.amount.negated(),
        reason: null,
        componentId: null,
        snapshot: {
          ...NO_SNAPSHOT,
          fee_plan_id: feePlanId,
          discount_rule_id: it.ruleId,
          ...(rule.type === 'FIXED' &&
            isPart && { full_amount_minor: rule.amount.minor, days, of_days: ofDays }),
          base_minor: it.base.minor,
          rate_bp: it.rateBp,
          sibling_rank: it.siblingRank,
        },
      });
    }
  }
  return lines;
}

export interface Totals {
  readonly subtotal: Money;
  /** From zero up. */
  readonly discount: Money;
  /** Either way. */
  readonly adjustment: Money;
  readonly total: Money;
}

export function totalsOf(lines: readonly Line[], currency: Currency): Totals {
  const sum = (wanted: (type: InvoiceLineType) => boolean) =>
    Money.sum(
      lines.filter(({ type }) => wanted(type)).map(({ amount }) => amount),
      currency,
    );
  const subtotal = sum((type) => type !== 'DISCOUNT' && type !== 'ADJUSTMENT');
  const discount = sum((type) => type === 'DISCOUNT').negated();
  const adjustment = sum((type) => type === 'ADJUSTMENT');
  return { subtotal, discount, adjustment, total: subtotal.minus(discount).plus(adjustment) };
}

/** What a person should look at before the invoice is issued. */
export function flagsOf(
  lines: readonly Line[],
  total: Money,
  previous: Money | null,
): InvoiceFlag[] {
  const flags: InvoiceFlag[] = [];
  if (lines.some(({ snapshot }) => snapshot !== null && snapshot.days !== null))
    flags.push('prorated');
  if (previous !== null && isFar(total, previous)) flags.push('unusual_amount');
  if (total.isZero) flags.push('zero_total');
  return flags;
}

/** More than half of the last one away from it. */
function isFar(total: Money, previous: Money): boolean {
  const apart = total.minus(previous);
  return (apart.isNegative ? apart.negated() : apart).times(2).compare(previous) > 0;
}

/** BR-07: what was taken off by hand waits for an owner. */
export const hasManualDiscount = (lines: readonly Pick<Line, 'type' | 'amount'>[]): boolean =>
  lines.some(({ type, amount }) => type === 'ADJUSTMENT' && amount.isNegative);
