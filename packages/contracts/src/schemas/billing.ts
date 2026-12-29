/** §2.11 request schemas. Each mirrors its YAML component. */
import { z } from 'zod';

import {
  DISCOUNT_RULE_TYPE,
  FEE_COMPONENT_TYPE,
  FEE_PERIOD,
  LATE_FEE_TYPE,
  PAYMENT_METHOD,
} from '../enums.js';
import { uuidSchema } from './common.js';

/** A million pounds. Sums of fifty of them still fit a database integer. */
export const MAX_AMOUNT_MINOR = 100_000_000;
/** Invoices in one `issue-batch`. */
export const MAX_ISSUE_BATCH = 200;

/** Spaces alone are not a text. */
const text = (max: number) => z.string().min(1).max(max).regex(/\S/);
const localized = (max: number) => z.object({ ar: text(max), en: text(max) });
const name = localized(200);
const amount = z.int().min(1).max(MAX_AMOUNT_MINOR);
const basisPoints = z.int().min(1).max(10_000);
const day = z.iso.date();
const distinct = <T, K>(items: readonly T[], key: (item: T) => K) =>
  new Set(items.map(key)).size === items.length;

export const cycleMonthSchema = z.string().regex(/^20[0-9]{2}-(0[1-9]|1[0-2])$/);

const feeComponentInputSchema = z.object({
  id: uuidSchema.optional(),
  name,
  type: z.enum(FEE_COMPONENT_TYPE),
  amount_minor: amount,
  period: z.enum(FEE_PERIOD),
  discountable: z.boolean().optional(),
});
export const feePlanCreateRequestSchema = z.object({
  name,
  components: z.array(feeComponentInputSchema).min(1).max(20),
});
export type FeePlanCreateRequestInput = z.infer<typeof feePlanCreateRequestSchema>;

export const feePlanUpdateRequestSchema = feePlanCreateRequestSchema.partial();
export type FeePlanUpdateRequestInput = z.infer<typeof feePlanUpdateRequestSchema>;

const discountRuleTerms = {
  fee_plan_id: uuidSchema.nullable().optional(),
  amount_minor: amount.optional(),
  rate_bp: basisPoints.optional(),
  tiers: z
    .array(z.object({ from_child: z.int().min(1).max(20), rate_bp: basisPoints }))
    .min(1)
    .max(10)
    .refine((tiers) => distinct(tiers, (tier) => tier.from_child), 'must name each child once')
    .optional(),
};
const position = z.int().min(1).max(1000);

export const discountRuleCreateRequestSchema = z
  .object({ name, type: z.enum(DISCOUNT_RULE_TYPE), position, ...discountRuleTerms })
  .refine(
    (rule) =>
      (rule.tiers !== undefined) === (rule.type === 'SIBLING') &&
      (rule.rate_bp !== undefined) === (rule.type === 'PERCENTAGE') &&
      (rule.amount_minor !== undefined) === (rule.type === 'FIXED'),
    { path: ['type'], error: 'must come with exactly the terms of its type' },
  );
export type DiscountRuleCreateRequestInput = z.infer<typeof discountRuleCreateRequestSchema>;

export const discountRuleUpdateRequestSchema = z
  .object({ name, position, ...discountRuleTerms })
  .partial();
export type DiscountRuleUpdateRequestInput = z.infer<typeof discountRuleUpdateRequestSchema>;

export const feeAssignmentCreateRequestSchema = z
  .object({ fee_plan_id: uuidSchema, starts_on: day, ends_on: day.nullable().optional() })
  .refine(({ starts_on: from, ends_on: to }) => !to || to >= from, {
    path: ['ends_on'],
    error: 'must not be before starts_on',
  });
export type FeeAssignmentCreateRequestInput = z.infer<typeof feeAssignmentCreateRequestSchema>;

export const feeAssignmentUpdateRequestSchema = z.object({
  starts_on: day.optional(),
  ends_on: day.nullable().optional(),
});
export type FeeAssignmentUpdateRequestInput = z.infer<typeof feeAssignmentUpdateRequestSchema>;

export const invoiceGenerateRequestSchema = z.object({
  cycle_month: cycleMonthSchema,
  branch_id: uuidSchema.optional(),
  refresh_drafts: z.boolean().optional(),
});
export type InvoiceGenerateRequestInput = z.infer<typeof invoiceGenerateRequestSchema>;

export const invoiceUpdateRequestSchema = z.object({
  adjustments: z
    .array(
      z.object({
        description: name,
        amount_minor: z
          .int()
          .min(-MAX_AMOUNT_MINOR)
          .max(MAX_AMOUNT_MINOR)
          .refine((minor) => minor !== 0, 'must not be zero'),
        reason: text(500),
      }),
    )
    .max(20),
});
export type InvoiceUpdateRequestInput = z.infer<typeof invoiceUpdateRequestSchema>;

export const invoiceIssueBatchRequestSchema = z.object({
  invoices: z
    .array(z.object({ id: uuidSchema, version: z.int().min(1) }))
    .min(1)
    .max(MAX_ISSUE_BATCH)
    .refine((invoices) => distinct(invoices, ({ id }) => id), 'must name each invoice once'),
});
export type InvoiceIssueBatchRequestInput = z.infer<typeof invoiceIssueBatchRequestSchema>;

const allocations = z
  .array(z.object({ invoice_id: uuidSchema, amount_minor: amount }))
  .min(1)
  .max(50)
  .refine((items) => distinct(items, (item) => item.invoice_id), 'must name each invoice once');

export const paymentCreateRequestSchema = z.object({
  guardian_id: uuidSchema,
  amount_minor: amount,
  currency: z.string().length(3),
  method: z.enum(PAYMENT_METHOD),
  received_at: z.iso.datetime({ offset: true }),
  reference: text(100).optional(),
  allocations: allocations.optional(),
});
export type PaymentCreateRequestInput = z.infer<typeof paymentCreateRequestSchema>;

export const paymentReverseRequestSchema = z.object({ reason: text(500) });
export type PaymentReverseRequestInput = z.infer<typeof paymentReverseRequestSchema>;

export const creditApplyRequestSchema = z.object({ allocations: allocations.optional() });
export type CreditApplyRequestInput = z.infer<typeof creditApplyRequestSchema>;

export const creditNoteCreateRequestSchema = z.object({
  invoice_id: uuidSchema,
  amount_minor: amount,
  reason: text(500),
});
export type CreditNoteCreateRequestInput = z.infer<typeof creditNoteCreateRequestSchema>;

export const creditNoteRejectRequestSchema = z.object({ note: text(500) });
export type CreditNoteRejectRequestInput = z.infer<typeof creditNoteRejectRequestSchema>;

/** Part of the settings of the nursery. */
export const billingSettingsInputSchema = z.object({
  due_days: z.int().min(0).max(90).optional(),
  reminder_days: z
    .array(z.int().min(1).max(180))
    .max(10)
    .refine((days) => distinct(days, (each) => each), 'must name each day once')
    .optional(),
  late_fee: z
    .object({
      type: z.enum(LATE_FEE_TYPE),
      amount_minor: amount.nullable(),
      rate_bp: basisPoints.nullable(),
      grace_days: z.int().min(0).max(90),
    })
    .refine(
      (fee) =>
        (fee.amount_minor !== null) === (fee.type === 'FLAT') &&
        (fee.rate_bp !== null) === (fee.type === 'PERCENTAGE'),
      { path: ['type'], error: 'must come with exactly the terms of its type' },
    )
    .nullable()
    .optional(),
  payment_instructions: localized(1000).nullable().optional(),
});
export type BillingSettingsInput = z.infer<typeof billingSettingsInputSchema>;
