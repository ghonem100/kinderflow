-- audit_log, development shape (KF-S0-API-004).
--
-- NOT PART OF THE MIGRATION CHAIN. Sprint 0 Guide section 4 puts the real table
-- in M-007 and has Sprint 0 deliver the audit writer "against a dev-migration
-- table". This file is that table. The integration suite applies it to a scratch
-- database as kf_migrator; `prisma migrate deploy` never sees it. M-007 should
-- lift it, add the monthly partitions, and delete this file (DISC-027).
--
-- Requires the kf_audit_writer grant to kf_migrator from bootstrap.sql.

-- @kf-rls TENANT_OR_PLATFORM
CREATE TABLE audit_log (
    id          UUID NOT NULL DEFAULT uuid_generate_v7(),
    tenant_id   UUID,
    chain_seq   BIGINT NOT NULL CHECK (chain_seq > 0),
    actor_id    UUID,
    action      VARCHAR(64) NOT NULL,
    entity_type VARCHAR(63),
    entity_id   UUID,
    diff        JSONB NOT NULL,
    trace_id    VARCHAR(128) NOT NULL,
    ip          VARCHAR(64),
    occurred_at TIMESTAMPTZ(3) NOT NULL,
    prev_hash   CHAR(64) NOT NULL,
    row_hash    CHAR(64) NOT NULL,
    PRIMARY KEY (id, occurred_at)
) PARTITION BY RANGE (occurred_at);

CREATE TABLE audit_log_default PARTITION OF audit_log DEFAULT;

-- Chain head lookup and in-order verification. It cannot be UNIQUE: a unique
-- index on a partitioned table must contain the partition key.
CREATE INDEX audit_log_tenant_chain_idx ON audit_log (tenant_id, chain_seq);
-- Domain Part 3, table 52.
CREATE INDEX audit_log_tenant_occurred_idx ON audit_log (tenant_id, occurred_at);
CREATE INDEX audit_log_tenant_entity_idx ON audit_log (tenant_id, entity_type, entity_id);
CREATE INDEX audit_log_occurred_brin ON audit_log USING BRIN (occurred_at);

-- ---------------------------------------------------------------------------
-- RLS. Only the tenant half of TENANT_OR_PLATFORM exists: the platform half is
-- gated on break-glass grants, whose table is also M-007. Until then platform
-- rows (NULL tenant_id) can be neither written nor read by a runtime role.
-- ---------------------------------------------------------------------------
ALTER TABLE audit_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_log FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON audit_log
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);

-- ---------------------------------------------------------------------------
-- Append-only grants.
--
-- bootstrap.sql's default privileges hand kf_api and kf_worker full DML on every
-- table kf_migrator creates, so append-only has to be taken back explicitly.
-- EVERY PARTITION NEEDS IT TOO: a query naming a partition directly is checked
-- against the partition's own grants and policies, not the parent's.
-- ---------------------------------------------------------------------------
REVOKE ALL ON audit_log, audit_log_default FROM kf_api, kf_worker, kf_audit_writer;
GRANT SELECT ON audit_log TO kf_api, kf_worker;
GRANT INSERT ON audit_log TO kf_audit_writer;

-- ---------------------------------------------------------------------------
-- The single insert path. Runs as its owner, kf_audit_writer, in the caller's
-- transaction. RLS still applies, so the row must belong to app.tenant_id.
-- ---------------------------------------------------------------------------
CREATE FUNCTION audit_log_append(
  p_id uuid, p_tenant_id uuid, p_chain_seq bigint, p_actor_id uuid, p_action text,
  p_entity_type text, p_entity_id uuid, p_diff jsonb, p_trace_id text, p_ip text,
  p_occurred_at timestamptz, p_prev_hash text, p_row_hash text
) RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  INSERT INTO public.audit_log
    (id, tenant_id, chain_seq, actor_id, action, entity_type, entity_id, diff,
     trace_id, ip, occurred_at, prev_hash, row_hash)
  VALUES
    (p_id, p_tenant_id, p_chain_seq, p_actor_id, p_action, p_entity_type, p_entity_id, p_diff,
     p_trace_id, p_ip, p_occurred_at, p_prev_hash, p_row_hash);
$$;

REVOKE ALL ON FUNCTION audit_log_append FROM PUBLIC;
GRANT EXECUTE ON FUNCTION audit_log_append TO kf_api, kf_worker;

-- A function's new owner must hold CREATE on its schema at the moment of the
-- transfer, and only then.
GRANT CREATE ON SCHEMA public TO kf_audit_writer;
ALTER FUNCTION audit_log_append OWNER TO kf_audit_writer;
REVOKE CREATE ON SCHEMA public FROM kf_audit_writer;
