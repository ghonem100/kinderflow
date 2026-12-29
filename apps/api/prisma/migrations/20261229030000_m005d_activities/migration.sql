-- M-005d - activities, daily reports, and what medication still missed (KF-S4-ACT-001;
-- Domain Part 3 rows 20, 21, 27, 28, 29; BR-13, FL-07).
--
-- BR-13 is held here too: a report is published out of APPROVED only, and what was
-- approved never changes. Once a report is approved, the activities of its day stand
-- still. A dose of medicine can always be recorded.
--
-- Partitioning (Domain Part 6.2): activity_entries by month of occurred_at, from about
-- ten million rows. As for attendance_events, the key would then have to carry
-- occurred_at, and client_event_id would need a table of its own to stay unique.
--
-- The new NOT NULL columns of the medication tables have no default on purpose: nothing
-- has written to those tables yet, and a made-up window would be worse than a failed
-- deployment.
--
-- Rollback: deploy the previous image; the tables stay empty and unused (Blueprint
-- section 4).

-- CreateEnum
CREATE TYPE "report_source" AS ENUM ('TEMPLATE', 'AI', 'EDITED');

-- AlterTable
ALTER TABLE "tenant_settings" ADD COLUMN "require_report_open" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "medication_authorizations" ADD COLUMN "instructions" VARCHAR(500),
ADD COLUMN "revoke_reason" VARCHAR(500),
ADD COLUMN "revoked_at" TIMESTAMPTZ(6),
ADD COLUMN "revoked_by" UUID,
ADD COLUMN "signed_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN "signed_name" VARCHAR(200) NOT NULL,
ADD COLUMN "window_end" TIME(0) NOT NULL,
ADD COLUMN "window_start" TIME(0) NOT NULL;

-- AlterTable
ALTER TABLE "medication_administrations" ADD COLUMN "client_event_id" UUID NOT NULL,
ADD COLUMN "given_on" DATE NOT NULL,
ADD COLUMN "note" VARCHAR(500);

-- CreateTable
-- @kf-rls TENANT_STANDARD
CREATE TABLE "activity_entries" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v7(),
    "tenant_id" UUID NOT NULL,
    "child_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "classroom_id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "type" "activity_type" NOT NULL,
    "payload" JSONB NOT NULL,
    "payload_version" SMALLINT NOT NULL,
    "occurred_at" TIMESTAMPTZ(6) NOT NULL,
    "device_recorded_at" TIMESTAMPTZ(6) NOT NULL,
    "client_event_id" UUID NOT NULL,
    "device_id" UUID,
    "recorded_by" UUID NOT NULL,
    "submitted_by" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "deleted_at" TIMESTAMPTZ(6),

    CONSTRAINT "activity_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
-- @kf-rls TENANT_STANDARD
CREATE TABLE "daily_reports" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v7(),
    "tenant_id" UUID NOT NULL,
    "child_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "classroom_id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "status" "report_status" NOT NULL DEFAULT 'EMPTY',
    "content_ar" TEXT,
    "content_en" TEXT,
    "content_source" "report_source",
    "opens" JSONB NOT NULL DEFAULT '{}',
    "review_note" VARCHAR(500),
    "rejected_by" UUID,
    "rejected_at" TIMESTAMPTZ(6),
    "approved_by" UUID,
    "approved_at" TIMESTAMPTZ(6),
    "published_at" TIMESTAMPTZ(6),
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "daily_reports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
-- @kf-rls TENANT_STANDARD
CREATE TABLE "report_drafts" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v7(),
    "tenant_id" UUID NOT NULL,
    "daily_report_id" UUID NOT NULL,
    "source" "report_source" NOT NULL,
    "content_ar" TEXT,
    "content_en" TEXT,
    "input_hash" CHAR(64) NOT NULL,
    "prompt_version_id" UUID,
    "model" VARCHAR(100),
    "input_tokens" INTEGER,
    "output_tokens" INTEGER,
    "requested_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "report_drafts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "activity_entries_tenant_id_child_id_occurred_at_idx" ON "activity_entries"("tenant_id", "child_id", "occurred_at");

-- CreateIndex
CREATE INDEX "activity_entries_tenant_id_classroom_id_occurred_at_idx" ON "activity_entries"("tenant_id", "classroom_id", "occurred_at");

-- CreateIndex
CREATE UNIQUE INDEX "activity_entries_tenant_id_client_event_id_key" ON "activity_entries"("tenant_id", "client_event_id");

-- CreateIndex
CREATE INDEX "daily_reports_tenant_id_status_date_idx" ON "daily_reports"("tenant_id", "status", "date");

-- CreateIndex
CREATE INDEX "daily_reports_tenant_id_classroom_id_date_idx" ON "daily_reports"("tenant_id", "classroom_id", "date");

-- CreateIndex
CREATE UNIQUE INDEX "daily_reports_tenant_id_child_id_date_key" ON "daily_reports"("tenant_id", "child_id", "date");

-- CreateIndex
CREATE UNIQUE INDEX "daily_reports_tenant_id_id_key" ON "daily_reports"("tenant_id", "id");

-- CreateIndex
CREATE INDEX "report_drafts_tenant_id_daily_report_id_created_at_idx" ON "report_drafts"("tenant_id", "daily_report_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "medication_administrations_tenant_id_authorization_id_given_key" ON "medication_administrations"("tenant_id", "authorization_id", "given_on");

-- CreateIndex
CREATE UNIQUE INDEX "medication_administrations_tenant_id_client_event_id_key" ON "medication_administrations"("tenant_id", "client_event_id");

-- AddForeignKey
ALTER TABLE "medication_administrations" ADD CONSTRAINT "medication_administrations_tenant_id_given_by_fkey" FOREIGN KEY ("tenant_id", "given_by") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "activity_entries" ADD CONSTRAINT "activity_entries_tenant_id_child_id_fkey" FOREIGN KEY ("tenant_id", "child_id") REFERENCES "children"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "activity_entries" ADD CONSTRAINT "activity_entries_tenant_id_branch_id_fkey" FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "activity_entries" ADD CONSTRAINT "activity_entries_tenant_id_branch_id_classroom_id_fkey" FOREIGN KEY ("tenant_id", "branch_id", "classroom_id") REFERENCES "classrooms"("tenant_id", "branch_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "activity_entries" ADD CONSTRAINT "activity_entries_tenant_id_recorded_by_fkey" FOREIGN KEY ("tenant_id", "recorded_by") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "activity_entries" ADD CONSTRAINT "activity_entries_tenant_id_submitted_by_fkey" FOREIGN KEY ("tenant_id", "submitted_by") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "daily_reports" ADD CONSTRAINT "daily_reports_tenant_id_child_id_fkey" FOREIGN KEY ("tenant_id", "child_id") REFERENCES "children"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "daily_reports" ADD CONSTRAINT "daily_reports_tenant_id_branch_id_fkey" FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "daily_reports" ADD CONSTRAINT "daily_reports_tenant_id_branch_id_classroom_id_fkey" FOREIGN KEY ("tenant_id", "branch_id", "classroom_id") REFERENCES "classrooms"("tenant_id", "branch_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "report_drafts" ADD CONSTRAINT "report_drafts_tenant_id_daily_report_id_fkey" FOREIGN KEY ("tenant_id", "daily_report_id") REFERENCES "daily_reports"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "report_drafts" ADD CONSTRAINT "report_drafts_prompt_version_id_fkey" FOREIGN KEY ("prompt_version_id") REFERENCES "prompt_versions"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- --------------------------------------------------------------------------
-- updated_at, for writes that do not come through Prisma.
-- --------------------------------------------------------------------------
ALTER TABLE "activity_entries" ALTER COLUMN "updated_at" SET DEFAULT now();
ALTER TABLE "daily_reports" ALTER COLUMN "updated_at" SET DEFAULT now();
ALTER TABLE "report_drafts" ALTER COLUMN "updated_at" SET DEFAULT now();
CREATE TRIGGER activity_entries_set_updated_at
  BEFORE UPDATE ON "activity_entries"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER daily_reports_set_updated_at
  BEFORE UPDATE ON "daily_reports"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- --------------------------------------------------------------------------
-- Invariants of one row.
-- --------------------------------------------------------------------------
ALTER TABLE "activity_entries"
  ADD CONSTRAINT "activity_entries_payload_check" CHECK (jsonb_typeof("payload") = 'object'),
  ADD CONSTRAINT "activity_entries_nap_check" CHECK (
    "type" <> 'NAP'
    OR COALESCE(
      ("payload" ->> 'ended_at')::timestamptz >= ("payload" ->> 'started_at')::timestamptz,
      false
    )
  ),
  ADD CONSTRAINT "activity_entries_version_check" CHECK ("version" > 0 AND "payload_version" > 0);

ALTER TABLE "daily_reports"
  ADD CONSTRAINT "daily_reports_content_check" CHECK (
    ("content_source" IS NULL) = (num_nonnulls("content_ar", "content_en") = 0)
    AND ("status" IN ('EMPTY', 'DRAFTING') OR "content_source" IS NOT NULL)
    AND ("status" <> 'EMPTY' OR "content_source" IS NULL)
  ),
  ADD CONSTRAINT "daily_reports_approved_check" CHECK (
    ("status" IN ('APPROVED', 'PUBLISHED')) = ("approved_at" IS NOT NULL)
    AND ("approved_at" IS NULL) = ("approved_by" IS NULL)
    AND ("status" = 'PUBLISHED') = ("published_at" IS NOT NULL)
  ),
  ADD CONSTRAINT "daily_reports_version_check" CHECK ("version" > 0);

ALTER TABLE "report_drafts"
  ADD CONSTRAINT "report_drafts_source_check" CHECK (
    "source" <> 'EDITED' AND num_nonnulls("content_ar", "content_en") > 0
  );

ALTER TABLE "medication_authorizations"
  ADD CONSTRAINT "medication_authorizations_dose_window_check" CHECK ("window_end" > "window_start"),
  ADD CONSTRAINT "medication_authorizations_revoked_check" CHECK (
    ("status" = 'REVOKED') = ("revoked_at" IS NOT NULL)
    AND ("revoked_at" IS NULL) = ("revoked_by" IS NULL)
  );

-- --------------------------------------------------------------------------
-- BR-13: draft, review, approval, publication, in this order and with no way around.
-- These fire AFTER, so that the RLS check comes first and another tenant's row gets its
-- answer.
-- --------------------------------------------------------------------------
CREATE FUNCTION daily_report_guard()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'EMPTY' THEN
      RAISE EXCEPTION 'a report starts empty'
        USING ERRCODE = 'check_violation', CONSTRAINT = 'daily_reports_transition_check';
    END IF;
    RETURN NULL;
  END IF;
  IF TG_OP = 'DELETE'
     OR (NEW.id, NEW.tenant_id, NEW.child_id, NEW.branch_id, NEW.classroom_id, NEW.date)
        IS DISTINCT FROM (OLD.id, OLD.tenant_id, OLD.child_id, OLD.branch_id, OLD.classroom_id, OLD.date) THEN
    RAISE EXCEPTION 'a daily report is never removed or moved'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'daily_reports_immutable';
  END IF;
  IF NEW.status <> OLD.status
     AND (OLD.status::text, NEW.status::text) NOT IN (
       ('EMPTY', 'DRAFTING'),
       ('DRAFTING', 'PENDING_REVIEW'),
       ('PENDING_REVIEW', 'DRAFTING'),
       ('PENDING_REVIEW', 'APPROVED'),
       ('APPROVED', 'PUBLISHED')
     ) THEN
    RAISE EXCEPTION 'a report does not go from % to %', OLD.status, NEW.status
      USING ERRCODE = 'check_violation', CONSTRAINT = 'daily_reports_transition_check';
  END IF;
  -- What is approved is the text that waited, and it stays that text.
  IF (NEW.status IN ('APPROVED', 'PUBLISHED')
      AND (NEW.content_ar, NEW.content_en) IS DISTINCT FROM (OLD.content_ar, OLD.content_en))
     OR (OLD.status IN ('APPROVED', 'PUBLISHED')
         AND (NEW.approved_by, NEW.approved_at) IS DISTINCT FROM (OLD.approved_by, OLD.approved_at))
     OR (OLD.status = 'PUBLISHED' AND NEW.published_at IS DISTINCT FROM OLD.published_at) THEN
    RAISE EXCEPTION 'an approved report never changes'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'daily_reports_approved_immutable';
  END IF;
  RETURN NULL;
END
$$;

CREATE FUNCTION activity_entry_guard()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_status report_status;
BEGIN
  IF TG_OP = 'DELETE'
     OR (TG_OP = 'UPDATE' AND (
       OLD.type = 'MEDICATION_ADMIN'
       OR (NEW.id, NEW.tenant_id, NEW.child_id, NEW.branch_id, NEW.classroom_id, NEW.date,
           NEW.type, NEW.client_event_id, NEW.recorded_by, NEW.submitted_by)
          IS DISTINCT FROM
          (OLD.id, OLD.tenant_id, OLD.child_id, OLD.branch_id, OLD.classroom_id, OLD.date,
           OLD.type, OLD.client_event_id, OLD.recorded_by, OLD.submitted_by)
     )) THEN
    RAISE EXCEPTION 'an activity is not removed, moved or given to someone else'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'activity_entries_immutable';
  END IF;
  IF NEW.type = 'MEDICATION_ADMIN' THEN
    RETURN NULL;
  END IF;
  -- Waits for an approval that is under way, and holds back one that comes next.
  SELECT status INTO v_status FROM public.daily_reports
    WHERE tenant_id = NEW.tenant_id AND child_id = NEW.child_id AND date = NEW.date
    FOR SHARE;
  IF v_status IN ('APPROVED', 'PUBLISHED') THEN
    RAISE EXCEPTION 'the report of this day is approved'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'activity_entries_frozen_check';
  END IF;
  RETURN NULL;
END
$$;

CREATE FUNCTION report_draft_guard()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  RAISE EXCEPTION 'report_drafts is immutable'
    USING ERRCODE = 'check_violation', CONSTRAINT = 'report_drafts_immutable';
END
$$;

CREATE TRIGGER daily_reports_guard
  AFTER INSERT OR UPDATE OR DELETE ON "daily_reports"
  FOR EACH ROW EXECUTE FUNCTION daily_report_guard();
CREATE TRIGGER activity_entries_guard
  AFTER INSERT OR UPDATE OR DELETE ON "activity_entries"
  FOR EACH ROW EXECUTE FUNCTION activity_entry_guard();
CREATE TRIGGER report_drafts_guard
  AFTER UPDATE OR DELETE ON "report_drafts"
  FOR EACH ROW EXECUTE FUNCTION report_draft_guard();

-- --------------------------------------------------------------------------
-- A dose is given on one of the days, inside the window of the day, by the clock on the
-- wall at the branch. Since M-004 only the days were checked.
-- --------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION medication_administration_guard()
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
    JOIN public.children c ON c.tenant_id = a.tenant_id AND c.id = a.child_id
    JOIN public.branches b ON b.tenant_id = c.tenant_id AND b.id = c.branch_id
    WHERE a.tenant_id = NEW.tenant_id AND a.id = NEW.authorization_id
      AND a.status = 'APPROVED' AND a.deleted_at IS NULL
      AND NEW.given_at BETWEEN a.starts_at AND a.ends_at
      -- The last minute counts whole.
      AND date_trunc('minute', NEW.given_at AT TIME ZONE b.timezone)::time
          BETWEEN a.window_start AND a.window_end
      AND NEW.given_on = (NEW.given_at AT TIME ZONE b.timezone)::date;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'no approved authorization covers this dose'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'medication_administrations_window_check';
  END IF;
  RETURN NULL;
END
$$;

-- --------------------------------------------------------------------------
-- RLS.
-- --------------------------------------------------------------------------
ALTER TABLE "activity_entries" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "activity_entries" FORCE ROW LEVEL SECURITY;
ALTER TABLE "daily_reports" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "daily_reports" FORCE ROW LEVEL SECURITY;
ALTER TABLE "report_drafts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "report_drafts" FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_standard ON "activity_entries"
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);

CREATE POLICY tenant_standard ON "daily_reports"
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);

CREATE POLICY tenant_standard ON "report_drafts"
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);

-- --------------------------------------------------------------------------
-- The cross-tenant tripwire (ADR-012), and the question of the job that drafts reports:
-- which tenants have one to draft. The job then works under each tenant's own context.
-- --------------------------------------------------------------------------
GRANT SELECT (id, tenant_id) ON "activity_entries" TO kf_resolver;
GRANT SELECT (id, tenant_id, status, date) ON "daily_reports" TO kf_resolver;
GRANT SELECT (id, tenant_id) ON "medication_authorizations" TO kf_resolver;

CREATE POLICY resolver_read ON "activity_entries" FOR SELECT TO kf_resolver USING (true);
CREATE POLICY resolver_read ON "daily_reports" FOR SELECT TO kf_resolver USING (true);
CREATE POLICY resolver_read ON "medication_authorizations" FOR SELECT TO kf_resolver USING (true);

-- A day around p_day, because it is another day already at some branches.
CREATE FUNCTION report_draft_tenants(p_day date)
RETURNS SETOF uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT DISTINCT tenant_id FROM public.daily_reports
   WHERE status IN ('EMPTY', 'DRAFTING') AND date BETWEEN p_day - 1 AND p_day + 1
$$;

REVOKE ALL ON FUNCTION report_draft_tenants(date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION report_draft_tenants(date) TO kf_api, kf_worker;

-- Only its owner may replace a function. The migrator can become that role, and it
-- needs CREATE on the schema for these statements.
GRANT CREATE ON SCHEMA public TO kf_resolver;
ALTER FUNCTION report_draft_tenants(date) OWNER TO kf_resolver;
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
