-- M-004b - the transactional outbox (KF-S2-CHILD-012; Domain Part 3 row 55).
--
-- The worker has to find work without knowing the tenant. It asks a function of the
-- kf_resolver role (ADR-012) which tenants have events waiting, and then opens each
-- tenant's own unit of work.
--
-- Rollback: deploy the previous image; events wait in the table (Blueprint section 4).

-- CreateTable
-- @kf-rls TENANT_STANDARD
CREATE TABLE "outbox_events" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v7(),
    "tenant_id" UUID NOT NULL,
    "type" VARCHAR(64) NOT NULL,
    "version" SMALLINT NOT NULL,
    "data" JSONB NOT NULL,
    "occurred_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "outbox_events_pkey" PRIMARY KEY ("id")
);



ALTER TABLE "outbox_events" ALTER COLUMN "updated_at" SET DEFAULT now();
CREATE TRIGGER outbox_events_set_updated_at
  BEFORE UPDATE ON "outbox_events"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

ALTER TABLE "outbox_events"
  ADD CONSTRAINT "outbox_events_version_check" CHECK ("version" > 0);

CREATE INDEX "outbox_events_waiting"
  ON "outbox_events" ("tenant_id", "id") WHERE "processed_at" IS NULL;

ALTER TABLE "outbox_events" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "outbox_events" FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_standard ON "outbox_events"
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);

GRANT SELECT (tenant_id, processed_at) ON "outbox_events" TO kf_resolver;
CREATE POLICY resolver_read ON "outbox_events" FOR SELECT TO kf_resolver USING (true);

CREATE FUNCTION outbox_waiting_tenants()
RETURNS SETOF uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT DISTINCT tenant_id FROM public.outbox_events WHERE processed_at IS NULL
$$;

REVOKE ALL ON FUNCTION outbox_waiting_tenants() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION outbox_waiting_tenants() TO kf_api, kf_worker;

GRANT CREATE ON SCHEMA public TO kf_resolver;
ALTER FUNCTION outbox_waiting_tenants() OWNER TO kf_resolver;
REVOKE CREATE ON SCHEMA public FROM kf_resolver;
