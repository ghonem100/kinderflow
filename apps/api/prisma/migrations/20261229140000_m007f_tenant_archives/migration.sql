-- M-007f - full exports of a nursery that leaves or asks for its data (KF-S7-PLAT-005;
-- SAD section 4.3).
--
-- Rollback: deploy the previous image; it does not know the table (Blueprint section 4).

-- `sealed_key` opens the archive. It is encrypted with a key that the database never holds, and
-- it is deleted with the archive.
-- @kf-rls TENANT_OR_PLATFORM
CREATE TABLE "tenant_archives" (
  "id" UUID NOT NULL DEFAULT uuid_generate_v7(),
  "tenant_id" UUID NOT NULL,
  "requested_by" UUID NOT NULL,
  "reason" VARCHAR(500) NOT NULL,
  "status" VARCHAR(8) NOT NULL DEFAULT 'pending',
  "requested_at" TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  "finished_at" TIMESTAMPTZ(3),
  "expires_at" TIMESTAMPTZ(3),
  "size_bytes" BIGINT,
  "checksum" CHAR(64),
  "sealed_key" VARCHAR(512),
  "request_key" CHAR(64) NOT NULL,

  CONSTRAINT "tenant_archives_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "tenant_archives_tenant_id_fkey" FOREIGN KEY ("tenant_id")
    REFERENCES "organizations" ("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT "tenant_archives_requested_by_fkey" FOREIGN KEY ("requested_by")
    REFERENCES "users" ("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT "tenant_archives_status_check" CHECK (
    "status" IN ('pending', 'ready', 'failed', 'expired')
    AND ("status" IN ('ready', 'expired')) = ("checksum" IS NOT NULL)
    AND ("status" = 'ready') = ("sealed_key" IS NOT NULL)
    AND num_nonnulls("finished_at", "expires_at", "size_bytes", "checksum") IN (0, 4)
  )
);

CREATE UNIQUE INDEX "tenant_archives_tenant_id_request_key_key"
  ON "tenant_archives" ("tenant_id", "request_key");
CREATE INDEX "tenant_archives_tenant_id_id_idx" ON "tenant_archives" ("tenant_id", "id");
-- For the worker, which takes away what is over.
CREATE INDEX "tenant_archives_expires_at_idx"
  ON "tenant_archives" ("expires_at") WHERE "status" = 'ready';

ALTER TABLE "tenant_archives" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "tenant_archives" FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON "tenant_archives"
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
-- The platform finds an archive by its id. It changes one in the context of its nursery.
CREATE POLICY platform_registry ON "tenant_archives" FOR SELECT
  USING (current_setting('app.platform', true) = 'on');
