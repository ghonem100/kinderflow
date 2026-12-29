/** The steps from an empty nursery to its first invoice (KF-S8-PLAT-002). */
import type { components } from '@kf/contracts';

export type SetupStep = components['schemas']['TenantSetupStep'];

export interface SetupCounts {
  readonly owners: number;
  readonly branches: number;
  readonly classrooms: number;
  readonly other_staff: number;
  readonly children: number;
  readonly fee_plans: number;
  readonly with_plan: number;
  readonly first_invoice_at: Date | null;
}

const any = (step: SetupStep['step'], count: number): SetupStep => ({
  step,
  done: count > 0,
  count,
  total: null,
});

/** In the order in which each makes the next one possible. */
export const setupSteps = (now: SetupCounts): SetupStep[] => [
  any('owner', now.owners),
  any('branches', now.branches),
  any('classrooms', now.classrooms),
  any('staff', now.other_staff),
  any('children', now.children),
  any('fee_plans', now.fee_plans),
  {
    step: 'assignments',
    // One child without a plan is one family that gets no invoice.
    done: now.children > 0 && now.with_plan >= now.children,
    count: now.with_plan,
    total: now.children,
  },
  any('first_invoice', now.first_invoice_at === null ? 0 : 1),
];
