/** What a discount rule may say (KF-S6-BILL-003). */
import type { DiscountRuleType } from '@kf/contracts';

import type { ProblemItem } from '../../../shared-kernel/errors/app-error.ts';
import type { SiblingTier } from './discounts.ts';

/** EGP at MVP (BRD §2). A nursery gets a currency of its own with the next market. */
export const CURRENCY = 'EGP';

/** Rules that count at the same time. */
export const MAX_RULES = 50;

export interface RuleTerms {
  readonly amount_minor?: number;
  readonly rate_bp?: number;
  readonly tiers?: readonly SiblingTier[];
}

const OF: Record<DiscountRuleType, keyof RuleTerms> = {
  SIBLING: 'tiers',
  PERCENTAGE: 'rate_bp',
  FIXED: 'amount_minor',
};

/** Only the terms of its type, and all of them unless it is a change. */
export function checkTerms(
  type: DiscountRuleType,
  terms: RuleTerms,
  { complete }: { readonly complete: boolean },
): ProblemItem | null {
  for (const field of Object.values(OF)) {
    const given = terms[field] !== undefined;
    if (field === OF[type] ? given || !complete : !given) continue;
    return {
      pointer: `/${field}`,
      code: given ? 'not_of_this_type' : 'required',
      message: given ? `does not belong to ${type}` : `${type} needs it`,
    };
  }
  return null;
}
