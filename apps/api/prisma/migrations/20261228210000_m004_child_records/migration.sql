-- M-004 - the child record (KF-S2-CHILD-001; Domain Part 3 rows 15 to 23).
--
-- Every reference between these tables is (tenant_id, x_id) to (tenant_id, id), so
-- that PostgreSQL refuses a link into another tenant even when RLS is bypassed.
--
-- Rollback: deploy the previous image; the tables stay empty and unused (Blueprint
-- section 4).

-- CreateEnum
CREATE TYPE "guardian_relationship" AS ENUM ('MOTHER', 'FATHER', 'GRANDPARENT', 'SIBLING', 'RELATIVE', 'LEGAL_GUARDIAN', 'OTHER');

-- CreateEnum
CREATE TYPE "medical_record_category" AS ENUM ('ALLERGY', 'CONDITION', 'DIET', 'OTHER');

-- CreateEnum
CREATE TYPE "medication_authorization_status" AS ENUM ('PENDING', 'APPROVED', 'REVOKED');

-- CreateEnum
CREATE TYPE "child_document_type" AS ENUM ('BIRTH_CERTIFICATE', 'VACCINATION_RECORD', 'IDENTITY', 'MEDICAL_REPORT', 'CONTRACT', 'OTHER');

-- CreateTable
-- @kf-rls TENANT_STANDARD
CREATE TABLE "children" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v7(),
    "tenant_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "classroom_id" UUID,
    "name_ar" VARCHAR(200) NOT NULL,
    "name_en" VARCHAR(200) NOT NULL,
    "date_of_birth" DATE NOT NULL,
    "status" "child_status" NOT NULL DEFAULT 'ADMITTED',
    "enrolled_on" DATE,
    "placement_override_reason" VARCHAR(500),
    "withdrawn_on" DATE,
    "withdrawal_reason" VARCHAR(500),
    "retention_until" DATE,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "deleted_at" TIMESTAMPTZ(6),

    CONSTRAINT "children_pkey" PRIMARY KEY ("id")
);

-- CreateTable
-- @kf-rls TENANT_STANDARD
CREATE TABLE "guardians" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v7(),
    "tenant_id" UUID NOT NULL,
    "user_id" UUID,
    "full_name" VARCHAR(200) NOT NULL,
    "phone" VARCHAR(20) NOT NULL,
    "email" VARCHAR(320),
    "national_id_ciphertext" VARCHAR(512),
    "national_id_last4" VARCHAR(4),
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "deleted_at" TIMESTAMPTZ(6),

    CONSTRAINT "guardians_pkey" PRIMARY KEY ("id")
);

-- CreateTable
-- @kf-rls TENANT_STANDARD
CREATE TABLE "child_guardians" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v7(),
    "tenant_id" UUID NOT NULL,
    "child_id" UUID NOT NULL,
    "guardian_id" UUID NOT NULL,
    "relationship" "guardian_relationship" NOT NULL,
    "is_primary" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "child_guardians_pkey" PRIMARY KEY ("id")
);

-- CreateTable
-- @kf-rls TENANT_STANDARD
CREATE TABLE "authorized_pickups" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v7(),
    "tenant_id" UUID NOT NULL,
    "child_id" UUID NOT NULL,
    "full_name" VARCHAR(200) NOT NULL,
    "relationship" VARCHAR(100) NOT NULL,
    "phone" VARCHAR(20) NOT NULL,
    "national_id_ciphertext" VARCHAR(512),
    "national_id_last4" VARCHAR(4),
    "identity_descriptor" VARCHAR(300),
    "is_active" BOOLEAN NOT NULL DEFAULT false,
    "submitted_by" UUID,
    "approved_by" UUID,
    "approved_at" TIMESTAMPTZ(6),
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "deleted_at" TIMESTAMPTZ(6),

    CONSTRAINT "authorized_pickups_pkey" PRIMARY KEY ("id")
);

-- CreateTable
-- @kf-rls TENANT_STANDARD
CREATE TABLE "medical_records" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v7(),
    "tenant_id" UUID NOT NULL,
    "child_id" UUID NOT NULL,
    "category" "medical_record_category" NOT NULL,
    "summary" VARCHAR(200) NOT NULL,
    "notes_ciphertext" TEXT,
    "is_alert" BOOLEAN NOT NULL DEFAULT false,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "deleted_at" TIMESTAMPTZ(6),

    CONSTRAINT "medical_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
-- @kf-rls TENANT_STANDARD
CREATE TABLE "medication_authorizations" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v7(),
    "tenant_id" UUID NOT NULL,
    "child_id" UUID NOT NULL,
    "medication_name" VARCHAR(200) NOT NULL,
    "dosage" VARCHAR(200) NOT NULL,
    "route" VARCHAR(100) NOT NULL,
    "status" "medication_authorization_status" NOT NULL DEFAULT 'PENDING',
    "starts_at" TIMESTAMPTZ(6) NOT NULL,
    "ends_at" TIMESTAMPTZ(6) NOT NULL,
    "signed_by" UUID NOT NULL,
    "signature_ref" VARCHAR(200) NOT NULL,
    "approved_by" UUID,
    "approved_at" TIMESTAMPTZ(6),
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "deleted_at" TIMESTAMPTZ(6),

    CONSTRAINT "medication_authorizations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
-- @kf-rls TENANT_STANDARD
CREATE TABLE "medication_administrations" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v7(),
    "tenant_id" UUID NOT NULL,
    "authorization_id" UUID NOT NULL,
    "given_at" TIMESTAMPTZ(6) NOT NULL,
    "dose" VARCHAR(200) NOT NULL,
    "given_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "medication_administrations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
-- @kf-rls TENANT_STANDARD
CREATE TABLE "consents" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v7(),
    "tenant_id" UUID NOT NULL,
    "child_id" UUID NOT NULL,
    "consent_type" "consent_type" NOT NULL,
    "granted" BOOLEAN NOT NULL,
    "granted_by" UUID NOT NULL,
    "notice_version" VARCHAR(40) NOT NULL,
    "decided_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "consents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
-- @kf-rls TENANT_STANDARD
CREATE TABLE "child_documents" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v7(),
    "tenant_id" UUID NOT NULL,
    "child_id" UUID NOT NULL,
    "doc_type" "child_document_type" NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "media_asset_id" UUID NOT NULL,
    "expires_on" DATE,
    "uploaded_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "deleted_at" TIMESTAMPTZ(6),

    CONSTRAINT "child_documents_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "children_tenant_id_branch_id_status_idx" ON "children"("tenant_id", "branch_id", "status");

-- CreateIndex
CREATE INDEX "children_tenant_id_classroom_id_idx" ON "children"("tenant_id", "classroom_id");

-- CreateIndex
CREATE UNIQUE INDEX "children_tenant_id_id_key" ON "children"("tenant_id", "id");

-- CreateIndex
CREATE INDEX "guardians_tenant_id_phone_idx" ON "guardians"("tenant_id", "phone");

-- CreateIndex
CREATE UNIQUE INDEX "guardians_tenant_id_id_key" ON "guardians"("tenant_id", "id");

-- CreateIndex
CREATE INDEX "child_guardians_tenant_id_guardian_id_idx" ON "child_guardians"("tenant_id", "guardian_id");

-- CreateIndex
CREATE UNIQUE INDEX "child_guardians_tenant_id_child_id_guardian_id_key" ON "child_guardians"("tenant_id", "child_id", "guardian_id");

-- CreateIndex
CREATE INDEX "authorized_pickups_tenant_id_child_id_is_active_idx" ON "authorized_pickups"("tenant_id", "child_id", "is_active");

-- CreateIndex
CREATE UNIQUE INDEX "authorized_pickups_tenant_id_id_key" ON "authorized_pickups"("tenant_id", "id");

-- CreateIndex
CREATE INDEX "medical_records_tenant_id_child_id_idx" ON "medical_records"("tenant_id", "child_id");

-- CreateIndex
CREATE INDEX "medication_authorizations_tenant_id_child_id_status_idx" ON "medication_authorizations"("tenant_id", "child_id", "status");

-- CreateIndex
CREATE INDEX "medication_authorizations_tenant_id_signed_by_idx" ON "medication_authorizations"("tenant_id", "signed_by");

-- CreateIndex
CREATE UNIQUE INDEX "medication_authorizations_tenant_id_id_key" ON "medication_authorizations"("tenant_id", "id");

-- CreateIndex
CREATE INDEX "medication_administrations_tenant_id_authorization_id_given_idx" ON "medication_administrations"("tenant_id", "authorization_id", "given_at");

-- CreateIndex
CREATE INDEX "consents_tenant_id_granted_by_idx" ON "consents"("tenant_id", "granted_by");

-- CreateIndex
CREATE UNIQUE INDEX "consents_tenant_id_child_id_consent_type_key" ON "consents"("tenant_id", "child_id", "consent_type");

-- CreateIndex
CREATE INDEX "child_documents_tenant_id_child_id_doc_type_idx" ON "child_documents"("tenant_id", "child_id", "doc_type");

-- CreateIndex
CREATE UNIQUE INDEX "classrooms_tenant_id_branch_id_id_key" ON "classrooms"("tenant_id", "branch_id", "id");

-- AddForeignKey
ALTER TABLE "children" ADD CONSTRAINT "children_tenant_id_branch_id_fkey" FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "children" ADD CONSTRAINT "children_tenant_id_branch_id_classroom_id_fkey" FOREIGN KEY ("tenant_id", "branch_id", "classroom_id") REFERENCES "classrooms"("tenant_id", "branch_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "guardians" ADD CONSTRAINT "guardians_tenant_id_user_id_fkey" FOREIGN KEY ("tenant_id", "user_id") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "child_guardians" ADD CONSTRAINT "child_guardians_tenant_id_child_id_fkey" FOREIGN KEY ("tenant_id", "child_id") REFERENCES "children"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "child_guardians" ADD CONSTRAINT "child_guardians_tenant_id_guardian_id_fkey" FOREIGN KEY ("tenant_id", "guardian_id") REFERENCES "guardians"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "authorized_pickups" ADD CONSTRAINT "authorized_pickups_tenant_id_child_id_fkey" FOREIGN KEY ("tenant_id", "child_id") REFERENCES "children"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "medical_records" ADD CONSTRAINT "medical_records_tenant_id_child_id_fkey" FOREIGN KEY ("tenant_id", "child_id") REFERENCES "children"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "medication_authorizations" ADD CONSTRAINT "medication_authorizations_tenant_id_child_id_fkey" FOREIGN KEY ("tenant_id", "child_id") REFERENCES "children"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "medication_authorizations" ADD CONSTRAINT "medication_authorizations_tenant_id_signed_by_fkey" FOREIGN KEY ("tenant_id", "signed_by") REFERENCES "guardians"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "medication_administrations" ADD CONSTRAINT "medication_administrations_tenant_id_authorization_id_fkey" FOREIGN KEY ("tenant_id", "authorization_id") REFERENCES "medication_authorizations"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "consents" ADD CONSTRAINT "consents_tenant_id_child_id_fkey" FOREIGN KEY ("tenant_id", "child_id") REFERENCES "children"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "consents" ADD CONSTRAINT "consents_tenant_id_granted_by_fkey" FOREIGN KEY ("tenant_id", "granted_by") REFERENCES "guardians"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "child_documents" ADD CONSTRAINT "child_documents_tenant_id_child_id_fkey" FOREIGN KEY ("tenant_id", "child_id") REFERENCES "children"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- --------------------------------------------------------------------------
-- updated_at, for writes that do not come through Prisma.
-- --------------------------------------------------------------------------
ALTER TABLE "children" ALTER COLUMN "updated_at" SET DEFAULT now();
ALTER TABLE "guardians" ALTER COLUMN "updated_at" SET DEFAULT now();
ALTER TABLE "child_guardians" ALTER COLUMN "updated_at" SET DEFAULT now();
ALTER TABLE "authorized_pickups" ALTER COLUMN "updated_at" SET DEFAULT now();
ALTER TABLE "medical_records" ALTER COLUMN "updated_at" SET DEFAULT now();
ALTER TABLE "medication_authorizations" ALTER COLUMN "updated_at" SET DEFAULT now();
ALTER TABLE "medication_administrations" ALTER COLUMN "updated_at" SET DEFAULT now();
ALTER TABLE "consents" ALTER COLUMN "updated_at" SET DEFAULT now();
ALTER TABLE "child_documents" ALTER COLUMN "updated_at" SET DEFAULT now();

CREATE TRIGGER children_set_updated_at
  BEFORE UPDATE ON "children"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER guardians_set_updated_at
  BEFORE UPDATE ON "guardians"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER child_guardians_set_updated_at
  BEFORE UPDATE ON "child_guardians"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER authorized_pickups_set_updated_at
  BEFORE UPDATE ON "authorized_pickups"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER medical_records_set_updated_at
  BEFORE UPDATE ON "medical_records"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER medication_authorizations_set_updated_at
  BEFORE UPDATE ON "medication_authorizations"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER consents_set_updated_at
  BEFORE UPDATE ON "consents"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER child_documents_set_updated_at
  BEFORE UPDATE ON "child_documents"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- --------------------------------------------------------------------------
-- Invariants.
-- --------------------------------------------------------------------------
ALTER TABLE "children"
  ADD CONSTRAINT "children_date_of_birth_check" CHECK (
    "date_of_birth" >= DATE '2000-01-01'
    -- A day of slack: today is already tomorrow east of UTC.
    AND "date_of_birth" <= ("created_at" AT TIME ZONE 'UTC')::date + 1
  ),
  ADD CONSTRAINT "children_enrolled_check" CHECK (
    "status" <> 'ENROLLED' OR ("classroom_id" IS NOT NULL AND "enrolled_on" IS NOT NULL)
  ),
  -- D8 / BR-20: a child who left always has a retention date.
  ADD CONSTRAINT "children_withdrawn_check" CHECK (
    ("status" IN ('WITHDRAWN', 'ARCHIVED_RETENTION', 'PURGED')) = ("withdrawn_on" IS NOT NULL)
    AND ("withdrawn_on" IS NULL) = ("retention_until" IS NULL)
    AND ("retention_until" IS NULL OR "retention_until" > "withdrawn_on")
  ),
  ADD CONSTRAINT "children_version_check" CHECK ("version" > 0);

ALTER TABLE "guardians"
  ADD CONSTRAINT "guardians_phone_check" CHECK ("phone" ~ '^\+[1-9][0-9]{6,14}$'),
  ADD CONSTRAINT "guardians_national_id_check"
    CHECK (("national_id_ciphertext" IS NULL) = ("national_id_last4" IS NULL)),
  ADD CONSTRAINT "guardians_version_check" CHECK ("version" > 0);

ALTER TABLE "authorized_pickups"
  ADD CONSTRAINT "authorized_pickups_phone_check" CHECK ("phone" ~ '^\+[1-9][0-9]{6,14}$'),
  ADD CONSTRAINT "authorized_pickups_national_id_check"
    CHECK (("national_id_ciphertext" IS NULL) = ("national_id_last4" IS NULL)),
  -- BR-01: nobody collects a child on an entry that no manager approved.
  ADD CONSTRAINT "authorized_pickups_active_check"
    CHECK (NOT "is_active" OR ("approved_at" IS NOT NULL AND "deleted_at" IS NULL)),
  ADD CONSTRAINT "authorized_pickups_version_check" CHECK ("version" > 0);

ALTER TABLE "medical_records"
  ADD CONSTRAINT "medical_records_version_check" CHECK ("version" > 0);

ALTER TABLE "medication_authorizations"
  ADD CONSTRAINT "medication_authorizations_window_check" CHECK ("ends_at" > "starts_at"),
  ADD CONSTRAINT "medication_authorizations_approved_check"
    CHECK ("status" <> 'APPROVED' OR "approved_at" IS NOT NULL),
  ADD CONSTRAINT "medication_authorizations_version_check" CHECK ("version" > 0);

ALTER TABLE "consents"
  ADD CONSTRAINT "consents_version_check" CHECK ("version" > 0);

-- One guardian per account: the account decides whose children a parent sees.
CREATE UNIQUE INDEX "guardians_one_per_user"
  ON "guardians" ("tenant_id", "user_id") WHERE "user_id" IS NOT NULL AND "deleted_at" IS NULL;

CREATE INDEX "children_live" ON "children" ("tenant_id", "id") WHERE "deleted_at" IS NULL;
CREATE INDEX "authorized_pickups_active"
  ON "authorized_pickups" ("tenant_id", "child_id") WHERE "is_active" AND "deleted_at" IS NULL;
CREATE INDEX "medical_records_alerts"
  ON "medical_records" ("tenant_id", "child_id") WHERE "is_alert" AND "deleted_at" IS NULL;

-- --------------------------------------------------------------------------
-- BR-04: a child in care has a primary guardian.
--
-- Deferred to COMMIT, because the child is inserted before the link. Both triggers
-- lock the child first: two transactions that each remove one of two primary
-- guardians would otherwise each see the other's still there.
-- --------------------------------------------------------------------------
CREATE FUNCTION child_requires_primary_guardian()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_child uuid;
  v_status child_status;
BEGIN
  IF TG_TABLE_NAME = 'children' THEN
    v_child := NEW.id;
  ELSE
    v_child := OLD.child_id;
  END IF;
  SELECT status INTO v_status FROM public.children
    WHERE id = v_child AND deleted_at IS NULL
    FOR NO KEY UPDATE;
  IF v_status IN ('ENROLLED', 'PAUSED') AND NOT EXISTS (
    SELECT 1 FROM public.child_guardians WHERE child_id = v_child AND is_primary
  ) THEN
    RAISE EXCEPTION 'child % has no primary guardian', v_child
      USING ERRCODE = 'check_violation', CONSTRAINT = 'children_primary_guardian_check';
  END IF;
  RETURN NULL;
END
$$;

CREATE CONSTRAINT TRIGGER children_primary_guardian
  AFTER INSERT OR UPDATE OF "status", "deleted_at" ON "children"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION child_requires_primary_guardian();
CREATE CONSTRAINT TRIGGER child_guardians_primary_guardian
  AFTER UPDATE OR DELETE ON "child_guardians"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW WHEN (OLD."is_primary") EXECUTE FUNCTION child_requires_primary_guardian();

-- --------------------------------------------------------------------------
-- A dose is given inside an approved window, and the record of it never changes.
-- --------------------------------------------------------------------------
CREATE FUNCTION medication_administration_guard()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'medication_administrations is immutable'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'medication_administrations_immutable';
  END IF;
  PERFORM 1 FROM public.medication_authorizations a
    WHERE a.tenant_id = NEW.tenant_id AND a.id = NEW.authorization_id
      AND a.status = 'APPROVED' AND a.deleted_at IS NULL
      AND NEW.given_at BETWEEN a.starts_at AND a.ends_at;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'no approved authorization covers this dose'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'medication_administrations_window_check';
  END IF;
  RETURN NULL;
END
$$;

-- AFTER, so that the RLS check comes first and another tenant's row gets its answer.
CREATE TRIGGER medication_administrations_guard
  AFTER INSERT OR UPDATE OR DELETE ON "medication_administrations"
  FOR EACH ROW EXECUTE FUNCTION medication_administration_guard();

-- --------------------------------------------------------------------------
-- RLS.
-- --------------------------------------------------------------------------
ALTER TABLE "children" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "children" FORCE ROW LEVEL SECURITY;
ALTER TABLE "guardians" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "guardians" FORCE ROW LEVEL SECURITY;
ALTER TABLE "child_guardians" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "child_guardians" FORCE ROW LEVEL SECURITY;
ALTER TABLE "authorized_pickups" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "authorized_pickups" FORCE ROW LEVEL SECURITY;
ALTER TABLE "medical_records" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "medical_records" FORCE ROW LEVEL SECURITY;
ALTER TABLE "medication_authorizations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "medication_authorizations" FORCE ROW LEVEL SECURITY;
ALTER TABLE "medication_administrations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "medication_administrations" FORCE ROW LEVEL SECURITY;
ALTER TABLE "consents" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "consents" FORCE ROW LEVEL SECURITY;
ALTER TABLE "child_documents" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "child_documents" FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_standard ON "children"
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);

CREATE POLICY tenant_standard ON "guardians"
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);

CREATE POLICY tenant_standard ON "child_guardians"
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);

CREATE POLICY tenant_standard ON "authorized_pickups"
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);

CREATE POLICY tenant_standard ON "medical_records"
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);

CREATE POLICY tenant_standard ON "medication_authorizations"
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);

CREATE POLICY tenant_standard ON "medication_administrations"
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);

CREATE POLICY tenant_standard ON "consents"
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);

CREATE POLICY tenant_standard ON "child_documents"
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);

-- --------------------------------------------------------------------------
-- The cross-tenant tripwire (ADR-012) covers the records that a URL names.
-- --------------------------------------------------------------------------
GRANT SELECT (id, tenant_id) ON "children" TO kf_resolver;
GRANT SELECT (id, tenant_id) ON "guardians" TO kf_resolver;
GRANT SELECT (id, tenant_id) ON "authorized_pickups" TO kf_resolver;
GRANT SELECT (id, tenant_id) ON "medical_records" TO kf_resolver;
GRANT SELECT (id, tenant_id) ON "child_documents" TO kf_resolver;

CREATE POLICY resolver_read ON "children" FOR SELECT TO kf_resolver USING (true);
CREATE POLICY resolver_read ON "guardians" FOR SELECT TO kf_resolver USING (true);
CREATE POLICY resolver_read ON "authorized_pickups" FOR SELECT TO kf_resolver USING (true);
CREATE POLICY resolver_read ON "medical_records" FOR SELECT TO kf_resolver USING (true);
CREATE POLICY resolver_read ON "child_documents" FOR SELECT TO kf_resolver USING (true);

-- Only its owner may replace a function. The migrator can become that role, and it
-- needs CREATE on the schema for this one statement.
GRANT CREATE ON SCHEMA public TO kf_resolver;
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
