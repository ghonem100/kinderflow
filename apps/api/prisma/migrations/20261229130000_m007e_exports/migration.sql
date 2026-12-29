-- M-007e - what was exported, by whom, and how far it is (KF-S7-ANLY-005; RBAC section 6).
--
-- Rollback: deploy the previous image; it does not know the table (Blueprint section 4).

-- @kf-rls TENANT_STANDARD
CREATE TABLE "data_exports" (
  "id" UUID NOT NULL DEFAULT uuid_generate_v7(),
  "tenant_id" UUID NOT NULL,
  "kind" VARCHAR(16) NOT NULL,
  "format" VARCHAR(4) NOT NULL,
  "from_day" DATE NOT NULL,
  "to_day" DATE NOT NULL,
  "branch_id" UUID,
  "branch_ids" UUID[],
  "with_money" BOOLEAN NOT NULL,
  "entity_type" VARCHAR(63),
  "actor_id" UUID,
  "status" VARCHAR(8) NOT NULL DEFAULT 'pending',
  "row_count" INTEGER,
  "requested_by" UUID NOT NULL,
  "media_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),

  CONSTRAINT "data_exports_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "data_exports_tenant_id_requested_by_fkey" FOREIGN KEY ("tenant_id", "requested_by")
    REFERENCES "users" ("tenant_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT "data_exports_tenant_id_branch_id_fkey" FOREIGN KEY ("tenant_id", "branch_id")
    REFERENCES "branches" ("tenant_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT "data_exports_kind_check" CHECK ("kind" IN (
    'daily_reports', 'attendance', 'children', 'invoices', 'payments', 'kpis', 'audit_log'
  )),
  CONSTRAINT "data_exports_format_check" CHECK ("format" IN ('csv', 'xlsx')),
  CONSTRAINT "data_exports_status_check" CHECK (
    "status" IN ('pending', 'ready', 'failed')
    AND ("status" = 'ready') = ("row_count" IS NOT NULL)
  ),
  CONSTRAINT "data_exports_range_check" CHECK ("to_day" - "from_day" BETWEEN 0 AND 91),
  -- Nobody gets a file of no branch at all.
  CONSTRAINT "data_exports_branches_check" CHECK (cardinality("branch_ids") > 0)
);

-- No key to the file: it is gone after a day, and this row stays.
CREATE UNIQUE INDEX "data_exports_tenant_id_media_id_key"
  ON "data_exports" ("tenant_id", "media_id");
CREATE INDEX "data_exports_tenant_id_id_idx" ON "data_exports" ("tenant_id", "id");

ALTER TABLE "data_exports" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "data_exports" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "data_exports"
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
