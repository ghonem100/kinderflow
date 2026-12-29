-- M-005g - incidents, conversations and announcements (KF-S5-COMM-001; Domain Part 3 rows
-- 30, 31 and 44 to 46; BR-14, BR-18, FL-09). The sprint plan calls it M-005c.
--
-- The database holds itself: the order of an incident's states, that a serious one is
-- closed only after a call that reached a guardian, that an approved incident and a
-- published announcement never change, and that a message is not rewritten.
--
-- Partitioning (Domain Part 6.2): messages by month of created_at, from about ten million
-- rows. client_message_id would then need a table of its own to stay unique.
--
-- Rollback: deploy the previous image; the tables stay empty and unused (Blueprint
-- section 4). The new values of notification_category stay too.

-- CreateEnum
CREATE TYPE "incident_type" AS ENUM ('FALL', 'INJURY', 'BITE', 'ALLERGY', 'ILLNESS', 'BEHAVIOR', 'OTHER');

-- CreateEnum
CREATE TYPE "incident_contact_outcome" AS ENUM ('REACHED', 'MISSED');

-- CreateEnum
CREATE TYPE "conversation_kind" AS ENUM ('TEACHER', 'OFFICE');

-- AlterEnum
ALTER TYPE "notification_category" ADD VALUE 'INCIDENTS';
ALTER TYPE "notification_category" ADD VALUE 'MESSAGES';
ALTER TYPE "notification_category" ADD VALUE 'ANNOUNCEMENTS';

-- CreateTable
-- @kf-rls TENANT_STANDARD
CREATE TABLE "incidents" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v7(),
    "tenant_id" UUID NOT NULL,
    "child_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "classroom_id" UUID,
    "filing_id" UUID NOT NULL,
    "type" "incident_type" NOT NULL,
    "severity" "incident_severity" NOT NULL,
    "status" "incident_status" NOT NULL DEFAULT 'FILED',
    "occurred_at" TIMESTAMPTZ(6) NOT NULL,
    "description" VARCHAR(2000) NOT NULL,
    "actions_taken" VARCHAR(2000),
    "filed_by" UUID NOT NULL,
    "approved_by" UUID,
    "approved_at" TIMESTAMPTZ(6),
    "notified_at" TIMESTAMPTZ(6),
    "closed_by" UUID,
    "closed_at" TIMESTAMPTZ(6),
    "close_note" VARCHAR(500),
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "incidents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
-- @kf-rls TENANT_STANDARD
CREATE TABLE "incident_contacts" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v7(),
    "tenant_id" UUID NOT NULL,
    "incident_id" UUID NOT NULL,
    "guardian_id" UUID NOT NULL,
    "outcome" "incident_contact_outcome" NOT NULL,
    "contacted_at" TIMESTAMPTZ(6) NOT NULL,
    "note" VARCHAR(500),
    "recorded_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "incident_contacts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
-- @kf-rls TENANT_STANDARD
CREATE TABLE "incident_acknowledgments" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v7(),
    "tenant_id" UUID NOT NULL,
    "incident_id" UUID NOT NULL,
    "guardian_id" UUID NOT NULL,
    "channel" "notification_channel" NOT NULL DEFAULT 'IN_APP',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "incident_acknowledgments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
-- @kf-rls TENANT_STANDARD
CREATE TABLE "conversations" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v7(),
    "tenant_id" UUID NOT NULL,
    "kind" "conversation_kind" NOT NULL,
    "child_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "parent_user_id" UUID NOT NULL,
    "teacher_user_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "conversations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
-- @kf-rls TENANT_STANDARD
CREATE TABLE "messages" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v7(),
    "tenant_id" UUID NOT NULL,
    "conversation_id" UUID NOT NULL,
    "sender_id" UUID NOT NULL,
    "from_parent" BOOLEAN NOT NULL,
    "client_message_id" UUID NOT NULL,
    "body" VARCHAR(4000) NOT NULL,
    "deliver_at" TIMESTAMPTZ(6) NOT NULL,
    "announced_at" TIMESTAMPTZ(6),
    "read_at" TIMESTAMPTZ(6),
    "recalled_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
-- @kf-rls TENANT_STANDARD
CREATE TABLE "conversation_escalations" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v7(),
    "tenant_id" UUID NOT NULL,
    "conversation_id" UUID NOT NULL,
    "incident_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "reason" VARCHAR(500) NOT NULL,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "conversation_escalations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
-- @kf-rls TENANT_STANDARD
CREATE TABLE "announcements" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v7(),
    "tenant_id" UUID NOT NULL,
    "branch_id" UUID,
    "classroom_id" UUID,
    "title_ar" VARCHAR(200),
    "body_ar" VARCHAR(4000),
    "title_en" VARCHAR(200),
    "body_en" VARCHAR(4000),
    "follows_id" UUID,
    "author_id" UUID NOT NULL,
    "published_by" UUID,
    "published_at" TIMESTAMPTZ(6),
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "deleted_at" TIMESTAMPTZ(6),

    CONSTRAINT "announcements_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "incidents_tenant_id_branch_id_status_idx" ON "incidents"("tenant_id", "branch_id", "status");

-- CreateIndex
CREATE INDEX "incidents_tenant_id_child_id_idx" ON "incidents"("tenant_id", "child_id");

-- CreateIndex
CREATE UNIQUE INDEX "incidents_tenant_id_filing_id_child_id_key" ON "incidents"("tenant_id", "filing_id", "child_id");

-- CreateIndex
CREATE UNIQUE INDEX "incidents_tenant_id_id_key" ON "incidents"("tenant_id", "id");

-- CreateIndex
CREATE INDEX "incident_contacts_tenant_id_incident_id_idx" ON "incident_contacts"("tenant_id", "incident_id");

-- CreateIndex
CREATE UNIQUE INDEX "incident_acknowledgments_tenant_id_incident_id_guardian_id_key" ON "incident_acknowledgments"("tenant_id", "incident_id", "guardian_id");

-- CreateIndex
CREATE INDEX "conversations_tenant_id_child_id_idx" ON "conversations"("tenant_id", "child_id");

-- CreateIndex
CREATE INDEX "conversations_tenant_id_parent_user_id_idx" ON "conversations"("tenant_id", "parent_user_id");

-- CreateIndex
CREATE INDEX "conversations_tenant_id_teacher_user_id_idx" ON "conversations"("tenant_id", "teacher_user_id");

-- CreateIndex
CREATE UNIQUE INDEX "conversations_tenant_id_id_key" ON "conversations"("tenant_id", "id");

-- CreateIndex
CREATE INDEX "messages_tenant_id_conversation_id_created_at_idx" ON "messages"("tenant_id", "conversation_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "messages_tenant_id_sender_id_client_message_id_key" ON "messages"("tenant_id", "sender_id", "client_message_id");

-- CreateIndex
CREATE INDEX "conversation_escalations_tenant_id_conversation_id_user_id__idx" ON "conversation_escalations"("tenant_id", "conversation_id", "user_id", "expires_at");

-- CreateIndex
CREATE INDEX "announcements_tenant_id_branch_id_published_at_idx" ON "announcements"("tenant_id", "branch_id", "published_at");

-- CreateIndex
CREATE UNIQUE INDEX "announcements_tenant_id_id_key" ON "announcements"("tenant_id", "id");

-- AddForeignKey
ALTER TABLE "incidents" ADD CONSTRAINT "incidents_tenant_id_child_id_fkey" FOREIGN KEY ("tenant_id", "child_id") REFERENCES "children"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "incidents" ADD CONSTRAINT "incidents_tenant_id_branch_id_fkey" FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "incidents" ADD CONSTRAINT "incidents_tenant_id_branch_id_classroom_id_fkey" FOREIGN KEY ("tenant_id", "branch_id", "classroom_id") REFERENCES "classrooms"("tenant_id", "branch_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "incidents" ADD CONSTRAINT "incidents_tenant_id_filed_by_fkey" FOREIGN KEY ("tenant_id", "filed_by") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "incidents" ADD CONSTRAINT "incidents_tenant_id_approved_by_fkey" FOREIGN KEY ("tenant_id", "approved_by") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "incident_contacts" ADD CONSTRAINT "incident_contacts_tenant_id_incident_id_fkey" FOREIGN KEY ("tenant_id", "incident_id") REFERENCES "incidents"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "incident_contacts" ADD CONSTRAINT "incident_contacts_tenant_id_guardian_id_fkey" FOREIGN KEY ("tenant_id", "guardian_id") REFERENCES "guardians"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "incident_contacts" ADD CONSTRAINT "incident_contacts_tenant_id_recorded_by_fkey" FOREIGN KEY ("tenant_id", "recorded_by") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "incident_acknowledgments" ADD CONSTRAINT "incident_acknowledgments_tenant_id_incident_id_fkey" FOREIGN KEY ("tenant_id", "incident_id") REFERENCES "incidents"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "incident_acknowledgments" ADD CONSTRAINT "incident_acknowledgments_tenant_id_guardian_id_fkey" FOREIGN KEY ("tenant_id", "guardian_id") REFERENCES "guardians"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "conversations" ADD CONSTRAINT "conversations_tenant_id_child_id_fkey" FOREIGN KEY ("tenant_id", "child_id") REFERENCES "children"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "conversations" ADD CONSTRAINT "conversations_tenant_id_branch_id_fkey" FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "conversations" ADD CONSTRAINT "conversations_tenant_id_parent_user_id_fkey" FOREIGN KEY ("tenant_id", "parent_user_id") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "conversations" ADD CONSTRAINT "conversations_tenant_id_teacher_user_id_fkey" FOREIGN KEY ("tenant_id", "teacher_user_id") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "messages" ADD CONSTRAINT "messages_tenant_id_conversation_id_fkey" FOREIGN KEY ("tenant_id", "conversation_id") REFERENCES "conversations"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "messages" ADD CONSTRAINT "messages_tenant_id_sender_id_fkey" FOREIGN KEY ("tenant_id", "sender_id") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "conversation_escalations" ADD CONSTRAINT "conversation_escalations_tenant_id_conversation_id_fkey" FOREIGN KEY ("tenant_id", "conversation_id") REFERENCES "conversations"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "conversation_escalations" ADD CONSTRAINT "conversation_escalations_tenant_id_incident_id_fkey" FOREIGN KEY ("tenant_id", "incident_id") REFERENCES "incidents"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "conversation_escalations" ADD CONSTRAINT "conversation_escalations_tenant_id_user_id_fkey" FOREIGN KEY ("tenant_id", "user_id") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "announcements" ADD CONSTRAINT "announcements_tenant_id_branch_id_fkey" FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "announcements" ADD CONSTRAINT "announcements_tenant_id_branch_id_classroom_id_fkey" FOREIGN KEY ("tenant_id", "branch_id", "classroom_id") REFERENCES "classrooms"("tenant_id", "branch_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "announcements" ADD CONSTRAINT "announcements_tenant_id_author_id_fkey" FOREIGN KEY ("tenant_id", "author_id") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "announcements" ADD CONSTRAINT "announcements_tenant_id_follows_id_fkey" FOREIGN KEY ("tenant_id", "follows_id") REFERENCES "announcements"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- One conversation for the same two about the same child. The office has no teacher.
CREATE UNIQUE INDEX "conversations_pair_key" ON "conversations"
  ("tenant_id", "child_id", "branch_id", "parent_user_id", "teacher_user_id") NULLS NOT DISTINCT;
-- What waits to be told: next to nothing, and asked for every minute.
CREATE INDEX "messages_waiting_idx" ON "messages" ("deliver_at")
  WHERE "announced_at" IS NULL AND "recalled_at" IS NULL;

-- --------------------------------------------------------------------------
-- updated_at, for writes that do not come through Prisma.
-- --------------------------------------------------------------------------
ALTER TABLE "incidents" ALTER COLUMN "updated_at" SET DEFAULT now();
ALTER TABLE "incident_contacts" ALTER COLUMN "updated_at" SET DEFAULT now();
ALTER TABLE "incident_acknowledgments" ALTER COLUMN "updated_at" SET DEFAULT now();
ALTER TABLE "conversations" ALTER COLUMN "updated_at" SET DEFAULT now();
ALTER TABLE "messages" ALTER COLUMN "updated_at" SET DEFAULT now();
ALTER TABLE "conversation_escalations" ALTER COLUMN "updated_at" SET DEFAULT now();
ALTER TABLE "announcements" ALTER COLUMN "updated_at" SET DEFAULT now();
CREATE TRIGGER incidents_set_updated_at
  BEFORE UPDATE ON "incidents"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER messages_set_updated_at
  BEFORE UPDATE ON "messages"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER announcements_set_updated_at
  BEFORE UPDATE ON "announcements"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- --------------------------------------------------------------------------
-- Invariants of one row.
-- --------------------------------------------------------------------------
ALTER TABLE "incidents"
  ADD CONSTRAINT "incidents_approved_check" CHECK (
    ("approved_at" IS NULL) = ("approved_by" IS NULL)
    AND ("status" NOT IN ('FILED', 'UNDER_REVIEW') OR "approved_at" IS NULL)
    AND ("status" NOT IN ('APPROVED', 'NOTIFIED', 'ACKNOWLEDGED') OR "approved_at" IS NOT NULL)
    AND ("notified_at" IS NULL OR "approved_at" IS NOT NULL)
    AND ("status" <> 'NOTIFIED' OR "notified_at" IS NOT NULL)
  ),
  ADD CONSTRAINT "incidents_closed_check" CHECK (
    ("status" = 'CLOSED') = ("closed_at" IS NOT NULL)
    AND num_nonnulls("closed_at", "closed_by", "close_note") IN (0, 3)
  ),
  ADD CONSTRAINT "incidents_version_check" CHECK ("version" > 0);

ALTER TABLE "conversations"
  ADD CONSTRAINT "conversations_kind_check" CHECK (
    ("kind" = 'OFFICE') = ("teacher_user_id" IS NULL)
    AND "teacher_user_id" IS DISTINCT FROM "parent_user_id"
  );

ALTER TABLE "announcements"
  ADD CONSTRAINT "announcements_content_check" CHECK (
    ("title_ar" IS NULL) = ("body_ar" IS NULL)
    AND ("title_en" IS NULL) = ("body_en" IS NULL)
    AND num_nonnulls("title_ar", "title_en") > 0
  ),
  ADD CONSTRAINT "announcements_audience_check" CHECK (
    "classroom_id" IS NULL OR "branch_id" IS NOT NULL
  ),
  ADD CONSTRAINT "announcements_published_check" CHECK (
    ("published_at" IS NULL) = ("published_by" IS NULL)
    AND ("published_at" IS NULL OR "deleted_at" IS NULL)
  ),
  ADD CONSTRAINT "announcements_version_check" CHECK ("version" > 0);

-- --------------------------------------------------------------------------
-- What changes and what does not. These fire AFTER, so that the RLS check comes first and
-- another tenant's row gets its answer.
-- --------------------------------------------------------------------------
CREATE FUNCTION incident_guard()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'FILED' THEN
      RAISE EXCEPTION 'an incident starts as filed'
        USING ERRCODE = 'check_violation', CONSTRAINT = 'incidents_transition_check';
    END IF;
    RETURN NULL;
  END IF;
  IF TG_OP = 'DELETE'
     OR (NEW.id, NEW.tenant_id, NEW.child_id, NEW.branch_id, NEW.classroom_id, NEW.filing_id,
         NEW.filed_by, NEW.created_at)
        IS DISTINCT FROM
        (OLD.id, OLD.tenant_id, OLD.child_id, OLD.branch_id, OLD.classroom_id, OLD.filing_id,
         OLD.filed_by, OLD.created_at) THEN
    RAISE EXCEPTION 'an incident is never removed or given to another child'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'incidents_immutable';
  END IF;
  IF NEW.status <> OLD.status
     AND (OLD.status::text, NEW.status::text) NOT IN (
       ('FILED', 'UNDER_REVIEW'),
       ('FILED', 'APPROVED'),
       ('UNDER_REVIEW', 'APPROVED'),
       ('APPROVED', 'NOTIFIED'),
       -- A guardian can open the app before the worker has told them.
       ('APPROVED', 'ACKNOWLEDGED'),
       ('NOTIFIED', 'ACKNOWLEDGED'),
       ('FILED', 'CLOSED'),
       ('UNDER_REVIEW', 'CLOSED'),
       ('APPROVED', 'CLOSED'),
       ('NOTIFIED', 'CLOSED'),
       ('ACKNOWLEDGED', 'CLOSED')
     ) THEN
    RAISE EXCEPTION 'an incident does not go from % to %', OLD.status, NEW.status
      USING ERRCODE = 'check_violation', CONSTRAINT = 'incidents_transition_check';
  END IF;
  -- What was approved is what the family reads. What was closed without that stays unread.
  IF ((NEW.type, NEW.severity, NEW.occurred_at, NEW.description, NEW.actions_taken)
      IS DISTINCT FROM
      (OLD.type, OLD.severity, OLD.occurred_at, OLD.description, OLD.actions_taken)
      AND (NEW.status NOT IN ('FILED', 'UNDER_REVIEW') OR OLD.status NOT IN ('FILED', 'UNDER_REVIEW')))
     OR (OLD.status NOT IN ('FILED', 'UNDER_REVIEW')
         AND (NEW.approved_by, NEW.approved_at) IS DISTINCT FROM (OLD.approved_by, OLD.approved_at))
     OR (OLD.notified_at IS NOT NULL AND NEW.notified_at IS DISTINCT FROM OLD.notified_at)
     OR (NEW.status = 'CLOSED' AND NEW.approved_at IS DISTINCT FROM OLD.approved_at) THEN
    RAISE EXCEPTION 'an approved or closed incident never changes'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'incidents_approved_immutable';
  END IF;
  -- BR-14.
  IF NEW.status = 'CLOSED' AND OLD.status <> 'CLOSED' AND NEW.severity = 'SERIOUS'
     AND NOT EXISTS (
       SELECT 1 FROM public.incident_contacts
        WHERE tenant_id = NEW.tenant_id AND incident_id = NEW.id AND outcome = 'REACHED'
     ) THEN
    RAISE EXCEPTION 'a serious incident is closed after a call that reached a guardian'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'incidents_contact_check';
  END IF;
  RETURN NULL;
END
$$;

CREATE FUNCTION message_guard()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF TG_OP = 'DELETE'
     OR (NEW.id, NEW.tenant_id, NEW.conversation_id, NEW.sender_id, NEW.from_parent,
         NEW.client_message_id, NEW.body, NEW.deliver_at, NEW.created_at)
        IS DISTINCT FROM
        (OLD.id, OLD.tenant_id, OLD.conversation_id, OLD.sender_id, OLD.from_parent,
         OLD.client_message_id, OLD.body, OLD.deliver_at, OLD.created_at)
     OR (OLD.recalled_at IS NOT NULL AND NEW.recalled_at IS DISTINCT FROM OLD.recalled_at) THEN
    RAISE EXCEPTION 'a message is recalled, and never changed or removed'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'messages_immutable';
  END IF;
  RETURN NULL;
END
$$;

CREATE FUNCTION announcement_guard()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF TG_OP = 'DELETE' OR OLD.published_at IS NOT NULL THEN
    RAISE EXCEPTION 'a published announcement never changes'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'announcements_immutable';
  END IF;
  RETURN NULL;
END
$$;

-- For rows that are written once and never touched.
CREATE FUNCTION written_once_guard()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  RAISE EXCEPTION '% is immutable', TG_TABLE_NAME
    USING ERRCODE = 'check_violation', CONSTRAINT = TG_TABLE_NAME || '_immutable';
END
$$;

CREATE TRIGGER incidents_guard
  AFTER INSERT OR UPDATE OR DELETE ON "incidents"
  FOR EACH ROW EXECUTE FUNCTION incident_guard();
CREATE TRIGGER messages_guard
  AFTER UPDATE OR DELETE ON "messages"
  FOR EACH ROW EXECUTE FUNCTION message_guard();
CREATE TRIGGER announcements_guard
  AFTER UPDATE OR DELETE ON "announcements"
  FOR EACH ROW EXECUTE FUNCTION announcement_guard();
CREATE TRIGGER incident_contacts_guard
  AFTER UPDATE OR DELETE ON "incident_contacts"
  FOR EACH ROW EXECUTE FUNCTION written_once_guard();
CREATE TRIGGER incident_acknowledgments_guard
  AFTER UPDATE OR DELETE ON "incident_acknowledgments"
  FOR EACH ROW EXECUTE FUNCTION written_once_guard();
CREATE TRIGGER conversations_guard
  AFTER UPDATE OR DELETE ON "conversations"
  FOR EACH ROW EXECUTE FUNCTION written_once_guard();
CREATE TRIGGER conversation_escalations_guard
  AFTER UPDATE OR DELETE ON "conversation_escalations"
  FOR EACH ROW EXECUTE FUNCTION written_once_guard();

-- --------------------------------------------------------------------------
-- RLS.
-- --------------------------------------------------------------------------
ALTER TABLE "incidents" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "incidents" FORCE ROW LEVEL SECURITY;
ALTER TABLE "incident_contacts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "incident_contacts" FORCE ROW LEVEL SECURITY;
ALTER TABLE "incident_acknowledgments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "incident_acknowledgments" FORCE ROW LEVEL SECURITY;
ALTER TABLE "conversations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "conversations" FORCE ROW LEVEL SECURITY;
ALTER TABLE "messages" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "messages" FORCE ROW LEVEL SECURITY;
ALTER TABLE "conversation_escalations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "conversation_escalations" FORCE ROW LEVEL SECURITY;
ALTER TABLE "announcements" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "announcements" FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_standard ON "incidents"
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);

CREATE POLICY tenant_standard ON "incident_contacts"
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);

CREATE POLICY tenant_standard ON "incident_acknowledgments"
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);

CREATE POLICY tenant_standard ON "conversations"
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);

CREATE POLICY tenant_standard ON "messages"
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);

CREATE POLICY tenant_standard ON "conversation_escalations"
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);

CREATE POLICY tenant_standard ON "announcements"
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);

-- --------------------------------------------------------------------------
-- The cross-tenant tripwire (ADR-012), and the question of the job that delivers messages:
-- which tenants have one that waited long enough.
-- --------------------------------------------------------------------------
GRANT SELECT (id, tenant_id) ON "incidents" TO kf_resolver;
GRANT SELECT (id, tenant_id) ON "conversations" TO kf_resolver;
GRANT SELECT (id, tenant_id, deliver_at, announced_at, recalled_at) ON "messages" TO kf_resolver;
GRANT SELECT (id, tenant_id) ON "announcements" TO kf_resolver;

CREATE POLICY resolver_read ON "incidents" FOR SELECT TO kf_resolver USING (true);
CREATE POLICY resolver_read ON "conversations" FOR SELECT TO kf_resolver USING (true);
CREATE POLICY resolver_read ON "messages" FOR SELECT TO kf_resolver USING (true);
CREATE POLICY resolver_read ON "announcements" FOR SELECT TO kf_resolver USING (true);

CREATE FUNCTION due_message_tenants()
RETURNS SETOF uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT DISTINCT tenant_id FROM public.messages
   WHERE announced_at IS NULL AND recalled_at IS NULL AND deliver_at <= now()
$$;

REVOKE ALL ON FUNCTION due_message_tenants() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION due_message_tenants() TO kf_api, kf_worker;

GRANT CREATE ON SCHEMA public TO kf_resolver;
ALTER FUNCTION due_message_tenants() OWNER TO kf_resolver;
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
