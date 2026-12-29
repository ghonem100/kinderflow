-- M-005h - how notifications reach people (KF-S5-NOTIF-001 to 004; Domain Part 3 rows 47 and
-- 48; SAD section 10.1). The browsers that take push, when a notification may go out, and
-- that a safety alert was acknowledged.
--
-- Rollback: deploy the previous image; the new columns stay empty and the table unused
-- (Blueprint section 4).

ALTER TABLE "notifications" ADD COLUMN "acknowledged_at" TIMESTAMPTZ(6),
ADD COLUMN "send_at" TIMESTAMPTZ(6);

-- CreateTable
-- @kf-rls TENANT_STANDARD
CREATE TABLE "push_subscriptions" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v7(),
    "tenant_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "endpoint" VARCHAR(1000) NOT NULL,
    "p256dh" VARCHAR(87) NOT NULL,
    "auth" VARCHAR(22) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "push_subscriptions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "push_subscriptions_tenant_id_user_id_idx" ON "push_subscriptions"("tenant_id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "push_subscriptions_tenant_id_endpoint_key" ON "push_subscriptions"("tenant_id", "endpoint");

-- AddForeignKey
ALTER TABLE "push_subscriptions" ADD CONSTRAINT "push_subscriptions_tenant_id_user_id_fkey" FOREIGN KEY ("tenant_id", "user_id") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- What waits to go out: next to nothing, and asked for every minute.
CREATE INDEX "notifications_waiting_idx" ON "notifications" ("tenant_id", "id")
  WHERE "status" = 'PENDING';
-- For the job that deletes old ones.
CREATE INDEX "notifications_created_at_idx" ON "notifications" ("created_at");

ALTER TABLE "push_subscriptions" ALTER COLUMN "updated_at" SET DEFAULT now();
CREATE TRIGGER push_subscriptions_set_updated_at
  BEFORE UPDATE ON "push_subscriptions"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

ALTER TABLE "notifications"
  ADD CONSTRAINT "notifications_acknowledged_check" CHECK (
    "acknowledged_at" IS NULL OR ("category" = 'SAFETY' AND "channel" = 'IN_APP')
  ),
  -- BR-18 with API Contract 2.12: quiet hours never hold a safety alert back.
  ADD CONSTRAINT "notifications_safety_at_once_check" CHECK (
    "category" <> 'SAFETY' OR "send_at" IS NULL
  );

ALTER TABLE "push_subscriptions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "push_subscriptions" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_standard ON "push_subscriptions"
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);

-- --------------------------------------------------------------------------
-- The cross-tenant tripwire (ADR-012), and the questions of the two jobs: which tenants
-- have something to send, and which have something old.
-- --------------------------------------------------------------------------
GRANT SELECT (id, tenant_id, category, channel, status, send_at, acknowledged_at, created_at)
  ON "notifications" TO kf_resolver;
GRANT SELECT (id, tenant_id) ON "push_subscriptions" TO kf_resolver;
CREATE POLICY resolver_read ON "notifications" FOR SELECT TO kf_resolver USING (true);
CREATE POLICY resolver_read ON "push_subscriptions" FOR SELECT TO kf_resolver USING (true);

CREATE FUNCTION due_notification_tenants()
RETURNS SETOF uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT DISTINCT tenant_id FROM public.notifications
   WHERE status = 'PENDING' AND (send_at IS NULL OR send_at <= now())
$$;

CREATE FUNCTION expired_notification_tenants(p_before timestamptz)
RETURNS SETOF uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT DISTINCT tenant_id FROM public.notifications
   WHERE created_at < p_before
     AND (category <> 'SAFETY' OR channel <> 'IN_APP' OR acknowledged_at IS NOT NULL)
$$;

REVOKE ALL ON FUNCTION due_notification_tenants() FROM PUBLIC;
REVOKE ALL ON FUNCTION expired_notification_tenants(timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION due_notification_tenants() TO kf_api, kf_worker;
GRANT EXECUTE ON FUNCTION expired_notification_tenants(timestamptz) TO kf_api, kf_worker;

GRANT CREATE ON SCHEMA public TO kf_resolver;
ALTER FUNCTION due_notification_tenants() OWNER TO kf_resolver;
ALTER FUNCTION expired_notification_tenants(timestamptz) OWNER TO kf_resolver;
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
