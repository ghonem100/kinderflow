-- M-005f - AI drafts: settings, what a draft was made of, and use against the quota
-- (KF-S5-AI-002, -006, -007; Domain Part 3 rows 29, 49, 50; BR-22).
--
-- AI is off for every nursery until its owner turns it on, and off for all of them while
-- KF_AI_PROVIDER says so.
--
-- Rollback: deploy the previous image. The new columns have defaults, and the table stays
-- unused.

-- AlterTable
ALTER TABLE "report_drafts" ADD COLUMN "activity_ids" UUID[] NOT NULL DEFAULT ARRAY[]::UUID[],
ADD COLUMN "is_fallback" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "latency_ms" INTEGER;

-- AlterTable
ALTER TABLE "tenant_settings" ADD COLUMN "ai_drafting_enabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "ai_output_language" VARCHAR(4) NOT NULL DEFAULT 'BOTH';

-- CreateTable
-- @kf-rls TENANT_STANDARD
CREATE TABLE "ai_usage_daily" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v7(),
    "tenant_id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "input_tokens" INTEGER NOT NULL DEFAULT 0,
    "output_tokens" INTEGER NOT NULL DEFAULT 0,
    "reserved_tokens" INTEGER NOT NULL DEFAULT 0,
    "draft_count" INTEGER NOT NULL DEFAULT 0,
    "cost_usd_micros" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "ai_usage_daily_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ai_usage_daily_tenant_id_date_key" ON "ai_usage_daily"("tenant_id", "date");

-- AddForeignKey
ALTER TABLE "ai_usage_daily" ADD CONSTRAINT "ai_usage_daily_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- --------------------------------------------------------------------------
-- updated_at, for writes that do not come through Prisma, and invariants of one row.
-- --------------------------------------------------------------------------
ALTER TABLE "ai_usage_daily" ALTER COLUMN "updated_at" SET DEFAULT now();
CREATE TRIGGER ai_usage_daily_set_updated_at
  BEFORE UPDATE ON "ai_usage_daily"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

ALTER TABLE "ai_usage_daily"
  ADD CONSTRAINT "ai_usage_daily_counts_check" CHECK (
    LEAST("input_tokens", "output_tokens", "reserved_tokens", "draft_count", "cost_usd_micros") >= 0
  );
ALTER TABLE "tenant_settings"
  ADD CONSTRAINT "tenant_settings_ai_output_language_check"
    CHECK ("ai_output_language" IN ('BOTH', 'AR', 'EN'));
-- What a model wrote says which one, and with which prompt.
ALTER TABLE "report_drafts"
  ADD CONSTRAINT "report_drafts_ai_check" CHECK (
    ("source" = 'AI') = ("model" IS NOT NULL)
    AND ("source" = 'AI') = ("prompt_version_id" IS NOT NULL)
    AND NOT ("source" = 'AI' AND "is_fallback")
  );

-- --------------------------------------------------------------------------
-- RLS.
-- --------------------------------------------------------------------------
ALTER TABLE "ai_usage_daily" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ai_usage_daily" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_standard ON "ai_usage_daily"
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);

-- --------------------------------------------------------------------------
-- The prompt registry (KF-S5-AI-002). Prompts live in code, and the process that uses one
-- registers it. Nothing else may write to this table, so the runtime roles get this
-- function and no policy. It never changes a row that is there: the caller compares the
-- hash that comes back with its own, and refuses to start when they differ.
--
-- The placeholder of M-001 had a hash that no prompt has. No draft points at it.
-- --------------------------------------------------------------------------
DELETE FROM "prompt_versions" WHERE "content_hash" = repeat('0', 64);

CREATE FUNCTION register_prompt_version(p_prompt_id text, p_version text, p_hash text)
RETURNS TABLE (id uuid, content_hash text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF p_hash !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'a prompt is registered with its SHA-256' USING ERRCODE = 'check_violation';
  END IF;
  INSERT INTO public.prompt_versions (prompt_id, version, content_hash, is_active)
    VALUES (p_prompt_id, p_version, p_hash, true)
    ON CONFLICT (prompt_id, version) DO NOTHING;
  RETURN QUERY SELECT v.id, v.content_hash::text FROM public.prompt_versions v
    WHERE v.prompt_id = p_prompt_id AND v.version = p_version;
END
$$;
REVOKE ALL ON FUNCTION register_prompt_version(text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION register_prompt_version(text, text, text) TO kf_api, kf_worker;

-- --------------------------------------------------------------------------
-- The nightly cost report (KF-S5-AI-006, TR-09) goes over all nurseries. Numbers only.
-- --------------------------------------------------------------------------
GRANT SELECT (id, tenant_id, date, input_tokens, output_tokens, draft_count, cost_usd_micros)
  ON "ai_usage_daily" TO kf_resolver;
CREATE POLICY resolver_read ON "ai_usage_daily" FOR SELECT TO kf_resolver USING (true);

CREATE FUNCTION ai_usage_of_day(p_day date)
RETURNS TABLE (
  tenant_id uuid, input_tokens integer, output_tokens integer, draft_count integer,
  cost_usd_micros integer
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT u.tenant_id, u.input_tokens, u.output_tokens, u.draft_count, u.cost_usd_micros
    FROM public.ai_usage_daily u WHERE u.date = p_day ORDER BY u.cost_usd_micros DESC, u.tenant_id
$$;
REVOKE ALL ON FUNCTION ai_usage_of_day(date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION ai_usage_of_day(date) TO kf_api, kf_worker;
GRANT CREATE ON SCHEMA public TO kf_resolver;
ALTER FUNCTION ai_usage_of_day(date) OWNER TO kf_resolver;
REVOKE CREATE ON SCHEMA public FROM kf_resolver;
