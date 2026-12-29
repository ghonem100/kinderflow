/**
 * The discount engine (KF-S6-BILL-004; BR-07). Pure: what it is given is what it uses, and
 * what it gives back says how every amount came about.
 *
 * STACKING. The rules apply one after the other, by `position` and then by age, each to what
 * the ones before it left of the discountable fees. So 10% and then 100 pounds is not the
 * same as 100 pounds and then 10%, and the position decides which it is. Together they never
 * take more than there is.
 */
import { Money, WHOLE_BP } from '@kf/shared';

export interface SiblingTier {
  readonly from_child: number;
  readonly rate_bp: number;
}
export type DiscountTerms =
  | { readonly type: 'SIBLING'; readonly tiers: readonly SiblingTier[] }
  | { readonly type: 'PERCENTAGE'; readonly rateBp: number }
  | { readonly type: 'FIXED'; readonly amount: Money };
export type Rule = DiscountTerms & {
  readonly id: string;
  readonly position: number;
  /** Null for every plan. */
  readonly feePlanId: string | null;
};

/** Part of a cycle. */
export interface Days {
  readonly days: number;
  readonly ofDays: number;
}

export interface DiscountInput {
  readonly feePlanId: string;
  /** What the rules may take from. */
  readonly discountable: Money;
  readonly rules: readonly Rule[];
  /** 1 for the first child of the family. */
  readonly siblingRank: number;
  /** A fixed amount is for a whole cycle. */
  readonly part: Days;
}

export interface Discount {
  readonly ruleId: string;
  /** Above zero: what is taken off. */
  readonly amount: Money;
  /** What was left when this rule had its turn. */
  readonly base: Money;
  readonly rateBp: number | null;
  readonly siblingRank: number | null;
}

/** By position, then by id, which is by age. */
export const inOrder = <T extends Pick<Rule, 'id' | 'position'>>(rules: readonly T[]): T[] =>
  [...rules].sort((a, b) => a.position - b.position || (a.id < b.id ? -1 : 1));

/** The last tier that this child reaches. */
export function tierOf(tiers: readonly SiblingTier[], rank: number): SiblingTier | null {
  const reached = tiers.filter((tier) => tier.from_child <= rank);
  return reached.reduce<SiblingTier | null>(
    (best, tier) => (best === null || tier.from_child > best.from_child ? tier : best),
    null,
  );
}

export function discountsFor(input: DiscountInput): Discount[] {
  const { feePlanId, siblingRank, part } = input;
  let base = input.discountable;
  const discounts: Discount[] = [];
  for (const rule of inOrder(input.rules)) {
    if (rule.feePlanId !== null && rule.feePlanId !== feePlanId) continue;
    const rateBp =
      rule.type === 'SIBLING'
        ? (tierOf(rule.tiers, siblingRank)?.rate_bp ?? 0)
        : rule.type === 'PERCENTAGE'
          ? rule.rateBp
          : null;
    const amount =
      rule.type === 'FIXED'
        ? rule.amount.share(part.days, part.ofDays).atMost(base)
        : base.share(rateBp!, WHOLE_BP);
    if (!amount.isPositive) continue;
    discounts.push({
      ruleId: rule.id,
      amount,
      base,
      rateBp,
      siblingRank: rule.type === 'SIBLING' ? siblingRank : null,
    });
    base = base.minus(amount);
  }
  return discounts;
}
