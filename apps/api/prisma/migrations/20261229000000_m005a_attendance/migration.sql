-- M-005a - attendance (KF-S3-ATT-001; Domain Part 3 rows 24 to 26; BR-01, BR-11, BR-12).
--
-- An event is written once. What counts is the view attendance_entries: the applied
-- events, with the approved amendments in place of what they correct. Both triggers
-- check on that view that a day goes in, out, in, out, so a late event or a correction
-- cannot break the order either.
--
-- Partitioning (Domain Part 6.2): attendance_events by month of occurred_at, from about
-- ten million rows. The key would then have to carry occurred_at, so client_event_id
-- would need a table of its own to stay unique. Nothing here does that yet.
--
-- Rollback: deploy the previous image; the tables stay empty and unused (Blueprint
-- section 4).

-- CreateEnum
CREATE TYPE "sync_status" AS ENUM ('APPLIED', 'DUPLICATE', 'PENDING_REVIEW', 'REJECTED');

-- CreateEnum
CREATE TYPE "notification_channel" AS ENUM ('IN_APP', 'PUSH', 'EMAIL', 'SMS');

-- CreateEnum
CREATE TYPE "attendance_day_status" AS ENUM ('OPEN', 'CLOSED');

-- CreateEnum
CREATE TYPE "attendance_amendment_kind" AS ENUM ('ADD', 'CORRECT', 'VOID', 'REVIEW');

-- CreateEnum
CREATE TYPE "attendance_amendment_status" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- AlterTable
ALTER TABLE "authorized_pickups" ADD COLUMN "valid_until" DATE;

-- CreateTable
-- @kf-rls TENANT_STANDARD
CREATE TABLE "attendance_days" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v7(),
    "tenant_id" UUID NOT NULL,
    "child_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "classroom_id" UUID,
    "date" DATE NOT NULL,
    "status" "attendance_day_status" NOT NULL DEFAULT 'OPEN',
    "closed_at" TIMESTAMPTZ(6),
    "needs_review" BOOLEAN NOT NULL DEFAULT false,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "attendance_days_pkey" PRIMARY KEY ("id")
);

-- CreateTable
-- @kf-rls TENANT_STANDARD
CREATE TABLE "attendance_events" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v7(),
    "tenant_id" UUID NOT NULL,
    "attendance_day_id" UUID NOT NULL,
    "child_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "direction" "attendance_direction" NOT NULL,
    "occurred_at" TIMESTAMPTZ(6) NOT NULL,
    "device_recorded_at" TIMESTAMPTZ(6) NOT NULL,
    "client_event_id" UUID NOT NULL,
    "device_id" UUID,
    "sync_status" "sync_status" NOT NULL,
    "review_code" VARCHAR(64),
    "duplicate_of" UUID,
    "pickup_person_id" UUID,
    "presented_person" VARCHAR(200),
    "blocked_at_gate" BOOLEAN NOT NULL DEFAULT false,
    "late_by_minutes" INTEGER,
    "note" VARCHAR(500),
    "acknowledged_alert_ids" UUID[] DEFAULT ARRAY[]::UUID[],
    "recorded_by" UUID NOT NULL,
    "submitted_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "attendance_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
-- @kf-rls TENANT_STANDARD
CREATE TABLE "attendance_amendments" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v7(),
    "tenant_id" UUID NOT NULL,
    "attendance_day_id" UUID NOT NULL,
    "kind" "attendance_amendment_kind" NOT NULL,
    "event_id" UUID,
    "replaces_id" UUID,
    "direction" "attendance_direction",
    "occurred_at" TIMESTAMPTZ(6),
    "pickup_person_id" UUID,
    "presented_person" VARCHAR(200),
    "late_by_minutes" INTEGER,
    "reason" VARCHAR(500) NOT NULL,
    "status" "attendance_amendment_status" NOT NULL DEFAULT 'PENDING',
    "requested_by" UUID NOT NULL,
    "decided_by" UUID,
    "decided_at" TIMESTAMPTZ(6),
    "decision_note" VARCHAR(500),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "attendance_amendments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "attendance_days_tenant_id_branch_id_date_idx" ON "attendance_days"("tenant_id", "branch_id", "date");

-- CreateIndex
CREATE UNIQUE INDEX "attendance_days_tenant_id_child_id_date_key" ON "attendance_days"("tenant_id", "child_id", "date");

-- CreateIndex
CREATE UNIQUE INDEX "attendance_days_tenant_id_id_key" ON "attendance_days"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "attendance_days_tenant_id_id_child_id_key" ON "attendance_days"("tenant_id", "id", "child_id");

-- CreateIndex
CREATE INDEX "attendance_events_tenant_id_branch_id_occurred_at_idx" ON "attendance_events"("tenant_id", "branch_id", "occurred_at");

-- CreateIndex
CREATE UNIQUE INDEX "attendance_events_tenant_id_client_event_id_key" ON "attendance_events"("tenant_id", "client_event_id");

-- CreateIndex
CREATE UNIQUE INDEX "attendance_events_tenant_id_attendance_day_id_id_key" ON "attendance_events"("tenant_id", "attendance_day_id", "id");

-- CreateIndex
CREATE INDEX "attendance_amendments_tenant_id_status_idx" ON "attendance_amendments"("tenant_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "attendance_amendments_tenant_id_attendance_day_id_id_key" ON "attendance_amendments"("tenant_id", "attendance_day_id", "id");

-- AddForeignKey
ALTER TABLE "attendance_days" ADD CONSTRAINT "attendance_days_tenant_id_child_id_fkey" FOREIGN KEY ("tenant_id", "child_id") REFERENCES "children"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "attendance_days" ADD CONSTRAINT "attendance_days_tenant_id_branch_id_fkey" FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "attendance_events" ADD CONSTRAINT "attendance_events_tenant_id_attendance_day_id_child_id_fkey" FOREIGN KEY ("tenant_id", "attendance_day_id", "child_id") REFERENCES "attendance_days"("tenant_id", "id", "child_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "attendance_events" ADD CONSTRAINT "attendance_events_tenant_id_recorded_by_fkey" FOREIGN KEY ("tenant_id", "recorded_by") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "attendance_events" ADD CONSTRAINT "attendance_events_tenant_id_submitted_by_fkey" FOREIGN KEY ("tenant_id", "submitted_by") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "attendance_events" ADD CONSTRAINT "attendance_events_tenant_id_pickup_person_id_fkey" FOREIGN KEY ("tenant_id", "pickup_person_id") REFERENCES "authorized_pickups"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "attendance_events" ADD CONSTRAINT "attendance_events_tenant_id_attendance_day_id_duplicate_of_fkey" FOREIGN KEY ("tenant_id", "attendance_day_id", "duplicate_of") REFERENCES "attendance_events"("tenant_id", "attendance_day_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "attendance_amendments" ADD CONSTRAINT "attendance_amendments_tenant_id_attendance_day_id_fkey" FOREIGN KEY ("tenant_id", "attendance_day_id") REFERENCES "attendance_days"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "attendance_amendments" ADD CONSTRAINT "attendance_amendments_tenant_id_attendance_day_id_event_id_fkey" FOREIGN KEY ("tenant_id", "attendance_day_id", "event_id") REFERENCES "attendance_events"("tenant_id", "attendance_day_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "attendance_amendments" ADD CONSTRAINT "attendance_amendments_tenant_id_attendance_day_id_replaces_fkey" FOREIGN KEY ("tenant_id", "attendance_day_id", "replaces_id") REFERENCES "attendance_amendments"("tenant_id", "attendance_day_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "attendance_amendments" ADD CONSTRAINT "attendance_amendments_tenant_id_pickup_person_id_fkey" FOREIGN KEY ("tenant_id", "pickup_person_id") REFERENCES "authorized_pickups"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- --------------------------------------------------------------------------
-- updated_at, for writes that do not come through Prisma.
-- --------------------------------------------------------------------------
ALTER TABLE "attendance_days" ALTER COLUMN "updated_at" SET DEFAULT now();
ALTER TABLE "attendance_events" ALTER COLUMN "updated_at" SET DEFAULT now();
ALTER TABLE "attendance_amendments" ALTER COLUMN "updated_at" SET DEFAULT now();
CREATE TRIGGER attendance_days_set_updated_at
  BEFORE UPDATE ON "attendance_days"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER attendance_amendments_set_updated_at
  BEFORE UPDATE ON "attendance_amendments"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- --------------------------------------------------------------------------
-- Invariants of one row.
-- --------------------------------------------------------------------------
ALTER TABLE "attendance_days"
  ADD CONSTRAINT "attendance_days_closed_check" CHECK (
    ("status" = 'CLOSED') = ("closed_at" IS NOT NULL)
    AND ("status" = 'CLOSED' OR NOT "needs_review")
  ),
  ADD CONSTRAINT "attendance_days_version_check" CHECK ("version" > 0);

ALTER TABLE "attendance_events"
  -- BR-01: nobody collects a child without being named.
  ADD CONSTRAINT "attendance_events_pickup_check" CHECK (
    "sync_status" <> 'APPLIED' OR "direction" <> 'CHECK_OUT' OR "pickup_person_id" IS NOT NULL
  ),
  ADD CONSTRAINT "attendance_events_status_check" CHECK (
    "sync_status" <> 'REJECTED'
    AND ("sync_status" = 'PENDING_REVIEW') = ("review_code" IS NOT NULL)
    AND ("sync_status" = 'DUPLICATE') = ("duplicate_of" IS NOT NULL)
    AND (NOT "blocked_at_gate" OR "sync_status" = 'PENDING_REVIEW')
  ),
  ADD CONSTRAINT "attendance_events_late_check"
    CHECK ("late_by_minutes" IS NULL OR ("direction" = 'CHECK_OUT' AND "late_by_minutes" > 0));

ALTER TABLE "attendance_amendments"
  ADD CONSTRAINT "attendance_amendments_reason_check" CHECK (btrim("reason") <> ''),
  ADD CONSTRAINT "attendance_amendments_target_check" CHECK (
    CASE "kind"
      WHEN 'ADD' THEN "event_id" IS NULL AND "replaces_id" IS NULL
      WHEN 'REVIEW' THEN "event_id" IS NOT NULL AND "replaces_id" IS NULL AND "status" <> 'PENDING'
      ELSE num_nonnulls("event_id", "replaces_id") = 1
    END
  ),
  -- A void, and the refusal of an event that waited, put nothing in the day.
  ADD CONSTRAINT "attendance_amendments_values_check" CHECK (
    ("direction" IS NULL) = ("occurred_at" IS NULL)
    AND ("direction" IS NULL) = ("kind" = 'VOID' OR ("kind" = 'REVIEW' AND "status" = 'REJECTED'))
  ),
  ADD CONSTRAINT "attendance_amendments_pickup_check" CHECK (
    ("direction" IS NOT DISTINCT FROM 'CHECK_OUT')
      = (num_nonnulls("pickup_person_id", "presented_person") > 0)
  ),
  ADD CONSTRAINT "attendance_amendments_late_check" CHECK (
    "late_by_minutes" IS NULL
    OR ("direction" IS NOT DISTINCT FROM 'CHECK_OUT' AND "late_by_minutes" > 0)
  ),
  ADD CONSTRAINT "attendance_amendments_decided_check" CHECK (
    ("status" = 'PENDING') = ("decided_at" IS NULL)
    AND ("status" = 'PENDING') = ("decided_by" IS NULL)
  );

-- One correction counts for one entry. To correct it again, correct the correction.
CREATE UNIQUE INDEX "attendance_amendments_one_per_event"
  ON "attendance_amendments" ("tenant_id", "event_id") WHERE "status" = 'APPROVED';
CREATE UNIQUE INDEX "attendance_amendments_one_per_amendment"
  ON "attendance_amendments" ("tenant_id", "replaces_id") WHERE "status" = 'APPROVED';
-- An event that waits is decided once.
CREATE UNIQUE INDEX "attendance_amendments_one_review"
  ON "attendance_amendments" ("tenant_id", "event_id") WHERE "kind" = 'REVIEW';

CREATE INDEX "attendance_days_open" ON "attendance_days" ("tenant_id", "date") WHERE "status" = 'OPEN';
CREATE INDEX "attendance_events_waiting"
  ON "attendance_events" ("tenant_id", "branch_id", "id") WHERE "sync_status" = 'PENDING_REVIEW';

-- --------------------------------------------------------------------------
-- What counts. security_invoker: the policies of the tables apply to the caller.
-- --------------------------------------------------------------------------
CREATE VIEW "attendance_entries" WITH (security_invoker = true) AS
  SELECT e.id, e.tenant_id, e.attendance_day_id, e.id AS event_id, NULL::uuid AS amendment_id,
         e.direction, e.occurred_at, e.pickup_person_id, e.presented_person, e.late_by_minutes
    FROM public.attendance_events e
   WHERE e.sync_status = 'APPLIED'
     AND NOT EXISTS (
       SELECT 1 FROM public.attendance_amendments a
        WHERE a.tenant_id = e.tenant_id AND a.event_id = e.id AND a.status = 'APPROVED'
     )
  UNION ALL
  SELECT a.id, a.tenant_id, a.attendance_day_id, a.event_id, a.id AS amendment_id,
         a.direction, a.occurred_at, a.pickup_person_id, a.presented_person, a.late_by_minutes
    FROM public.attendance_amendments a
   WHERE a.status = 'APPROVED' AND a.direction IS NOT NULL
     AND NOT EXISTS (
       SELECT 1 FROM public.attendance_amendments b
        WHERE b.tenant_id = a.tenant_id AND b.replaces_id = a.id AND b.status = 'APPROVED'
     );

-- --------------------------------------------------------------------------
-- BR-11: in, out, in, out. BR-12: nothing recorded ever changes.
--
-- All of these fire AFTER, so that the RLS check comes first and another tenant's row
-- gets its answer.
-- --------------------------------------------------------------------------
CREATE FUNCTION attendance_day_must_alternate(p_day uuid)
RETURNS void
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM (
      SELECT direction, lag(direction) OVER (ORDER BY occurred_at, id) AS previous
        FROM public.attendance_entries WHERE attendance_day_id = p_day
    ) s
    -- A day starts with a check-in.
    WHERE direction = COALESCE(previous, 'CHECK_OUT')
  ) THEN
    RAISE EXCEPTION 'attendance day % would not alternate', p_day
      USING ERRCODE = 'check_violation', CONSTRAINT = 'attendance_alternation_check';
  END IF;
END
$$;

CREATE FUNCTION attendance_event_guard()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_status attendance_day_status;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'attendance_events is immutable'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'attendance_events_immutable';
  END IF;
  IF NEW.sync_status <> 'APPLIED' THEN
    RETURN NULL;
  END IF;
  -- One at a time: two events that each look right may not be right together. The lock
  -- lets foreign keys through, or two inserts would wait for each other.
  SELECT status INTO v_status FROM public.attendance_days
    WHERE id = NEW.attendance_day_id FOR NO KEY UPDATE;
  IF v_status = 'CLOSED' THEN
    RAISE EXCEPTION 'attendance day % is closed', NEW.attendance_day_id
      USING ERRCODE = 'check_violation', CONSTRAINT = 'attendance_day_closed_check';
  END IF;
  PERFORM public.attendance_day_must_alternate(NEW.attendance_day_id);
  RETURN NULL;
END
$$;

CREATE FUNCTION attendance_amendment_guard()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE
  c_decision CONSTANT text[] := ARRAY['status', 'decided_by', 'decided_at', 'decision_note', 'updated_at'];
BEGIN
  IF TG_OP = 'DELETE'
     OR (TG_OP = 'UPDATE' AND (OLD.status <> 'PENDING'
                               OR to_jsonb(NEW) - c_decision <> to_jsonb(OLD) - c_decision)) THEN
    RAISE EXCEPTION 'an amendment is decided once and never changes'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'attendance_amendments_immutable';
  END IF;
  -- A review decides on an event that waits; a correction is about one that counts.
  IF NEW.event_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.attendance_events
     WHERE id = NEW.event_id
       AND sync_status = CASE WHEN NEW.kind = 'REVIEW' THEN 'PENDING_REVIEW' ELSE 'APPLIED' END::sync_status
  ) THEN
    RAISE EXCEPTION 'the event does not take this kind of amendment'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'attendance_amendments_event_check';
  END IF;
  IF NEW.status = 'APPROVED' THEN
    PERFORM 1 FROM public.attendance_days WHERE id = NEW.attendance_day_id FOR NO KEY UPDATE;
    PERFORM public.attendance_day_must_alternate(NEW.attendance_day_id);
  END IF;
  RETURN NULL;
END
$$;

CREATE FUNCTION attendance_day_guard()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF TG_OP = 'DELETE'
     OR (OLD.status = 'CLOSED' AND NEW.status <> 'CLOSED')
     OR (NEW.tenant_id, NEW.child_id, NEW.branch_id, NEW.date)
        IS DISTINCT FROM (OLD.tenant_id, OLD.child_id, OLD.branch_id, OLD.date) THEN
    RAISE EXCEPTION 'an attendance day is closed once, and is never removed or moved'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'attendance_days_immutable';
  END IF;
  RETURN NULL;
END
$$;

CREATE TRIGGER attendance_events_guard
  AFTER INSERT OR UPDATE OR DELETE ON "attendance_events"
  FOR EACH ROW EXECUTE FUNCTION attendance_event_guard();
CREATE TRIGGER attendance_amendments_guard
  AFTER INSERT OR UPDATE OR DELETE ON "attendance_amendments"
  FOR EACH ROW EXECUTE FUNCTION attendance_amendment_guard();
CREATE TRIGGER attendance_days_guard
  AFTER UPDATE OR DELETE ON "attendance_days"
  FOR EACH ROW EXECUTE FUNCTION attendance_day_guard();

-- --------------------------------------------------------------------------
-- RLS.
-- --------------------------------------------------------------------------
ALTER TABLE "attendance_days" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "attendance_days" FORCE ROW LEVEL SECURITY;
ALTER TABLE "attendance_events" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "attendance_events" FORCE ROW LEVEL SECURITY;
ALTER TABLE "attendance_amendments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "attendance_amendments" FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_standard ON "attendance_days"
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);

CREATE POLICY tenant_standard ON "attendance_events"
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);

CREATE POLICY tenant_standard ON "attendance_amendments"
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);

-- --------------------------------------------------------------------------
-- The cross-tenant tripwire (ADR-012), and the question of the job that closes days:
-- which tenants have one open. The job then works under each tenant's own context.
-- --------------------------------------------------------------------------
GRANT SELECT (id, tenant_id, status) ON "attendance_days" TO kf_resolver;
GRANT SELECT (id, tenant_id) ON "attendance_events" TO kf_resolver;
GRANT SELECT (id, tenant_id) ON "attendance_amendments" TO kf_resolver;

CREATE POLICY resolver_read ON "attendance_days" FOR SELECT TO kf_resolver USING (true);
CREATE POLICY resolver_read ON "attendance_events" FOR SELECT TO kf_resolver USING (true);
CREATE POLICY resolver_read ON "attendance_amendments" FOR SELECT TO kf_resolver USING (true);

CREATE FUNCTION attendance_open_tenants()
RETURNS SETOF uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT DISTINCT tenant_id FROM public.attendance_days WHERE status = 'OPEN'
$$;

REVOKE ALL ON FUNCTION attendance_open_tenants() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION attendance_open_tenants() TO kf_api, kf_worker;

-- Only its owner may replace a function. The migrator can become that role, and it
-- needs CREATE on the schema for these statements.
GRANT CREATE ON SCHEMA public TO kf_resolver;
ALTER FUNCTION attendance_open_tenants() OWNER TO kf_resolver;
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
