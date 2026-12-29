-- M-007a - the daily figures of the dashboard and what they are made of (KF-S7-ANLY-001 and
-- 002; Domain Part 3 row 51; SAD section 3.3).
--
-- `kpi_daily_snapshots` can be thrown away: every figure is worked out again from the domain
-- tables. Three things were not recorded anywhere, and a day of the past cannot be worked
-- out without them: in which branch a child was, how many places a classroom had, and whether
-- a family opened a report on its day.
--
-- Rollback: deploy the previous image; the new tables stay unused (Blueprint section 4).

-- CreateTable
-- @kf-rls TENANT_STANDARD
CREATE TABLE "kpi_daily_snapshots" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v7(),
    "tenant_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "enrolled" INTEGER NOT NULL,
    "capacity" INTEGER NOT NULL,
    "present" INTEGER NOT NULL,
    "reports_published" INTEGER NOT NULL,
    "reports_opened" INTEGER NOT NULL,
    "incidents" INTEGER NOT NULL,
    "issued_minor" BIGINT NOT NULL,
    "credited_minor" BIGINT NOT NULL,
    "collected_minor" BIGINT NOT NULL,
    "cycle_billed_minor" BIGINT NOT NULL,
    "cycle_paid_minor" BIGINT NOT NULL,
    "previous_billed_minor" BIGINT NOT NULL,
    "previous_paid_minor" BIGINT NOT NULL,
    "not_due_minor" BIGINT NOT NULL,
    "days_1_30_minor" BIGINT NOT NULL,
    "days_31_60_minor" BIGINT NOT NULL,
    "days_61_90_minor" BIGINT NOT NULL,
    "days_over_90_minor" BIGINT NOT NULL,
    "not_due_count" INTEGER NOT NULL,
    "days_1_30_count" INTEGER NOT NULL,
    "days_31_60_count" INTEGER NOT NULL,
    "days_61_90_count" INTEGER NOT NULL,
    "days_over_90_count" INTEGER NOT NULL,
    "computed_at" TIMESTAMPTZ(6) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "kpi_daily_snapshots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
-- @kf-rls TENANT_STANDARD
CREATE TABLE "child_placements" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v7(),
    "tenant_id" UUID NOT NULL,
    "child_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "since" TIMESTAMPTZ(6) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "child_placements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
-- @kf-rls TENANT_STANDARD
CREATE TABLE "classroom_places" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v7(),
    "tenant_id" UUID NOT NULL,
    "classroom_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "places" INTEGER NOT NULL,
    "since" TIMESTAMPTZ(6) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "classroom_places_pkey" PRIMARY KEY ("id")
);

-- CreateTable
-- @kf-rls TENANT_STANDARD
CREATE TABLE "report_opens" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v7(),
    "tenant_id" UUID NOT NULL,
    "report_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "same_day" BOOLEAN NOT NULL,
    "opened_at" TIMESTAMPTZ(6) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "report_opens_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "kpi_daily_snapshots_tenant_id_date_idx" ON "kpi_daily_snapshots"("tenant_id", "date");

-- CreateIndex
CREATE UNIQUE INDEX "kpi_daily_snapshots_tenant_id_branch_id_date_key" ON "kpi_daily_snapshots"("tenant_id", "branch_id", "date");

-- CreateIndex
CREATE UNIQUE INDEX "child_placements_tenant_id_child_id_since_key" ON "child_placements"("tenant_id", "child_id", "since");

-- CreateIndex
CREATE UNIQUE INDEX "classroom_places_tenant_id_classroom_id_since_key" ON "classroom_places"("tenant_id", "classroom_id", "since");

-- CreateIndex
CREATE INDEX "report_opens_tenant_id_branch_id_date_idx" ON "report_opens"("tenant_id", "branch_id", "date");

-- CreateIndex
CREATE UNIQUE INDEX "report_opens_tenant_id_report_id_key" ON "report_opens"("tenant_id", "report_id");

-- AddForeignKey
ALTER TABLE "kpi_daily_snapshots" ADD CONSTRAINT "kpi_daily_snapshots_tenant_id_branch_id_fkey" FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "child_placements" ADD CONSTRAINT "child_placements_tenant_id_child_id_fkey" FOREIGN KEY ("tenant_id", "child_id") REFERENCES "children"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "child_placements" ADD CONSTRAINT "child_placements_tenant_id_branch_id_fkey" FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "classroom_places" ADD CONSTRAINT "classroom_places_tenant_id_classroom_id_fkey" FOREIGN KEY ("tenant_id", "classroom_id") REFERENCES "classrooms"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "classroom_places" ADD CONSTRAINT "classroom_places_tenant_id_branch_id_fkey" FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "report_opens" ADD CONSTRAINT "report_opens_tenant_id_report_id_fkey" FOREIGN KEY ("tenant_id", "report_id") REFERENCES "daily_reports"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "kpi_daily_snapshots" ALTER COLUMN "updated_at" SET DEFAULT now();
ALTER TABLE "child_placements" ALTER COLUMN "updated_at" SET DEFAULT now();
ALTER TABLE "classroom_places" ALTER COLUMN "updated_at" SET DEFAULT now();
ALTER TABLE "report_opens" ALTER COLUMN "updated_at" SET DEFAULT now();
CREATE TRIGGER kpi_daily_snapshots_set_updated_at
  BEFORE UPDATE ON "kpi_daily_snapshots"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER child_placements_set_updated_at
  BEFORE UPDATE ON "child_placements"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER classroom_places_set_updated_at
  BEFORE UPDATE ON "classroom_places"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER report_opens_set_updated_at
  BEFORE UPDATE ON "report_opens"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

ALTER TABLE "classroom_places"
  ADD CONSTRAINT "classroom_places_places_check" CHECK ("places" >= 0);

-- --------------------------------------------------------------------------
-- RLS.
-- --------------------------------------------------------------------------
ALTER TABLE "kpi_daily_snapshots" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "kpi_daily_snapshots" FORCE ROW LEVEL SECURITY;
ALTER TABLE "child_placements" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "child_placements" FORCE ROW LEVEL SECURITY;
ALTER TABLE "classroom_places" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "classroom_places" FORCE ROW LEVEL SECURITY;
ALTER TABLE "report_opens" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "report_opens" FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_standard ON "kpi_daily_snapshots"
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY tenant_standard ON "child_placements"
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY tenant_standard ON "classroom_places"
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY tenant_standard ON "report_opens"
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);

-- --------------------------------------------------------------------------
-- The two histories. The database writes them, so that no code can forget to.
--
-- A row that is older than this migration has no history yet. Its first change writes down
-- what it was, from the day the row was made; until then its present value counts.
-- --------------------------------------------------------------------------
CREATE FUNCTION remember_child_placement()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.branch_id = OLD.branch_id THEN
      RETURN NULL;
    END IF;
    INSERT INTO public.child_placements (tenant_id, child_id, branch_id, since)
      SELECT OLD.tenant_id, OLD.id, OLD.branch_id, OLD.created_at
       WHERE NOT EXISTS (SELECT 1 FROM public.child_placements
                          WHERE tenant_id = OLD.tenant_id AND child_id = OLD.id);
  END IF;
  INSERT INTO public.child_placements (tenant_id, child_id, branch_id, since)
    VALUES (NEW.tenant_id, NEW.id, NEW.branch_id, now())
    ON CONFLICT (tenant_id, child_id, since) DO UPDATE SET branch_id = EXCLUDED.branch_id;
  RETURN NULL;
END
$$;

CREATE FUNCTION remember_classroom_places()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_places integer := CASE WHEN NEW.status = 'ACTIVE' AND NEW.deleted_at IS NULL
                           THEN NEW.capacity ELSE 0 END;
  v_before integer;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    v_before := CASE WHEN OLD.status = 'ACTIVE' AND OLD.deleted_at IS NULL
                     THEN OLD.capacity ELSE 0 END;
    IF v_places = v_before AND NEW.branch_id = OLD.branch_id THEN
      RETURN NULL;
    END IF;
    INSERT INTO public.classroom_places (tenant_id, classroom_id, branch_id, places, since)
      SELECT OLD.tenant_id, OLD.id, OLD.branch_id, v_before, OLD.created_at
       WHERE NOT EXISTS (SELECT 1 FROM public.classroom_places
                          WHERE tenant_id = OLD.tenant_id AND classroom_id = OLD.id);
  END IF;
  INSERT INTO public.classroom_places (tenant_id, classroom_id, branch_id, places, since)
    VALUES (NEW.tenant_id, NEW.id, NEW.branch_id, v_places, now())
    ON CONFLICT (tenant_id, classroom_id, since)
    DO UPDATE SET branch_id = EXCLUDED.branch_id, places = EXCLUDED.places;
  RETURN NULL;
END
$$;

CREATE TRIGGER children_remember_placement
  AFTER INSERT OR UPDATE ON "children"
  FOR EACH ROW EXECUTE FUNCTION remember_child_placement();
CREATE TRIGGER classrooms_remember_places
  AFTER INSERT OR UPDATE ON "classrooms"
  FOR EACH ROW EXECUTE FUNCTION remember_classroom_places();

-- --------------------------------------------------------------------------
-- The partitions of the audit log are made ahead by a job, and not only at a deploy. The
-- runtime roles cannot create tables, so this is all that they may do about it.
-- --------------------------------------------------------------------------
CREATE FUNCTION audit_log_prepare_partitions(p_from date)
RETURNS integer
LANGUAGE sql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT public.audit_log_ensure_partitions(p_from, 13)
$$;
REVOKE ALL ON FUNCTION audit_log_prepare_partitions(date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION audit_log_prepare_partitions(date) TO kf_api, kf_worker;
