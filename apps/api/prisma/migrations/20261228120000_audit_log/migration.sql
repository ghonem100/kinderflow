-- audit_log, brought forward from M-007 (DISC-027).
--
-- Domain Part 3 row 52, Part 6.2 ("monthly range from day one"), RBAC section 6.
-- Sprint 1 writes and reads audit rows, so the table cannot wait for Sprint 7.
--
-- PREREQUISITE on an existing database: re-run infrastructure/postgres/bootstrap.sql
-- first. This migration hands a function to kf_audit_writer, which needs the
-- membership grant KF-S0-API-004 added there.
--
-- Rollback: deploy the previous image; the schema stays (Blueprint section 4).

-- CreateTable
-- @kf-rls TENANT_OR_PLATFORM
CREATE TABLE "audit_log" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v7(),
    "tenant_id" UUID,
    "chain_seq" BIGINT NOT NULL,
    "branch_id" UUID,
    "actor_id" UUID,
    "action" VARCHAR(64) NOT NULL,
    "entity_type" VARCHAR(63),
    "entity_id" UUID,
    "diff" JSONB NOT NULL,
    "trace_id" VARCHAR(128) NOT NULL,
    "ip" VARCHAR(64),
    "occurred_at" TIMESTAMPTZ(3) NOT NULL,
    "prev_hash" CHAR(64) NOT NULL,
    "row_hash" CHAR(64) NOT NULL,

    CONSTRAINT "audit_log_pkey" PRIMARY KEY ("id","occurred_at")
) PARTITION BY RANGE ("occurred_at");

-- CreateIndex
CREATE INDEX "audit_log_tenant_id_chain_seq_idx" ON "audit_log"("tenant_id", "chain_seq");

-- CreateIndex
CREATE INDEX "audit_log_tenant_id_occurred_at_idx" ON "audit_log"("tenant_id", "occurred_at");

-- CreateIndex
CREATE INDEX "audit_log_tenant_id_entity_type_entity_id_idx" ON "audit_log"("tenant_id", "entity_type", "entity_id");

-- CreateIndex
CREATE INDEX "audit_log_tenant_id_branch_id_occurred_at_idx" ON "audit_log"("tenant_id", "branch_id", "occurred_at");

-- CreateIndex
CREATE INDEX "audit_log_occurred_at_idx" ON "audit_log" USING BRIN ("occurred_at");

-- ===========================================================================
-- HAND-WRITTEN BLOCK
--
-- `PARTITION BY` above is hand-written too: Prisma cannot express it.
-- ===========================================================================

ALTER TABLE "audit_log" ADD CONSTRAINT "audit_log_chain_seq_check" CHECK ("chain_seq" > 0);

-- --------------------------------------------------------------------------
-- RLS - class TENANT_OR_PLATFORM.
--
-- Tenant rows need `app.tenant_id`. Platform rows (NULL tenant: a failed login
-- for an unknown account, a platform operator's action) need `app.platform`,
-- which only the platform unit of work sets and which never opens a tenant row.
-- Break-glass access to tenant rows is a later migration, with its grants table.
-- --------------------------------------------------------------------------
ALTER TABLE "audit_log" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "audit_log" FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_or_platform ON "audit_log"
  USING (
    tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
    OR (tenant_id IS NULL AND current_setting('app.platform', true) = 'on')
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
    OR (tenant_id IS NULL AND current_setting('app.platform', true) = 'on')
  );

-- --------------------------------------------------------------------------
-- Append-only grants.
--
-- bootstrap.sql's default privileges hand kf_api and kf_worker full DML on every
-- table kf_migrator creates, so append-only has to be taken back explicitly.
-- --------------------------------------------------------------------------
REVOKE ALL ON "audit_log" FROM kf_api, kf_worker, kf_audit_writer;
GRANT SELECT ON "audit_log" TO kf_api, kf_worker;
GRANT INSERT ON "audit_log" TO kf_audit_writer;

-- --------------------------------------------------------------------------
-- Partitions.
--
-- EVERY PARTITION IS LOCKED INDIVIDUALLY. A query that names a partition is
-- checked against the partition's own grants and policies, not the parent's, and
-- the default privileges apply to partitions as well. So each one loses all
-- grants and gets RLS with no policy, which denies everybody but the owner.
-- Access through "audit_log" is unaffected.
--
-- The function is idempotent. This migration covers the next year; the tier-1
-- seed calls it on every deploy, which keeps a year ahead. If deploys ever stop
-- for that long, rows land in the default partition rather than being lost.
-- --------------------------------------------------------------------------
CREATE FUNCTION audit_log_lock_partition(p_name text) RETURNS void
LANGUAGE plpgsql
AS $$
BEGIN
  EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', p_name);
  EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, kf_api, kf_worker, kf_audit_writer', p_name);
END
$$;

CREATE FUNCTION audit_log_ensure_partitions(p_from date, p_months integer) RETURNS integer
LANGUAGE plpgsql
AS $$
DECLARE
  lower_bound date;
  part_name text;
  created integer := 0;
BEGIN
  FOR i IN 0 .. p_months - 1 LOOP
    lower_bound := (date_trunc('month', p_from) + make_interval(months => i))::date;
    part_name := 'audit_log_' || to_char(lower_bound, 'YYYY_MM');
    CONTINUE WHEN to_regclass('public.' || part_name) IS NOT NULL;
    BEGIN
      EXECUTE format(
        'CREATE TABLE public.%I PARTITION OF public.audit_log FOR VALUES FROM (%L) TO (%L)',
        part_name,
        lower_bound::text || ' 00:00:00+00',
        (lower_bound + interval '1 month')::date::text || ' 00:00:00+00'
      );
      PERFORM audit_log_lock_partition(part_name);
      created := created + 1;
    EXCEPTION WHEN check_violation THEN
      -- Rows for this month already sit in the default partition. Leave them:
      -- they are readable there, and a deploy must not fail over it.
      RAISE WARNING 'audit_log: % not created, the default partition already holds rows for it', part_name;
    END;
  END LOOP;
  RETURN created;
END
$$;

REVOKE ALL ON FUNCTION audit_log_lock_partition(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION audit_log_ensure_partitions(date, integer) FROM PUBLIC;

DO $$
BEGIN
  EXECUTE 'CREATE TABLE public.audit_log_default PARTITION OF public.audit_log DEFAULT';
  PERFORM audit_log_lock_partition('audit_log_default');
  PERFORM audit_log_ensure_partitions((now() AT TIME ZONE 'UTC')::date, 13);
END
$$;

-- --------------------------------------------------------------------------
-- The single insert path. Runs as its owner, kf_audit_writer, inside the
-- caller's transaction. RLS still applies, so the row must belong to the
-- caller's own context.
-- --------------------------------------------------------------------------
CREATE FUNCTION audit_log_append(
  p_id uuid, p_tenant_id uuid, p_chain_seq bigint, p_branch_id uuid, p_actor_id uuid,
  p_action text, p_entity_type text, p_entity_id uuid, p_diff jsonb, p_trace_id text,
  p_ip text, p_occurred_at timestamptz, p_prev_hash text, p_row_hash text
) RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  INSERT INTO public.audit_log
    (id, tenant_id, chain_seq, branch_id, actor_id, action, entity_type, entity_id, diff,
     trace_id, ip, occurred_at, prev_hash, row_hash)
  VALUES
    (p_id, p_tenant_id, p_chain_seq, p_branch_id, p_actor_id, p_action, p_entity_type,
     p_entity_id, p_diff, p_trace_id, p_ip, p_occurred_at, p_prev_hash, p_row_hash);
$$;

REVOKE ALL ON FUNCTION audit_log_append FROM PUBLIC;
GRANT EXECUTE ON FUNCTION audit_log_append TO kf_api, kf_worker;

-- A function's new owner must hold CREATE on its schema at the moment of the
-- transfer, and only then.
GRANT CREATE ON SCHEMA public TO kf_audit_writer;
ALTER FUNCTION audit_log_append OWNER TO kf_audit_writer;
REVOKE CREATE ON SCHEMA public FROM kf_audit_writer;
