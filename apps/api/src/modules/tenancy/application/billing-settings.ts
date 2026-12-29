/** How the nursery bills (BR-10; KF-S6-BILL-003): part of its settings. */
import type { LateFeeType } from '@kf/contracts';

export interface BillingChanges {
  readonly due_days?: number;
  readonly reminder_days?: readonly number[];
  readonly late_fee?: {
    readonly type: LateFeeType;
    readonly amount_minor: number | null;
    readonly rate_bp: number | null;
    readonly grace_days: number;
  } | null;
  readonly payment_instructions?: { readonly ar: string; readonly en: string } | null;
}

/** What is left out stays, and null switches it off. */
export const billingData = ({
  due_days: dueDays,
  reminder_days: reminderDays,
  late_fee: fee,
  payment_instructions: how,
}: BillingChanges = {}) => ({
  billingDueDays: dueDays,
  billingReminderDays: reminderDays && [...reminderDays].sort((a, b) => a - b),
  ...(fee !== undefined && {
    lateFeeType: fee?.type ?? null,
    lateFeeAmountMinor: fee?.amount_minor ?? null,
    lateFeeRateBp: fee?.rate_bp ?? null,
    lateFeeGraceDays: fee?.grace_days ?? null,
  }),
  ...(how !== undefined && {
    paymentInstructionsAr: how?.ar ?? null,
    paymentInstructionsEn: how?.en ?? null,
  }),
});
