-- M-007c - closing and reopening a nursery, and the administration of the feature flags
-- (KF-S7-PLAT-001, KF-S7-PLAT-003; SAD section 4.3; Domain Part 3 rows 1 and 6).
--
-- Rollback: deploy the previous image; it does not read the new columns (Blueprint section 4).

ALTER TABLE "organizations"
  ADD COLUMN "suspended_at" TIMESTAMPTZ(6),
  ADD COLUMN "suspension_reason" VARCHAR(500),
  ADD COLUMN "parents_read_until" TIMESTAMPTZ(6),
  ADD COLUMN "deletion_requested_at" TIMESTAMPTZ(6),
  ADD COLUMN "deletion_reason" VARCHAR(500),
  ADD COLUMN "purge_after" TIMESTAMPTZ(6);

ALTER TABLE "organizations"
  ADD CONSTRAINT "organizations_suspension_check" CHECK (
    ("suspended_at" IS NULL) = ("suspension_reason" IS NULL)
    AND ("suspended_at" IS NULL OR "status" = 'SUSPENDED')
    AND ("parents_read_until" IS NULL OR "suspended_at" IS NOT NULL)
  ),
  ADD CONSTRAINT "organizations_deletion_check" CHECK (
    num_nonnulls("deletion_requested_at", "deletion_reason", "purge_after") IN (0, 3)
    AND ("deletion_requested_at" IS NULL OR "status" IN ('PENDING_DELETION', 'DELETED'))
    AND ("purge_after" IS NULL OR "purge_after" >= "deletion_requested_at" + interval '30 days')
  );

-- One global row for each flag: NULLs are never equal, so the index on (key, tenant_id) lets
-- two of them in.
CREATE UNIQUE INDEX "feature_flags_global_key" ON "feature_flags" ("key") WHERE "tenant_id" IS NULL;

-- Platform staff set the global values and those of a tenant. A tenant only reads.
CREATE POLICY platform_admin ON "feature_flags"
  USING (current_setting('app.platform', true) = 'on')
  WITH CHECK (current_setting('app.platform', true) = 'on');

-- A closed nursery sends no reminders and charges no late fees.
GRANT SELECT (status) ON "organizations" TO kf_resolver;
GRANT CREATE ON SCHEMA public TO kf_resolver;
SET ROLE kf_resolver;
CREATE OR REPLACE FUNCTION due_invoice_tenants()
RETURNS SETOF uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT DISTINCT i.tenant_id
    FROM public.invoices i
    JOIN public.organizations o ON o.id = i.tenant_id
   WHERE i.status <> 'DRAFT' AND i.balance_minor > 0
     AND i.due_date <= (now() AT TIME ZONE 'UTC')::date + 1
     AND o.status NOT IN ('SUSPENDED', 'PENDING_DELETION', 'DELETED')
$$;
RESET ROLE;
REVOKE CREATE ON SCHEMA public FROM kf_resolver;
