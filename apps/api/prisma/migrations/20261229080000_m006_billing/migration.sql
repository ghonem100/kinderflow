-- M-006 - billing (KF-S6-BILL-002; Domain Part 3 rows 33 to 41, Part 5; BR-06 to BR-10).
--
-- Money is an INTEGER of minor units. The database holds itself:
--   an issued invoice, a payment and an allocation never change;
--   numbers have no gaps;
--   what is paid, credited and still open of an invoice, and its state, are worked out
--   here from the ledger, whatever a writer sends;
--   a payment never covers more than its amount, nor more than what an invoice has open;
--   the plans of one child never overlap.
--
-- Rollback: deploy the previous image; the tables stay empty and unused (Blueprint
-- section 4). The new value of notification_category stays too.

ALTER TYPE "notification_category" ADD VALUE 'BILLING';

-- CreateEnum
CREATE TYPE "fee_component_type" AS ENUM ('TUITION', 'REGISTRATION', 'MEALS', 'TRANSPORT', 'ACTIVITIES', 'OTHER');

-- CreateEnum
CREATE TYPE "fee_period" AS ENUM ('MONTHLY', 'YEARLY', 'ONCE');

-- CreateEnum
CREATE TYPE "discount_rule_type" AS ENUM ('SIBLING', 'PERCENTAGE', 'FIXED');

-- CreateEnum
CREATE TYPE "invoice_kind" AS ENUM ('CYCLE', 'PENALTY');

-- CreateEnum
CREATE TYPE "invoice_line_type" AS ENUM ('TUITION', 'REGISTRATION', 'MEALS', 'TRANSPORT', 'ACTIVITIES', 'OTHER', 'DISCOUNT', 'ADJUSTMENT', 'PENALTY');

-- CreateEnum
CREATE TYPE "invoice_run_status" AS ENUM ('QUEUED', 'RUNNING', 'COMPLETED', 'FAILED');

-- CreateEnum
CREATE TYPE "credit_note_status" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "late_fee_type" AS ENUM ('FLAT', 'PERCENTAGE');

-- AlterTable
ALTER TABLE "tenant_settings" ADD COLUMN "billing_due_days" SMALLINT NOT NULL DEFAULT 7,
ADD COLUMN "billing_reminder_days" SMALLINT[] DEFAULT ARRAY[3, 7, 14]::SMALLINT[],
ADD COLUMN "late_fee_amount_minor" INTEGER,
ADD COLUMN "late_fee_grace_days" SMALLINT,
ADD COLUMN "late_fee_rate_bp" SMALLINT,
ADD COLUMN "late_fee_type" "late_fee_type",
ADD COLUMN "payment_instructions_ar" VARCHAR(1000),
ADD COLUMN "payment_instructions_en" VARCHAR(1000);

-- CreateTable
-- @kf-rls TENANT_STANDARD
CREATE TABLE "fee_plans" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v7(),
    "tenant_id" UUID NOT NULL,
    "name_ar" VARCHAR(200) NOT NULL,
    "name_en" VARCHAR(200) NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "archived_at" TIMESTAMPTZ(6),
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "fee_plans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
-- @kf-rls TENANT_STANDARD
CREATE TABLE "fee_components" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v7(),
    "tenant_id" UUID NOT NULL,
    "fee_plan_id" UUID NOT NULL,
    "position" SMALLINT NOT NULL,
    "name_ar" VARCHAR(200) NOT NULL,
    "name_en" VARCHAR(200) NOT NULL,
    "type" "fee_component_type" NOT NULL,
    "amount_minor" INTEGER NOT NULL,
    "period" "fee_period" NOT NULL,
    "discountable" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "fee_components_pkey" PRIMARY KEY ("id")
);

-- CreateTable
-- @kf-rls TENANT_STANDARD
CREATE TABLE "discount_rules" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v7(),
    "tenant_id" UUID NOT NULL,
    "fee_plan_id" UUID,
    "name_ar" VARCHAR(200) NOT NULL,
    "name_en" VARCHAR(200) NOT NULL,
    "type" "discount_rule_type" NOT NULL,
    "position" SMALLINT NOT NULL,
    "amount_minor" INTEGER,
    "rate_bp" SMALLINT,
    "tiers" JSONB NOT NULL DEFAULT '[]',
    "archived_at" TIMESTAMPTZ(6),
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "discount_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
-- @kf-rls TENANT_STANDARD
CREATE TABLE "fee_assignments" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v7(),
    "tenant_id" UUID NOT NULL,
    "child_id" UUID NOT NULL,
    "fee_plan_id" UUID NOT NULL,
    "starts_on" DATE NOT NULL,
    "ends_on" DATE,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "fee_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
-- @kf-rls TENANT_STANDARD
CREATE TABLE "invoice_runs" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v7(),
    "tenant_id" UUID NOT NULL,
    "cycle" CHAR(7) NOT NULL,
    "branch_id" UUID,
    "refresh_drafts" BOOLEAN NOT NULL DEFAULT false,
    "status" "invoice_run_status" NOT NULL DEFAULT 'QUEUED',
    "total" INTEGER NOT NULL DEFAULT 0,
    "done" INTEGER NOT NULL DEFAULT 0,
    "created" INTEGER NOT NULL DEFAULT 0,
    "refreshed" INTEGER NOT NULL DEFAULT 0,
    "kept" INTEGER NOT NULL DEFAULT 0,
    "missing_assignment" INTEGER NOT NULL DEFAULT 0,
    "failed" INTEGER NOT NULL DEFAULT 0,
    "request_key" UUID NOT NULL,
    "requested_by" UUID NOT NULL,
    "finished_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "invoice_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
-- @kf-rls TENANT_STANDARD
CREATE TABLE "invoices" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v7(),
    "tenant_id" UUID NOT NULL,
    "kind" "invoice_kind" NOT NULL DEFAULT 'CYCLE',
    "status" "invoice_status" NOT NULL DEFAULT 'DRAFT',
    "number" VARCHAR(32),
    "sequence" INTEGER,
    "child_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "cycle" CHAR(7) NOT NULL,
    "period_from" DATE NOT NULL,
    "period_to" DATE NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "subtotal_minor" INTEGER NOT NULL,
    "discount_minor" INTEGER NOT NULL DEFAULT 0,
    "adjustment_minor" INTEGER NOT NULL DEFAULT 0,
    "total_minor" INTEGER NOT NULL,
    "paid_minor" INTEGER NOT NULL DEFAULT 0,
    "credited_minor" INTEGER NOT NULL DEFAULT 0,
    "balance_minor" INTEGER NOT NULL DEFAULT 0,
    "flags" VARCHAR(32)[] DEFAULT ARRAY[]::VARCHAR(32)[],
    "discount_approved_by" UUID,
    "discount_approved_at" TIMESTAMPTZ(6),
    "issued_at" TIMESTAMPTZ(6),
    "issued_by" UUID,
    "due_date" DATE,
    "overdue_since" TIMESTAMPTZ(6),
    "late_fee_for_id" UUID,
    "late_fee_at" TIMESTAMPTZ(6),
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "invoices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
-- @kf-rls TENANT_STANDARD
CREATE TABLE "invoice_lines" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v7(),
    "tenant_id" UUID NOT NULL,
    "invoice_id" UUID NOT NULL,
    "position" SMALLINT NOT NULL,
    "type" "invoice_line_type" NOT NULL,
    "description_ar" VARCHAR(200) NOT NULL,
    "description_en" VARCHAR(200) NOT NULL,
    "amount_minor" INTEGER NOT NULL,
    "reason" VARCHAR(500),
    "component_id" UUID,
    "snapshot" JSONB,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "invoice_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
-- @kf-rls TENANT_STANDARD
CREATE TABLE "payments" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v7(),
    "tenant_id" UUID NOT NULL,
    "number" VARCHAR(32) NOT NULL,
    "sequence" INTEGER NOT NULL,
    "guardian_id" UUID NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "amount_minor" INTEGER NOT NULL,
    "method" "payment_method" NOT NULL,
    "reference" VARCHAR(100),
    "received_at" TIMESTAMPTZ(6) NOT NULL,
    "recorded_by" UUID NOT NULL,
    "reverses_id" UUID,
    "reason" VARCHAR(500),
    "request_key" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
-- @kf-rls TENANT_STANDARD
CREATE TABLE "payment_allocations" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v7(),
    "tenant_id" UUID NOT NULL,
    "payment_id" UUID NOT NULL,
    "invoice_id" UUID NOT NULL,
    "amount_minor" INTEGER NOT NULL,
    "initial" BOOLEAN NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "payment_allocations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
-- @kf-rls TENANT_STANDARD
CREATE TABLE "credit_notes" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v7(),
    "tenant_id" UUID NOT NULL,
    "number" VARCHAR(32),
    "sequence" INTEGER,
    "status" "credit_note_status" NOT NULL DEFAULT 'PENDING',
    "invoice_id" UUID NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "amount_minor" INTEGER NOT NULL,
    "reason" VARCHAR(500) NOT NULL,
    "created_by" UUID NOT NULL,
    "decided_by" UUID,
    "decided_at" TIMESTAMPTZ(6),
    "decision_note" VARCHAR(500),
    "request_key" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "credit_notes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "fee_plans_tenant_id_id_key" ON "fee_plans"("tenant_id", "id");

-- CreateIndex
CREATE INDEX "fee_components_tenant_id_fee_plan_id_idx" ON "fee_components"("tenant_id", "fee_plan_id");

-- CreateIndex
CREATE INDEX "discount_rules_tenant_id_position_idx" ON "discount_rules"("tenant_id", "position");

-- CreateIndex
CREATE INDEX "fee_assignments_tenant_id_child_id_starts_on_idx" ON "fee_assignments"("tenant_id", "child_id", "starts_on");

-- CreateIndex
CREATE INDEX "fee_assignments_tenant_id_fee_plan_id_idx" ON "fee_assignments"("tenant_id", "fee_plan_id");

-- CreateIndex
CREATE INDEX "invoice_runs_tenant_id_cycle_created_at_idx" ON "invoice_runs"("tenant_id", "cycle", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "invoice_runs_tenant_id_request_key_key" ON "invoice_runs"("tenant_id", "request_key");

-- CreateIndex
CREATE INDEX "invoices_tenant_id_child_id_cycle_idx" ON "invoices"("tenant_id", "child_id", "cycle");

-- CreateIndex
CREATE INDEX "invoices_tenant_id_cycle_branch_id_idx" ON "invoices"("tenant_id", "cycle", "branch_id");

-- CreateIndex
CREATE INDEX "invoices_tenant_id_status_due_date_idx" ON "invoices"("tenant_id", "status", "due_date");

-- CreateIndex
CREATE UNIQUE INDEX "invoices_tenant_id_id_key" ON "invoices"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "invoices_tenant_id_number_key" ON "invoices"("tenant_id", "number");

-- CreateIndex
CREATE UNIQUE INDEX "invoices_tenant_id_sequence_key" ON "invoices"("tenant_id", "sequence");

-- CreateIndex
CREATE INDEX "invoice_lines_tenant_id_component_id_idx" ON "invoice_lines"("tenant_id", "component_id");

-- CreateIndex
CREATE UNIQUE INDEX "invoice_lines_tenant_id_invoice_id_position_key" ON "invoice_lines"("tenant_id", "invoice_id", "position");

-- CreateIndex
CREATE INDEX "payments_tenant_id_guardian_id_received_at_idx" ON "payments"("tenant_id", "guardian_id", "received_at");

-- CreateIndex
CREATE INDEX "payments_tenant_id_received_at_idx" ON "payments"("tenant_id", "received_at");

-- CreateIndex
CREATE UNIQUE INDEX "payments_tenant_id_id_key" ON "payments"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "payments_tenant_id_number_key" ON "payments"("tenant_id", "number");

-- CreateIndex
CREATE UNIQUE INDEX "payments_tenant_id_sequence_key" ON "payments"("tenant_id", "sequence");

-- CreateIndex
CREATE UNIQUE INDEX "payments_tenant_id_reverses_id_key" ON "payments"("tenant_id", "reverses_id");

-- CreateIndex
CREATE UNIQUE INDEX "payments_tenant_id_request_key_key" ON "payments"("tenant_id", "request_key");

-- CreateIndex
CREATE INDEX "payment_allocations_tenant_id_payment_id_idx" ON "payment_allocations"("tenant_id", "payment_id");

-- CreateIndex
CREATE INDEX "payment_allocations_tenant_id_invoice_id_idx" ON "payment_allocations"("tenant_id", "invoice_id");

-- CreateIndex
CREATE INDEX "credit_notes_tenant_id_invoice_id_idx" ON "credit_notes"("tenant_id", "invoice_id");

-- CreateIndex
CREATE INDEX "credit_notes_tenant_id_status_idx" ON "credit_notes"("tenant_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "credit_notes_tenant_id_number_key" ON "credit_notes"("tenant_id", "number");

-- CreateIndex
CREATE UNIQUE INDEX "credit_notes_tenant_id_sequence_key" ON "credit_notes"("tenant_id", "sequence");

-- CreateIndex
CREATE UNIQUE INDEX "credit_notes_tenant_id_request_key_key" ON "credit_notes"("tenant_id", "request_key");

-- AddForeignKey
ALTER TABLE "fee_components" ADD CONSTRAINT "fee_components_tenant_id_fee_plan_id_fkey" FOREIGN KEY ("tenant_id", "fee_plan_id") REFERENCES "fee_plans"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "discount_rules" ADD CONSTRAINT "discount_rules_tenant_id_fee_plan_id_fkey" FOREIGN KEY ("tenant_id", "fee_plan_id") REFERENCES "fee_plans"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "fee_assignments" ADD CONSTRAINT "fee_assignments_tenant_id_child_id_fkey" FOREIGN KEY ("tenant_id", "child_id") REFERENCES "children"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "fee_assignments" ADD CONSTRAINT "fee_assignments_tenant_id_fee_plan_id_fkey" FOREIGN KEY ("tenant_id", "fee_plan_id") REFERENCES "fee_plans"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "invoice_runs" ADD CONSTRAINT "invoice_runs_tenant_id_branch_id_fkey" FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "invoice_runs" ADD CONSTRAINT "invoice_runs_tenant_id_requested_by_fkey" FOREIGN KEY ("tenant_id", "requested_by") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_tenant_id_child_id_fkey" FOREIGN KEY ("tenant_id", "child_id") REFERENCES "children"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_tenant_id_branch_id_fkey" FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_tenant_id_discount_approved_by_fkey" FOREIGN KEY ("tenant_id", "discount_approved_by") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_tenant_id_issued_by_fkey" FOREIGN KEY ("tenant_id", "issued_by") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_tenant_id_late_fee_for_id_fkey" FOREIGN KEY ("tenant_id", "late_fee_for_id") REFERENCES "invoices"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "invoice_lines" ADD CONSTRAINT "invoice_lines_tenant_id_invoice_id_fkey" FOREIGN KEY ("tenant_id", "invoice_id") REFERENCES "invoices"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_tenant_id_guardian_id_fkey" FOREIGN KEY ("tenant_id", "guardian_id") REFERENCES "guardians"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_tenant_id_recorded_by_fkey" FOREIGN KEY ("tenant_id", "recorded_by") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_tenant_id_reverses_id_fkey" FOREIGN KEY ("tenant_id", "reverses_id") REFERENCES "payments"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "payment_allocations" ADD CONSTRAINT "payment_allocations_tenant_id_payment_id_fkey" FOREIGN KEY ("tenant_id", "payment_id") REFERENCES "payments"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "payment_allocations" ADD CONSTRAINT "payment_allocations_tenant_id_invoice_id_fkey" FOREIGN KEY ("tenant_id", "invoice_id") REFERENCES "invoices"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "credit_notes" ADD CONSTRAINT "credit_notes_tenant_id_invoice_id_fkey" FOREIGN KEY ("tenant_id", "invoice_id") REFERENCES "invoices"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "credit_notes" ADD CONSTRAINT "credit_notes_tenant_id_created_by_fkey" FOREIGN KEY ("tenant_id", "created_by") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "credit_notes" ADD CONSTRAINT "credit_notes_tenant_id_decided_by_fkey" FOREIGN KEY ("tenant_id", "decided_by") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- One plan at a time (Domain Part 5), and one invoice for a child and a cycle.
CREATE UNIQUE INDEX "fee_assignments_open_key" ON "fee_assignments" ("tenant_id", "child_id")
  WHERE "ends_on" IS NULL;
CREATE UNIQUE INDEX "invoices_child_cycle_key" ON "invoices" ("tenant_id", "child_id", "cycle")
  WHERE "kind" = 'CYCLE';
-- BR-10: one late fee for an overdue invoice.
CREATE UNIQUE INDEX "invoices_late_fee_for_key" ON "invoices" ("tenant_id", "late_fee_for_id")
  WHERE "late_fee_for_id" IS NOT NULL;
-- What a payment covers from the start: each invoice once. Its credit can go there later.
CREATE UNIQUE INDEX "payment_allocations_initial_key"
  ON "payment_allocations" ("tenant_id", "payment_id", "invoice_id") WHERE "initial";
-- What is still open, for balances, aging and the overdue job.
CREATE INDEX "invoices_open_idx" ON "invoices" ("tenant_id", "due_date")
  WHERE "status" <> 'DRAFT' AND "balance_minor" > 0;
-- Runs that nobody finished: next to nothing, and asked for every few minutes.
CREATE INDEX "invoice_runs_waiting_idx" ON "invoice_runs" ("updated_at")
  WHERE "status" IN ('QUEUED', 'RUNNING');

-- --------------------------------------------------------------------------
-- updated_at, for writes that do not come through Prisma.
-- --------------------------------------------------------------------------
ALTER TABLE "fee_plans" ALTER COLUMN "updated_at" SET DEFAULT now();
ALTER TABLE "fee_components" ALTER COLUMN "updated_at" SET DEFAULT now();
ALTER TABLE "discount_rules" ALTER COLUMN "updated_at" SET DEFAULT now();
ALTER TABLE "fee_assignments" ALTER COLUMN "updated_at" SET DEFAULT now();
ALTER TABLE "invoice_runs" ALTER COLUMN "updated_at" SET DEFAULT now();
ALTER TABLE "invoices" ALTER COLUMN "updated_at" SET DEFAULT now();
ALTER TABLE "invoice_lines" ALTER COLUMN "updated_at" SET DEFAULT now();
ALTER TABLE "payments" ALTER COLUMN "updated_at" SET DEFAULT now();
ALTER TABLE "payment_allocations" ALTER COLUMN "updated_at" SET DEFAULT now();
ALTER TABLE "credit_notes" ALTER COLUMN "updated_at" SET DEFAULT now();
CREATE TRIGGER fee_plans_set_updated_at
  BEFORE UPDATE ON "fee_plans"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER fee_components_set_updated_at
  BEFORE UPDATE ON "fee_components"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER discount_rules_set_updated_at
  BEFORE UPDATE ON "discount_rules"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER fee_assignments_set_updated_at
  BEFORE UPDATE ON "fee_assignments"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER invoice_runs_set_updated_at
  BEFORE UPDATE ON "invoice_runs"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER invoices_set_updated_at
  BEFORE UPDATE ON "invoices"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER credit_notes_set_updated_at
  BEFORE UPDATE ON "credit_notes"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- --------------------------------------------------------------------------
-- Invariants of one row.
-- --------------------------------------------------------------------------
ALTER TABLE "tenant_settings"
  ADD CONSTRAINT "tenant_settings_billing_check" CHECK (
    "billing_due_days" BETWEEN 0 AND 90
    AND "billing_reminder_days" IS NOT NULL
    AND cardinality("billing_reminder_days") <= 10
    AND array_position("billing_reminder_days", NULL) IS NULL
    AND 0 < ALL ("billing_reminder_days")
    AND ("payment_instructions_ar" IS NULL) = ("payment_instructions_en" IS NULL)
  ),
  ADD CONSTRAINT "tenant_settings_late_fee_check" CHECK (
    ("late_fee_type" IS NULL) = ("late_fee_grace_days" IS NULL)
    AND ("late_fee_type" IS NOT DISTINCT FROM 'FLAT') = ("late_fee_amount_minor" IS NOT NULL)
    AND ("late_fee_type" IS NOT DISTINCT FROM 'PERCENTAGE') = ("late_fee_rate_bp" IS NOT NULL)
    AND "late_fee_grace_days" BETWEEN 0 AND 90
    AND "late_fee_amount_minor" > 0
    AND "late_fee_rate_bp" BETWEEN 1 AND 10000
  );

ALTER TABLE "fee_plans"
  ADD CONSTRAINT "fee_plans_version_check" CHECK ("version" > 0);

ALTER TABLE "fee_components"
  ADD CONSTRAINT "fee_components_amount_check" CHECK ("amount_minor" >= 0);

ALTER TABLE "discount_rules"
  ADD CONSTRAINT "discount_rules_terms_check" CHECK (
    ("type" = 'FIXED') = ("amount_minor" IS NOT NULL)
    AND ("type" = 'PERCENTAGE') = ("rate_bp" IS NOT NULL)
    AND jsonb_typeof("tiers") = 'array'
    AND ("type" = 'SIBLING') = ("tiers" <> '[]'::jsonb)
    AND "amount_minor" > 0
    AND "rate_bp" BETWEEN 1 AND 10000
  ),
  ADD CONSTRAINT "discount_rules_version_check" CHECK ("version" > 0);

ALTER TABLE "fee_assignments"
  ADD CONSTRAINT "fee_assignments_days_check" CHECK ("ends_on" >= "starts_on"),
  ADD CONSTRAINT "fee_assignments_version_check" CHECK ("version" > 0);

ALTER TABLE "invoice_runs"
  ADD CONSTRAINT "invoice_runs_cycle_check" CHECK ("cycle" ~ '^20[0-9]{2}-(0[1-9]|1[0-2])$'),
  ADD CONSTRAINT "invoice_runs_finished_check" CHECK (
    ("status" IN ('COMPLETED', 'FAILED')) = ("finished_at" IS NOT NULL)
  ),
  ADD CONSTRAINT "invoice_runs_counts_check" CHECK (
    LEAST("total", "done", "created", "refreshed", "kept", "missing_assignment", "failed") >= 0
  );

ALTER TABLE "invoices"
  ADD CONSTRAINT "invoices_cycle_check" CHECK (
    "cycle" ~ '^20[0-9]{2}-(0[1-9]|1[0-2])$' AND "period_to" >= "period_from"
  ),
  ADD CONSTRAINT "invoices_kind_check" CHECK (
    ("kind" = 'PENALTY') = ("late_fee_for_id" IS NOT NULL)
    AND "late_fee_for_id" IS DISTINCT FROM "id"
  ),
  ADD CONSTRAINT "invoices_total_check" CHECK (
    "subtotal_minor" >= 0
    AND "discount_minor" BETWEEN 0 AND "subtotal_minor"
    AND "total_minor" = "subtotal_minor" - "discount_minor" + "adjustment_minor"
    AND "total_minor" >= 0
  ),
  -- What is paid and credited never passes the total.
  ADD CONSTRAINT "invoices_balance_check" CHECK (
    "paid_minor" >= 0 AND "credited_minor" >= 0 AND "balance_minor" >= 0
    AND "balance_minor" = "total_minor" - "paid_minor" - "credited_minor"
  ),
  ADD CONSTRAINT "invoices_issued_check" CHECK (
    num_nonnulls("number", "sequence", "issued_at", "issued_by", "due_date")
      = CASE WHEN "status" = 'DRAFT' THEN 0 ELSE 5 END
    AND "due_date" >= ("issued_at" AT TIME ZONE 'UTC')::date - 1
    AND ("status" <> 'DRAFT' OR ("overdue_since" IS NULL AND "late_fee_at" IS NULL))
  ),
  ADD CONSTRAINT "invoices_approval_check" CHECK (
    ("discount_approved_at" IS NULL) = ("discount_approved_by" IS NULL)
  ),
  ADD CONSTRAINT "invoices_flags_check" CHECK (
    "flags" IS NOT NULL AND "flags" <@ ARRAY['prorated', 'unusual_amount', 'zero_total']::varchar[]
  ),
  ADD CONSTRAINT "invoices_version_check" CHECK ("version" > 0);

ALTER TABLE "invoice_lines"
  ADD CONSTRAINT "invoice_lines_amount_check" CHECK (
    CASE "type"
      WHEN 'DISCOUNT' THEN "amount_minor" <= 0
      WHEN 'ADJUSTMENT' THEN "amount_minor" <> 0
      ELSE "amount_minor" >= 0
    END
  ),
  -- BR-06: nobody writes an amount by hand without a reason.
  ADD CONSTRAINT "invoice_lines_reason_check" CHECK (
    ("type" = 'ADJUSTMENT') = ("reason" IS NOT NULL)
    AND ("type" = 'ADJUSTMENT') = ("snapshot" IS NULL)
    AND ("reason" IS NULL OR btrim("reason") <> '')
  );

ALTER TABLE "payments"
  ADD CONSTRAINT "payments_amount_check" CHECK (
    "amount_minor" <> 0
    AND ("amount_minor" < 0) = ("reverses_id" IS NOT NULL)
    AND ("amount_minor" < 0) = ("reason" IS NOT NULL)
  );

ALTER TABLE "payment_allocations"
  ADD CONSTRAINT "payment_allocations_amount_check" CHECK (
    "amount_minor" <> 0 AND (NOT "initial" OR "amount_minor" > 0)
  );

ALTER TABLE "credit_notes"
  ADD CONSTRAINT "credit_notes_amount_check" CHECK ("amount_minor" > 0),
  ADD CONSTRAINT "credit_notes_decided_check" CHECK (
    ("status" = 'PENDING') = ("decided_at" IS NULL)
    AND ("status" = 'PENDING') = ("decided_by" IS NULL)
    AND ("status" = 'REJECTED') = ("decision_note" IS NOT NULL)
    AND num_nonnulls("number", "sequence") = CASE WHEN "status" = 'APPROVED' THEN 2 ELSE 0 END
  );

-- --------------------------------------------------------------------------
-- The projection. It only assigns, so that RLS still answers first.
-- --------------------------------------------------------------------------
CREATE FUNCTION invoice_project()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF NEW.status = 'DRAFT' THEN
    NEW.paid_minor := 0;
    NEW.credited_minor := 0;
    NEW.balance_minor := NEW.total_minor;
    RETURN NEW;
  END IF;
  -- The row is locked by now, and this reads what was committed before the lock was given.
  SELECT coalesce(sum(amount_minor), 0) INTO NEW.paid_minor
    FROM public.payment_allocations
   WHERE tenant_id = NEW.tenant_id AND invoice_id = NEW.id;
  SELECT coalesce(sum(amount_minor), 0) INTO NEW.credited_minor
    FROM public.credit_notes
   WHERE tenant_id = NEW.tenant_id AND invoice_id = NEW.id AND status = 'APPROVED';
  NEW.balance_minor := NEW.total_minor - NEW.paid_minor - NEW.credited_minor;
  NEW.status := CASE
    WHEN NEW.balance_minor <= 0 AND NEW.credited_minor > 0 THEN 'CREDIT_ADJUSTED'
    WHEN NEW.balance_minor <= 0 THEN 'PAID'
    WHEN NEW.overdue_since IS NOT NULL THEN 'OVERDUE'
    WHEN NEW.paid_minor + NEW.credited_minor > 0 THEN 'PARTIALLY_PAID'
    ELSE 'ISSUED'
  END::public.invoice_status;
  RETURN NEW;
END
$$;
CREATE TRIGGER invoices_project
  BEFORE INSERT OR UPDATE ON "invoices"
  FOR EACH ROW EXECUTE FUNCTION invoice_project();

-- --------------------------------------------------------------------------
-- What changes and what does not. These fire AFTER, so that the RLS check comes first and
-- another tenant's row gets its answer.
-- --------------------------------------------------------------------------
CREATE FUNCTION fee_assignment_guard()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND (NEW.id, NEW.tenant_id, NEW.child_id, NEW.fee_plan_id)
     IS DISTINCT FROM (OLD.id, OLD.tenant_id, OLD.child_id, OLD.fee_plan_id) THEN
    RAISE EXCEPTION 'another plan is another assignment'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'fee_assignments_immutable';
  END IF;
  PERFORM 1 FROM public.children
    WHERE tenant_id = NEW.tenant_id AND id = NEW.child_id FOR UPDATE;
  IF EXISTS (
    SELECT 1 FROM public.fee_assignments
     WHERE tenant_id = NEW.tenant_id AND child_id = NEW.child_id AND id <> NEW.id
       AND daterange(starts_on, ends_on, '[]') && daterange(NEW.starts_on, NEW.ends_on, '[]')
  ) THEN
    RAISE EXCEPTION 'the child has another plan on some of these days'
      USING ERRCODE = 'exclusion_violation', CONSTRAINT = 'fee_assignments_overlap';
  END IF;
  RETURN NULL;
END
$$;

CREATE FUNCTION invoice_guard()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_fees bigint;
  v_discounts bigint;
  v_adjustments bigint;
  v_by_hand boolean;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'DRAFT' THEN
      RAISE EXCEPTION 'an invoice starts as a draft'
        USING ERRCODE = 'check_violation', CONSTRAINT = 'invoices_transition_check';
    END IF;
    RETURN NULL;
  END IF;
  IF TG_OP = 'DELETE' THEN
    IF OLD.status <> 'DRAFT' THEN
      RAISE EXCEPTION 'an issued invoice is never removed'
        USING ERRCODE = 'check_violation', CONSTRAINT = 'invoices_immutable';
    END IF;
    RETURN NULL;
  END IF;
  IF (NEW.id, NEW.tenant_id, NEW.kind, NEW.child_id, NEW.cycle, NEW.late_fee_for_id, NEW.created_at)
     IS DISTINCT FROM
     (OLD.id, OLD.tenant_id, OLD.kind, OLD.child_id, OLD.cycle, OLD.late_fee_for_id, OLD.created_at) THEN
    RAISE EXCEPTION 'an invoice is never given to another child or cycle'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'invoices_immutable';
  END IF;
  IF OLD.status <> 'DRAFT' THEN
    -- BR-08. What is left is the projection, and that it is overdue.
    IF NEW.status = 'DRAFT'
       OR (NEW.number, NEW.sequence, NEW.branch_id, NEW.period_from, NEW.period_to, NEW.currency,
           NEW.subtotal_minor, NEW.discount_minor, NEW.adjustment_minor, NEW.total_minor,
           NEW.flags, NEW.discount_approved_by, NEW.discount_approved_at, NEW.issued_at,
           NEW.issued_by, NEW.due_date, NEW.version)
          IS DISTINCT FROM
          (OLD.number, OLD.sequence, OLD.branch_id, OLD.period_from, OLD.period_to, OLD.currency,
           OLD.subtotal_minor, OLD.discount_minor, OLD.adjustment_minor, OLD.total_minor,
           OLD.flags, OLD.discount_approved_by, OLD.discount_approved_at, OLD.issued_at,
           OLD.issued_by, OLD.due_date, OLD.version)
       OR (OLD.overdue_since IS NOT NULL AND NEW.overdue_since IS DISTINCT FROM OLD.overdue_since)
       OR (OLD.late_fee_at IS NOT NULL AND NEW.late_fee_at IS DISTINCT FROM OLD.late_fee_at) THEN
      RAISE EXCEPTION 'an issued invoice never changes'
        USING ERRCODE = 'check_violation', CONSTRAINT = 'invoices_immutable';
    END IF;
    RETURN NULL;
  END IF;
  IF NEW.status = 'DRAFT' THEN
    RETURN NULL;
  END IF;
  -- It is issued now.
  SELECT coalesce(sum(amount_minor) FILTER (WHERE type NOT IN ('DISCOUNT', 'ADJUSTMENT')), 0),
         -coalesce(sum(amount_minor) FILTER (WHERE type = 'DISCOUNT'), 0),
         coalesce(sum(amount_minor) FILTER (WHERE type = 'ADJUSTMENT'), 0),
         coalesce(bool_or(type = 'ADJUSTMENT' AND amount_minor < 0), false)
    INTO v_fees, v_discounts, v_adjustments, v_by_hand
    FROM public.invoice_lines
   WHERE tenant_id = NEW.tenant_id AND invoice_id = NEW.id;
  IF (v_fees, v_discounts, v_adjustments)
     IS DISTINCT FROM
     (NEW.subtotal_minor::bigint, NEW.discount_minor::bigint, NEW.adjustment_minor::bigint) THEN
    RAISE EXCEPTION 'the lines do not sum to the invoice'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'invoices_lines_check';
  END IF;
  IF v_by_hand AND NEW.discount_approved_at IS NULL THEN
    RAISE EXCEPTION 'a manual discount waits for the approval of an owner'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'invoices_discount_approval_check';
  END IF;
  IF NEW.sequence IS DISTINCT FROM 1 + coalesce((
       SELECT max(sequence) FROM public.invoices WHERE tenant_id = NEW.tenant_id AND id <> NEW.id
     ), 0) THEN
    RAISE EXCEPTION 'invoice numbers have no gaps'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'invoices_sequence_check';
  END IF;
  RETURN NULL;
END
$$;

CREATE FUNCTION invoice_line_guard()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_line public.invoice_lines := CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  v_status public.invoice_status;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'a line is replaced, not changed'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'invoice_lines_immutable';
  END IF;
  SELECT status INTO v_status FROM public.invoices
   WHERE tenant_id = v_line.tenant_id AND id = v_line.invoice_id FOR SHARE;
  IF v_status <> 'DRAFT' THEN
    RAISE EXCEPTION 'an issued invoice never changes'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'invoice_lines_immutable';
  END IF;
  RETURN NULL;
END
$$;

CREATE FUNCTION payment_guard()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF NEW.sequence IS DISTINCT FROM 1 + coalesce((
       SELECT max(sequence) FROM public.payments WHERE tenant_id = NEW.tenant_id AND id <> NEW.id
     ), 0) THEN
    RAISE EXCEPTION 'receipt numbers have no gaps'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'payments_sequence_check';
  END IF;
  IF NEW.reverses_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.payments
     WHERE tenant_id = NEW.tenant_id AND id = NEW.reverses_id AND reverses_id IS NULL
       AND (guardian_id, currency, method, -amount_minor)
         = (NEW.guardian_id, NEW.currency, NEW.method, NEW.amount_minor)
  ) THEN
    RAISE EXCEPTION 'a counter-entry takes back the whole payment'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'payments_reversal_check';
  END IF;
  RETURN NULL;
END
$$;

-- At the end of the transaction, a payment that was taken back covers nothing.
CREATE FUNCTION payment_reversal_guard()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF (SELECT coalesce(sum(amount_minor), 0) FROM public.payment_allocations
       WHERE tenant_id = NEW.tenant_id AND payment_id = NEW.reverses_id) <> 0 THEN
    RAISE EXCEPTION 'a reversed payment still covers an invoice'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'payments_reversal_check';
  END IF;
  RETURN NULL;
END
$$;

CREATE FUNCTION payment_allocation_guard()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_payment public.payments;
  v_covered bigint;
  v_here bigint;
BEGIN
  -- One at a time for a payment, or two could spend the same credit.
  SELECT * INTO v_payment FROM public.payments
   WHERE tenant_id = NEW.tenant_id AND id = NEW.payment_id FOR UPDATE;
  SELECT coalesce(sum(amount_minor), 0),
         coalesce(sum(amount_minor) FILTER (WHERE invoice_id = NEW.invoice_id), 0)
    INTO v_covered, v_here
    FROM public.payment_allocations
   WHERE tenant_id = NEW.tenant_id AND payment_id = NEW.payment_id;
  IF v_covered NOT BETWEEN 0 AND v_payment.amount_minor OR v_here < 0 THEN
    RAISE EXCEPTION 'a payment covers no more than its amount'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'payment_allocations_payment_check';
  END IF;
  IF NEW.amount_minor > 0 AND EXISTS (
    SELECT 1 FROM public.payments WHERE tenant_id = NEW.tenant_id AND reverses_id = NEW.payment_id
  ) THEN
    RAISE EXCEPTION 'a reversed payment covers nothing'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'payment_allocations_payment_check';
  END IF;
  -- The projection does the rest, and invoices_balance_check stops what is too much.
  UPDATE public.invoices SET updated_at = now()
   WHERE tenant_id = NEW.tenant_id AND id = NEW.invoice_id
     AND status <> 'DRAFT' AND currency = v_payment.currency;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'a payment covers issued invoices in its currency'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'payment_allocations_invoice_check';
  END IF;
  RETURN NULL;
END
$$;

CREATE FUNCTION credit_note_guard()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'PENDING' OR NOT EXISTS (
      SELECT 1 FROM public.invoices
       WHERE tenant_id = NEW.tenant_id AND id = NEW.invoice_id
         AND status <> 'DRAFT' AND currency = NEW.currency
    ) THEN
      RAISE EXCEPTION 'a credit note starts as pending, for an issued invoice'
        USING ERRCODE = 'check_violation', CONSTRAINT = 'credit_notes_transition_check';
    END IF;
    RETURN NULL;
  END IF;
  IF TG_OP = 'DELETE' OR OLD.status <> 'PENDING'
     OR (NEW.id, NEW.tenant_id, NEW.invoice_id, NEW.currency, NEW.amount_minor, NEW.reason,
         NEW.created_by, NEW.request_key, NEW.created_at)
        IS DISTINCT FROM
        (OLD.id, OLD.tenant_id, OLD.invoice_id, OLD.currency, OLD.amount_minor, OLD.reason,
         OLD.created_by, OLD.request_key, OLD.created_at) THEN
    RAISE EXCEPTION 'a credit note is decided once and never changes'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'credit_notes_immutable';
  END IF;
  IF NEW.status = 'APPROVED' THEN
    IF NEW.sequence IS DISTINCT FROM 1 + coalesce((
         SELECT max(sequence) FROM public.credit_notes
          WHERE tenant_id = NEW.tenant_id AND id <> NEW.id
       ), 0) THEN
      RAISE EXCEPTION 'credit note numbers have no gaps'
        USING ERRCODE = 'check_violation', CONSTRAINT = 'credit_notes_sequence_check';
    END IF;
    UPDATE public.invoices SET updated_at = now()
     WHERE tenant_id = NEW.tenant_id AND id = NEW.invoice_id;
  END IF;
  RETURN NULL;
END
$$;

CREATE TRIGGER fee_assignments_guard
  AFTER INSERT OR UPDATE ON "fee_assignments"
  FOR EACH ROW EXECUTE FUNCTION fee_assignment_guard();
CREATE TRIGGER invoices_guard
  AFTER INSERT OR UPDATE OR DELETE ON "invoices"
  FOR EACH ROW EXECUTE FUNCTION invoice_guard();
CREATE TRIGGER invoice_lines_guard
  AFTER INSERT OR UPDATE OR DELETE ON "invoice_lines"
  FOR EACH ROW EXECUTE FUNCTION invoice_line_guard();
CREATE TRIGGER payments_guard
  AFTER INSERT ON "payments"
  FOR EACH ROW EXECUTE FUNCTION payment_guard();
CREATE TRIGGER payments_once_guard
  AFTER UPDATE OR DELETE ON "payments"
  FOR EACH ROW EXECUTE FUNCTION written_once_guard();
CREATE CONSTRAINT TRIGGER payments_reversal_guard
  AFTER INSERT ON "payments" DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW WHEN (NEW.reverses_id IS NOT NULL) EXECUTE FUNCTION payment_reversal_guard();
CREATE TRIGGER payment_allocations_guard
  AFTER INSERT ON "payment_allocations"
  FOR EACH ROW EXECUTE FUNCTION payment_allocation_guard();
CREATE TRIGGER payment_allocations_once_guard
  AFTER UPDATE OR DELETE ON "payment_allocations"
  FOR EACH ROW EXECUTE FUNCTION written_once_guard();
CREATE TRIGGER credit_notes_guard
  AFTER INSERT OR UPDATE OR DELETE ON "credit_notes"
  FOR EACH ROW EXECUTE FUNCTION credit_note_guard();

-- --------------------------------------------------------------------------
-- RLS.
-- --------------------------------------------------------------------------
ALTER TABLE "fee_plans" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "fee_plans" FORCE ROW LEVEL SECURITY;
ALTER TABLE "fee_components" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "fee_components" FORCE ROW LEVEL SECURITY;
ALTER TABLE "discount_rules" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "discount_rules" FORCE ROW LEVEL SECURITY;
ALTER TABLE "fee_assignments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "fee_assignments" FORCE ROW LEVEL SECURITY;
ALTER TABLE "invoice_runs" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "invoice_runs" FORCE ROW LEVEL SECURITY;
ALTER TABLE "invoices" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "invoices" FORCE ROW LEVEL SECURITY;
ALTER TABLE "invoice_lines" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "invoice_lines" FORCE ROW LEVEL SECURITY;
ALTER TABLE "payments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "payments" FORCE ROW LEVEL SECURITY;
ALTER TABLE "payment_allocations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "payment_allocations" FORCE ROW LEVEL SECURITY;
ALTER TABLE "credit_notes" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "credit_notes" FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_standard ON "fee_plans"
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);

CREATE POLICY tenant_standard ON "fee_components"
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);

CREATE POLICY tenant_standard ON "discount_rules"
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);

CREATE POLICY tenant_standard ON "fee_assignments"
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);

CREATE POLICY tenant_standard ON "invoice_runs"
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);

CREATE POLICY tenant_standard ON "invoices"
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);

CREATE POLICY tenant_standard ON "invoice_lines"
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);

CREATE POLICY tenant_standard ON "payments"
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);

CREATE POLICY tenant_standard ON "payment_allocations"
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);

CREATE POLICY tenant_standard ON "credit_notes"
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);

-- --------------------------------------------------------------------------
-- The cross-tenant tripwire (ADR-012), and the questions of the two jobs: which tenants
-- have an invoice that is due, and which have a run that nobody finished.
-- --------------------------------------------------------------------------
GRANT SELECT (id, tenant_id) ON "fee_plans" TO kf_resolver;
GRANT SELECT (id, tenant_id) ON "discount_rules" TO kf_resolver;
GRANT SELECT (id, tenant_id, status, updated_at) ON "invoice_runs" TO kf_resolver;
GRANT SELECT (id, tenant_id, status, due_date, balance_minor) ON "invoices" TO kf_resolver;
GRANT SELECT (id, tenant_id) ON "payments" TO kf_resolver;
GRANT SELECT (id, tenant_id) ON "credit_notes" TO kf_resolver;
CREATE POLICY resolver_read ON "fee_plans" FOR SELECT TO kf_resolver USING (true);
CREATE POLICY resolver_read ON "discount_rules" FOR SELECT TO kf_resolver USING (true);
CREATE POLICY resolver_read ON "invoice_runs" FOR SELECT TO kf_resolver USING (true);
CREATE POLICY resolver_read ON "invoices" FOR SELECT TO kf_resolver USING (true);
CREATE POLICY resolver_read ON "payments" FOR SELECT TO kf_resolver USING (true);
CREATE POLICY resolver_read ON "credit_notes" FOR SELECT TO kf_resolver USING (true);

-- Whether it is overdue is decided on the calendar of the nursery; this only looks ahead.
CREATE FUNCTION due_invoice_tenants()
RETURNS SETOF uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT DISTINCT tenant_id FROM public.invoices
   WHERE status <> 'DRAFT' AND balance_minor > 0
     AND due_date <= (now() AT TIME ZONE 'UTC')::date + 1
$$;

CREATE FUNCTION waiting_invoice_runs(p_before timestamptz)
RETURNS TABLE (tenant_id uuid, run_id uuid)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT r.tenant_id, r.id FROM public.invoice_runs r
   WHERE r.status IN ('QUEUED', 'RUNNING') AND r.updated_at < p_before
$$;

REVOKE ALL ON FUNCTION due_invoice_tenants() FROM PUBLIC;
REVOKE ALL ON FUNCTION waiting_invoice_runs(timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION due_invoice_tenants() TO kf_api, kf_worker;
GRANT EXECUTE ON FUNCTION waiting_invoice_runs(timestamptz) TO kf_api, kf_worker;

GRANT CREATE ON SCHEMA public TO kf_resolver;
ALTER FUNCTION due_invoice_tenants() OWNER TO kf_resolver;
ALTER FUNCTION waiting_invoice_runs(timestamptz) OWNER TO kf_resolver;
SET ROLE kf_resolver;
CREATE OR REPLACE FUNCTION belongs_to_another_tenant(p_table text, p_id uuid)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_current uuid := NULLIF(current_setting('app.tenant_id', true), '')::uuid;
  v_owner uuid;
BEGIN
  IF v_current IS NULL THEN
    RETURN false;
  END IF;
  CASE p_table
    WHEN 'users' THEN
      SELECT tenant_id INTO v_owner FROM public.users WHERE id = p_id;
    WHEN 'branches' THEN
      SELECT tenant_id INTO v_owner FROM public.branches WHERE id = p_id;
    WHEN 'classrooms' THEN
      SELECT tenant_id INTO v_owner FROM public.classrooms WHERE id = p_id;
    WHEN 'user_roles' THEN
      SELECT tenant_id INTO v_owner FROM public.user_roles WHERE id = p_id;
    WHEN 'refresh_token_families' THEN
      SELECT tenant_id INTO v_owner FROM public.refresh_token_families WHERE id = p_id;
    WHEN 'children' THEN
      SELECT tenant_id INTO v_owner FROM public.children WHERE id = p_id;
    WHEN 'guardians' THEN
      SELECT tenant_id INTO v_owner FROM public.guardians WHERE id = p_id;
    WHEN 'authorized_pickups' THEN
      SELECT tenant_id INTO v_owner FROM public.authorized_pickups WHERE id = p_id;
    WHEN 'medical_records' THEN
      SELECT tenant_id INTO v_owner FROM public.medical_records WHERE id = p_id;
    WHEN 'child_documents' THEN
      SELECT tenant_id INTO v_owner FROM public.child_documents WHERE id = p_id;
    WHEN 'media_assets' THEN
      SELECT tenant_id INTO v_owner FROM public.media_assets WHERE id = p_id;
    WHEN 'attendance_days' THEN
      SELECT tenant_id INTO v_owner FROM public.attendance_days WHERE id = p_id;
    WHEN 'attendance_events' THEN
      SELECT tenant_id INTO v_owner FROM public.attendance_events WHERE id = p_id;
    WHEN 'attendance_amendments' THEN
      SELECT tenant_id INTO v_owner FROM public.attendance_amendments WHERE id = p_id;
    WHEN 'activity_entries' THEN
      SELECT tenant_id INTO v_owner FROM public.activity_entries WHERE id = p_id;
    WHEN 'daily_reports' THEN
      SELECT tenant_id INTO v_owner FROM public.daily_reports WHERE id = p_id;
    WHEN 'medication_authorizations' THEN
      SELECT tenant_id INTO v_owner FROM public.medication_authorizations WHERE id = p_id;
    WHEN 'incidents' THEN
      SELECT tenant_id INTO v_owner FROM public.incidents WHERE id = p_id;
    WHEN 'conversations' THEN
      SELECT tenant_id INTO v_owner FROM public.conversations WHERE id = p_id;
    WHEN 'messages' THEN
      SELECT tenant_id INTO v_owner FROM public.messages WHERE id = p_id;
    WHEN 'announcements' THEN
      SELECT tenant_id INTO v_owner FROM public.announcements WHERE id = p_id;
    WHEN 'notifications' THEN
      SELECT tenant_id INTO v_owner FROM public.notifications WHERE id = p_id;
    WHEN 'push_subscriptions' THEN
      SELECT tenant_id INTO v_owner FROM public.push_subscriptions WHERE id = p_id;
    WHEN 'fee_plans' THEN
      SELECT tenant_id INTO v_owner FROM public.fee_plans WHERE id = p_id;
    WHEN 'discount_rules' THEN
      SELECT tenant_id INTO v_owner FROM public.discount_rules WHERE id = p_id;
    WHEN 'invoice_runs' THEN
      SELECT tenant_id INTO v_owner FROM public.invoice_runs WHERE id = p_id;
    WHEN 'invoices' THEN
      SELECT tenant_id INTO v_owner FROM public.invoices WHERE id = p_id;
    WHEN 'payments' THEN
      SELECT tenant_id INTO v_owner FROM public.payments WHERE id = p_id;
    WHEN 'credit_notes' THEN
      SELECT tenant_id INTO v_owner FROM public.credit_notes WHERE id = p_id;
    ELSE
      RAISE EXCEPTION 'belongs_to_another_tenant: % is not covered', p_table;
  END CASE;
  -- Not found: a miss, not an attempt. A platform row has no tenant, and naming one
  -- from inside a tenant is an attempt too.
  RETURN FOUND AND v_owner IS DISTINCT FROM v_current;
END
$$;
RESET ROLE;
REVOKE CREATE ON SCHEMA public FROM kf_resolver;
