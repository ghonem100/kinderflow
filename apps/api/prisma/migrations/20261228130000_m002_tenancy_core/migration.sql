-- M-002 - tenancy core (KF-S1-TENANT-001).
--
-- Domain Part 3 rows 1, 2, 3, 5 and 7; Part 5 standards; Part 6.2. Every tenant
-- table after this one hangs off "organizations".
--
-- Rollback: deploy the previous image; the schema stays (Blueprint section 4).

-- CreateEnum
CREATE TYPE "branch_status" AS ENUM ('ACTIVE', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "classroom_status" AS ENUM ('DRAFT', 'ACTIVE', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "subscription_status" AS ENUM ('ACTIVE', 'ENDED');

-- CreateTable
-- @kf-rls SELF_TENANT_ROOT
CREATE TABLE "organizations" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v7(),
    "slug" VARCHAR(63) NOT NULL,
    "name_ar" VARCHAR(200) NOT NULL,
    "name_en" VARCHAR(200) NOT NULL,
    "status" "lifecycle_status" NOT NULL DEFAULT 'PROVISIONING',
    "contact_email" VARCHAR(320),
    "contact_phone" VARCHAR(20),
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "deleted_at" TIMESTAMPTZ(6),

    CONSTRAINT "organizations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
-- @kf-rls TENANT_STANDARD
CREATE TABLE "branches" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v7(),
    "tenant_id" UUID NOT NULL,
    "name_ar" VARCHAR(200) NOT NULL,
    "name_en" VARCHAR(200) NOT NULL,
    "status" "branch_status" NOT NULL DEFAULT 'ACTIVE',
    "address" VARCHAR(500),
    "phone" VARCHAR(20),
    "latitude" DECIMAL(9,6),
    "longitude" DECIMAL(9,6),
    "timezone" VARCHAR(64) NOT NULL,
    "closing_time" TIME(0) NOT NULL,
    "late_pickup_grace_minutes" SMALLINT NOT NULL DEFAULT 0,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "deleted_at" TIMESTAMPTZ(6),

    CONSTRAINT "branches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
-- @kf-rls TENANT_STANDARD
CREATE TABLE "classrooms" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v7(),
    "tenant_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "name_ar" VARCHAR(200) NOT NULL,
    "name_en" VARCHAR(200) NOT NULL,
    "status" "classroom_status" NOT NULL DEFAULT 'DRAFT',
    "capacity" SMALLINT NOT NULL,
    "age_min_months" SMALLINT NOT NULL,
    "age_max_months" SMALLINT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "deleted_at" TIMESTAMPTZ(6),

    CONSTRAINT "classrooms_pkey" PRIMARY KEY ("id")
);

-- CreateTable
-- @kf-rls TENANT_STANDARD
CREATE TABLE "subscriptions" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v7(),
    "tenant_id" UUID NOT NULL,
    "plan_id" UUID NOT NULL,
    "status" "subscription_status" NOT NULL DEFAULT 'ACTIVE',
    "limit_overrides" JSONB,
    "starts_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ends_at" TIMESTAMPTZ(6),
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "subscriptions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
-- @kf-rls TENANT_STANDARD
CREATE TABLE "tenant_settings" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v7(),
    "tenant_id" UUID NOT NULL,
    "locale" VARCHAR(16) NOT NULL,
    "timezone" VARCHAR(64) NOT NULL,
    "quiet_hours_start" TIME(0) NOT NULL,
    "quiet_hours_end" TIME(0) NOT NULL,
    "billing_cycle_day" SMALLINT NOT NULL,
    "retention_years" SMALLINT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "tenant_settings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "organizations_slug_key" ON "organizations"("slug");

-- CreateIndex
CREATE INDEX "branches_tenant_id_status_idx" ON "branches"("tenant_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "branches_tenant_id_id_key" ON "branches"("tenant_id", "id");

-- CreateIndex
CREATE INDEX "classrooms_tenant_id_branch_id_status_idx" ON "classrooms"("tenant_id", "branch_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "classrooms_tenant_id_id_key" ON "classrooms"("tenant_id", "id");

-- CreateIndex
CREATE INDEX "subscriptions_tenant_id_status_idx" ON "subscriptions"("tenant_id", "status");

-- CreateIndex
CREATE INDEX "subscriptions_plan_id_idx" ON "subscriptions"("plan_id");

-- CreateIndex
CREATE UNIQUE INDEX "tenant_settings_tenant_id_key" ON "tenant_settings"("tenant_id");

-- AddForeignKey
ALTER TABLE "branches" ADD CONSTRAINT "branches_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "classrooms" ADD CONSTRAINT "classrooms_tenant_id_branch_id_fkey" FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "subscription_plans"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "tenant_settings" ADD CONSTRAINT "tenant_settings_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- ===========================================================================
-- HAND-WRITTEN BLOCK
-- ===========================================================================

-- updated_at: default for raw inserts, trigger for updates (see M-001).
ALTER TABLE "organizations" ALTER COLUMN "updated_at" SET DEFAULT now();
ALTER TABLE "branches" ALTER COLUMN "updated_at" SET DEFAULT now();
ALTER TABLE "classrooms" ALTER COLUMN "updated_at" SET DEFAULT now();
ALTER TABLE "subscriptions" ALTER COLUMN "updated_at" SET DEFAULT now();
ALTER TABLE "tenant_settings" ALTER COLUMN "updated_at" SET DEFAULT now();

CREATE TRIGGER organizations_set_updated_at
  BEFORE UPDATE ON "organizations"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER branches_set_updated_at
  BEFORE UPDATE ON "branches"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER classrooms_set_updated_at
  BEFORE UPDATE ON "classrooms"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER subscriptions_set_updated_at
  BEFORE UPDATE ON "subscriptions"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER tenant_settings_set_updated_at
  BEFORE UPDATE ON "tenant_settings"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- --------------------------------------------------------------------------
-- Invariants.
-- --------------------------------------------------------------------------
ALTER TABLE "organizations"
  -- Lower case only: the slug is typed at login, and "ABC" must not be a second
  -- tenant beside "abc".
  ADD CONSTRAINT "organizations_slug_check" CHECK ("slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  ADD CONSTRAINT "organizations_version_check" CHECK ("version" > 0);

ALTER TABLE "branches"
  ADD CONSTRAINT "branches_latitude_check" CHECK ("latitude" BETWEEN -90 AND 90),
  ADD CONSTRAINT "branches_longitude_check" CHECK ("longitude" BETWEEN -180 AND 180),
  ADD CONSTRAINT "branches_geo_pair_check" CHECK (("latitude" IS NULL) = ("longitude" IS NULL)),
  ADD CONSTRAINT "branches_grace_check" CHECK ("late_pickup_grace_minutes" BETWEEN 0 AND 240),
  ADD CONSTRAINT "branches_version_check" CHECK ("version" > 0);

ALTER TABLE "classrooms"
  ADD CONSTRAINT "classrooms_capacity_check" CHECK ("capacity" > 0),
  ADD CONSTRAINT "classrooms_age_range_check"
    CHECK ("age_min_months" >= 0 AND "age_min_months" < "age_max_months"),
  ADD CONSTRAINT "classrooms_version_check" CHECK ("version" > 0);

ALTER TABLE "subscriptions"
  ADD CONSTRAINT "subscriptions_period_check" CHECK ("ends_at" IS NULL OR "ends_at" > "starts_at"),
  ADD CONSTRAINT "subscriptions_ended_check" CHECK ("status" <> 'ENDED' OR "ends_at" IS NOT NULL),
  ADD CONSTRAINT "subscriptions_version_check" CHECK ("version" > 0);

ALTER TABLE "tenant_settings"
  -- 28 at most, so that every month has the day.
  ADD CONSTRAINT "tenant_settings_billing_day_check" CHECK ("billing_cycle_day" BETWEEN 1 AND 28),
  ADD CONSTRAINT "tenant_settings_retention_check" CHECK ("retention_years" > 0),
  ADD CONSTRAINT "tenant_settings_version_check" CHECK ("version" > 0);

-- Domain Part 3 row 5: "unique(tenant_id) where active".
CREATE UNIQUE INDEX "subscriptions_one_active_per_tenant"
  ON "subscriptions" ("tenant_id") WHERE "status" = 'ACTIVE';

-- --------------------------------------------------------------------------
-- RLS.
--
-- NULLIF: once a pooled connection has set app.tenant_id, the setting reverts to
-- '' after COMMIT, and ''::uuid raises instead of matching no row.
-- --------------------------------------------------------------------------
ALTER TABLE "organizations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "organizations" FORCE ROW LEVEL SECURITY;
ALTER TABLE "branches" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "branches" FORCE ROW LEVEL SECURITY;
ALTER TABLE "classrooms" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "classrooms" FORCE ROW LEVEL SECURITY;
ALTER TABLE "subscriptions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "subscriptions" FORCE ROW LEVEL SECURITY;
ALTER TABLE "tenant_settings" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "tenant_settings" FORCE ROW LEVEL SECURITY;

-- The row IS the tenant, so the discriminator is `id` (ADR-010 L-6).
CREATE POLICY self_tenant_root ON "organizations"
  USING (id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);

-- The platform console lists tenants (API Contract section 2.17), which no tenant
-- context can do. SELECT only, and only this table: what is inside a tenant stays
-- behind break-glass, and every write still names its tenant.
CREATE POLICY platform_registry ON "organizations"
  FOR SELECT
  USING (current_setting('app.platform', true) = 'on');

CREATE POLICY tenant_standard ON "branches"
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);

CREATE POLICY tenant_standard ON "classrooms"
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);

CREATE POLICY tenant_standard ON "subscriptions"
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);

CREATE POLICY tenant_standard ON "tenant_settings"
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
