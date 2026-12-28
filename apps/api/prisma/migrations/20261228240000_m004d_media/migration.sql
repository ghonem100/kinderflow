-- M-004d - files (KF-S2-MEDIA-001; Domain Part 3 row 32).
--
-- `media_assets` is a file in storage and what it belongs to. `media_asset_children` is
-- who is in a classroom photo, which BR-19 needs and the Domain Model leaves out
-- (DISC-036).
--
-- Rollback: deploy the previous image; the new columns are nullable (Blueprint section 4).

-- AlterTable
ALTER TABLE "children" ADD COLUMN     "photo_media_id" UUID;

-- AlterTable
ALTER TABLE "authorized_pickups" ADD COLUMN     "photo_media_id" UUID;

-- CreateTable
-- @kf-rls TENANT_STANDARD
CREATE TABLE "media_assets" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v7(),
    "tenant_id" UUID NOT NULL,
    "owner_type" VARCHAR(40) NOT NULL,
    "owner_id" UUID NOT NULL,
    "status" "media_status" NOT NULL DEFAULT 'UPLOADING',
    "storage_key" VARCHAR(200) NOT NULL,
    "filename" VARCHAR(255) NOT NULL,
    "mime" VARCHAR(100) NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "sha256" VARCHAR(64),
    "variants" JSONB NOT NULL DEFAULT '{}',
    "uploaded_by" UUID,
    "request_key" VARCHAR(64) NOT NULL,
    "attached_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "deleted_at" TIMESTAMPTZ(6),

    CONSTRAINT "media_assets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
-- @kf-rls TENANT_STANDARD
CREATE TABLE "media_asset_children" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v7(),
    "tenant_id" UUID NOT NULL,
    "media_asset_id" UUID NOT NULL,
    "child_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "media_asset_children_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "media_assets_storage_key_key" ON "media_assets"("storage_key");

-- CreateIndex
CREATE INDEX "media_assets_tenant_id_owner_type_owner_id_idx" ON "media_assets"("tenant_id", "owner_type", "owner_id");

-- CreateIndex
CREATE INDEX "media_assets_tenant_id_created_at_idx" ON "media_assets"("tenant_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "media_assets_tenant_id_id_key" ON "media_assets"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "media_assets_tenant_id_request_key_key" ON "media_assets"("tenant_id", "request_key");

-- CreateIndex
CREATE INDEX "media_asset_children_tenant_id_child_id_idx" ON "media_asset_children"("tenant_id", "child_id");

-- CreateIndex
CREATE UNIQUE INDEX "media_asset_children_media_asset_id_child_id_key" ON "media_asset_children"("media_asset_id", "child_id");

-- AddForeignKey
ALTER TABLE "children" ADD CONSTRAINT "children_tenant_id_photo_media_id_fkey" FOREIGN KEY ("tenant_id", "photo_media_id") REFERENCES "media_assets"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "authorized_pickups" ADD CONSTRAINT "authorized_pickups_tenant_id_photo_media_id_fkey" FOREIGN KEY ("tenant_id", "photo_media_id") REFERENCES "media_assets"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "child_documents" ADD CONSTRAINT "child_documents_tenant_id_media_asset_id_fkey" FOREIGN KEY ("tenant_id", "media_asset_id") REFERENCES "media_assets"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "media_asset_children" ADD CONSTRAINT "media_asset_children_tenant_id_media_asset_id_fkey" FOREIGN KEY ("tenant_id", "media_asset_id") REFERENCES "media_assets"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "media_asset_children" ADD CONSTRAINT "media_asset_children_tenant_id_child_id_fkey" FOREIGN KEY ("tenant_id", "child_id") REFERENCES "children"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "media_assets" ALTER COLUMN "updated_at" SET DEFAULT now();
ALTER TABLE "media_asset_children" ALTER COLUMN "updated_at" SET DEFAULT now();
CREATE TRIGGER media_assets_set_updated_at
  BEFORE UPDATE ON "media_assets"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER media_asset_children_set_updated_at
  BEFORE UPDATE ON "media_asset_children"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

ALTER TABLE "media_assets"
  -- A wrong key would show one nursery the files of another.
  ADD CONSTRAINT "media_assets_storage_key_check"
    CHECK ("storage_key" = 'tenants/' || "tenant_id" || '/media/' || "id"),
  ADD CONSTRAINT "media_assets_size_check" CHECK ("size_bytes" > 0),
  ADD CONSTRAINT "media_assets_ready_check" CHECK ("status" <> 'READY' OR "sha256" IS NOT NULL),
  ADD CONSTRAINT "media_assets_purged_check"
    CHECK ("status" <> 'PURGED' OR "deleted_at" IS NOT NULL);

-- A file has one use.
CREATE UNIQUE INDEX "children_one_per_photo"
  ON "children" ("photo_media_id") WHERE "photo_media_id" IS NOT NULL;
CREATE UNIQUE INDEX "authorized_pickups_one_per_photo"
  ON "authorized_pickups" ("photo_media_id") WHERE "photo_media_id" IS NOT NULL;
CREATE UNIQUE INDEX "child_documents_one_per_file"
  ON "child_documents" ("media_asset_id") WHERE "deleted_at" IS NULL;

ALTER TABLE "media_assets" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "media_assets" FORCE ROW LEVEL SECURITY;
ALTER TABLE "media_asset_children" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "media_asset_children" FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_standard ON "media_assets"
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);

CREATE POLICY tenant_standard ON "media_asset_children"
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);

-- --------------------------------------------------------------------------
-- What runs before a tenant is known (ADR-012): the tripwire, and the sweep.
-- --------------------------------------------------------------------------
GRANT SELECT (id, tenant_id, status, attached_at, deleted_at)
  ON "media_assets" TO kf_resolver;
CREATE POLICY resolver_read ON "media_assets" FOR SELECT TO kf_resolver USING (true);

-- The nurseries with files that were deleted, or that nothing ever used.
CREATE FUNCTION media_sweep_tenants()
RETURNS SETOF uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT DISTINCT tenant_id FROM public.media_assets
   WHERE status <> 'PURGED' AND (deleted_at IS NOT NULL OR attached_at IS NULL)
$$;
CREATE INDEX "media_assets_to_sweep" ON "media_assets" ("tenant_id")
  WHERE "status" <> 'PURGED' AND ("deleted_at" IS NOT NULL OR "attached_at" IS NULL);

REVOKE ALL ON FUNCTION media_sweep_tenants() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION media_sweep_tenants() TO kf_api, kf_worker;

GRANT CREATE ON SCHEMA public TO kf_resolver;
ALTER FUNCTION media_sweep_tenants() OWNER TO kf_resolver;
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
