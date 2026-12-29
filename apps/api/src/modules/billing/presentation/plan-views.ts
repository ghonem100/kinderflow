/** Rows to the bodies `@kf/contracts` describes. A field missing here does not compile. */
import type { components } from '@kf/contracts';

import type { DiscountRule } from '../../../generated/prisma/client.ts';
import { isoDay } from '../../../shared-kernel/time/calendar.ts';
import { tiersOf } from '../application/discount-rules.service.ts';
import type { SeenAssignment } from '../application/fee-assignments.service.ts';
import type { PlanRow, SeenPlan } from '../application/fee-plans.service.ts';

type Schemas = components['schemas'];

export const nameOf = (row: { nameAr: string; nameEn: string }) => ({
  ar: row.nameAr,
  en: row.nameEn,
});

const componentView = (row: PlanRow['components'][number]): Schemas['FeeComponent'] => ({
  id: row.id,
  name: nameOf(row),
  type: row.type,
  amount_minor: row.amountMinor,
  period: row.period,
  discountable: row.discountable,
});

export const planView = (row: SeenPlan, showsAmounts: boolean): Schemas['FeePlan'] => ({
  id: row.id,
  name: nameOf(row),
  currency: row.currency,
  components: showsAmounts ? row.components.map(componentView) : null,
  active_assignments: row.activeAssignments,
  archived_at: row.archivedAt?.toISOString() ?? null,
  version: row.version,
});

export const ruleView = (row: DiscountRule): Schemas['DiscountRule'] => ({
  id: row.id,
  name: nameOf(row),
  type: row.type,
  position: row.position,
  fee_plan_id: row.feePlanId,
  amount_minor: row.amountMinor,
  rate_bp: row.rateBp,
  tiers: tiersOf(row),
  archived_at: row.archivedAt?.toISOString() ?? null,
  version: row.version,
});

export const assignmentView = (row: SeenAssignment): Schemas['FeeAssignment'] => ({
  id: row.id,
  child_id: row.childId,
  fee_plan: {
    id: row.plan.id,
    name: nameOf(row.plan),
    currency: row.plan.currency,
    components: row.showsAmounts ? row.plan.components.map(componentView) : null,
  },
  starts_on: isoDay(row.startsOn),
  ends_on: row.endsOn && isoDay(row.endsOn),
  version: row.version,
});
