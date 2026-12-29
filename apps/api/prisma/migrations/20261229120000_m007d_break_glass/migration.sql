-- M-007d - access of platform staff to one nursery, for a while (KF-S7-PLAT-002; BR-17;
-- RBAC sections 1, 3 and 7).
--
-- Rollback: deploy the previous image. It calls audit_log_append with one argument less, which
-- the default of the new one allows (Blueprint section 4).

-- What concerns the security of the nursery itself. Nobody can switch it off.
ALTER TYPE "notification_category" ADD VALUE 'SECURITY';

ALTER TABLE "notification_preferences"
  DROP CONSTRAINT "notification_preferences_safety_check";
-- As text: a value that is new in this transaction cannot be used in it.
ALTER TABLE "notification_preferences"
  ADD CONSTRAINT "notification_preferences_safety_check"
  CHECK ("category"::text NOT IN ('SAFETY', 'SECURITY') OR "enabled");

-- --------------------------------------------------------------------------
-- The grants. `requested_by` is a member of the platform's staff, whom the nursery cannot
-- look up, so the key is on the id alone.
-- --------------------------------------------------------------------------
-- @kf-rls TENANT_OR_PLATFORM
CREATE TABLE "break_glass_grants" (
  "id" UUID NOT NULL DEFAULT uuid_generate_v7(),
  "tenant_id" UUID NOT NULL,
  "requested_by" UUID NOT NULL,
  "reason" VARCHAR(500) NOT NULL,
  "starts_at" TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  "expires_at" TIMESTAMPTZ(3) NOT NULL,
  "closed_at" TIMESTAMPTZ(3),

  CONSTRAINT "break_glass_grants_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "break_glass_grants_tenant_id_fkey" FOREIGN KEY ("tenant_id")
    REFERENCES "organizations" ("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT "break_glass_grants_requested_by_fkey" FOREIGN KEY ("requested_by")
    REFERENCES "users" ("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT "break_glass_grants_duration_check" CHECK (
    "expires_at" > "starts_at" AND "expires_at" <= "starts_at" + interval '4 hours'
  ),
  CONSTRAINT "break_glass_grants_closed_check" CHECK ("closed_at" >= "starts_at")
);

CREATE INDEX "break_glass_grants_tenant_id_id_idx" ON "break_glass_grants" ("tenant_id", "id");
CREATE INDEX "break_glass_grants_requested_by_expires_at_idx"
  ON "break_glass_grants" ("requested_by", "expires_at");

ALTER TABLE "break_glass_grants" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "break_glass_grants" FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON "break_glass_grants"
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
-- The platform lists the grants of every nursery. It opens and closes one in the context of
-- that nursery, together with the entry in its audit log.
CREATE POLICY platform_registry ON "break_glass_grants" FOR SELECT
  USING (current_setting('app.platform', true) = 'on');

-- A grant cannot be made longer, moved to another nursery or taken out of the history.
CREATE FUNCTION break_glass_grant_guard()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF TG_OP = 'DELETE'
     OR OLD.closed_at IS NOT NULL
     OR NEW.closed_at IS NULL
     OR to_jsonb(NEW) - 'closed_at' <> to_jsonb(OLD) - 'closed_at' THEN
    RAISE EXCEPTION 'a grant can be closed once, and nothing else'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'break_glass_grants_immutable';
  END IF;
  RETURN NULL;
END
$$;
CREATE TRIGGER break_glass_grants_guard
  AFTER UPDATE OR DELETE ON "break_glass_grants"
  FOR EACH ROW EXECUTE FUNCTION break_glass_grant_guard();

-- --------------------------------------------------------------------------
-- What was done under a grant says so in the audit log. No foreign key: the log outlives rows.
-- --------------------------------------------------------------------------
ALTER TABLE "audit_log" ADD COLUMN "break_glass_id" UUID;

GRANT CREATE ON SCHEMA public TO kf_audit_writer;
SET ROLE kf_audit_writer;
DROP FUNCTION audit_log_append(
  uuid, uuid, bigint, uuid, uuid, text, text, uuid, jsonb, text, text, timestamptz, text, text
);
CREATE FUNCTION audit_log_append(
  p_id uuid, p_tenant_id uuid, p_chain_seq bigint, p_branch_id uuid, p_actor_id uuid,
  p_action text, p_entity_type text, p_entity_id uuid, p_diff jsonb, p_trace_id text,
  p_ip text, p_occurred_at timestamptz, p_prev_hash text, p_row_hash text,
  p_break_glass_id uuid DEFAULT NULL
) RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  INSERT INTO public.audit_log
    (id, tenant_id, chain_seq, branch_id, actor_id, action, entity_type, entity_id, diff,
     trace_id, ip, occurred_at, prev_hash, row_hash, break_glass_id)
  VALUES
    (p_id, p_tenant_id, p_chain_seq, p_branch_id, p_actor_id, p_action, p_entity_type,
     p_entity_id, p_diff, p_trace_id, p_ip, p_occurred_at, p_prev_hash, p_row_hash,
     p_break_glass_id);
$$;
REVOKE ALL ON FUNCTION audit_log_append FROM PUBLIC;
GRANT EXECUTE ON FUNCTION audit_log_append TO kf_api, kf_worker;
RESET ROLE;
REVOKE CREATE ON SCHEMA public FROM kf_audit_writer;
