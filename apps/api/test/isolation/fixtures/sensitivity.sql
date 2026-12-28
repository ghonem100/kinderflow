-- KF-S0-RLS-003 — sensitivity fixtures for the harness meta-test.
--
-- Run as kf_migrator against a bootstrapped scratch database. One schema per
-- scenario, so each run of the harness sees exactly one table and a failure can
-- only be attributed to that table. `iso_clean` is the TENANT_STANDARD shape
-- every real tenant table must have (ADR-010); every other schema breaks it in
-- one specific way the harness must name.
--
-- Bootstrap's default privileges cover `public` only, so each schema grants
-- kf_api what the runtime role would hold on a real table.

CREATE FUNCTION pg_temp.make(schema_name text, table_name text) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE format('CREATE SCHEMA %I', schema_name);
  EXECUTE format('GRANT USAGE ON SCHEMA %I TO kf_api', schema_name);
  EXECUTE format(
    'CREATE TABLE %I.%I (
       id         uuid PRIMARY KEY DEFAULT public.uuid_generate_v7(),
       tenant_id  uuid NOT NULL,
       label      text NOT NULL
     )', schema_name, table_name);
  EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I.%I TO kf_api', schema_name, table_name);
END
$$;

-- The correct shape. Must PASS.
SELECT pg_temp.make('iso_clean', 'clean_records');
ALTER TABLE iso_clean.clean_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE iso_clean.clean_records FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON iso_clean.clean_records
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

-- A new tenant table that shipped with no RLS at all (AC3).
SELECT pg_temp.make('iso_no_rls', 'no_rls_records');

-- RLS and a correct policy, but not FORCED: the owner bypasses it.
SELECT pg_temp.make('iso_not_forced', 'not_forced_records');
ALTER TABLE iso_not_forced.not_forced_records ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON iso_not_forced.not_forced_records
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

-- A correct policy OR'd with a permissive one that admits everything.
SELECT pg_temp.make('iso_permissive', 'permissive_records');
ALTER TABLE iso_permissive.permissive_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE iso_permissive.permissive_records FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON iso_permissive.permissive_records
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);
CREATE POLICY reporting_read ON iso_permissive.permissive_records FOR SELECT USING (true);

-- Reads are isolated, writes are not: WITH CHECK admits any tenant.
SELECT pg_temp.make('iso_open_write', 'open_write_records');
ALTER TABLE iso_open_write.open_write_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE iso_open_write.open_write_records FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON iso_open_write.open_write_records
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (true);

-- Fails OPEN: no context means "see everything" instead of nothing (T-2).
SELECT pg_temp.make('iso_fail_open', 'fail_open_records');
ALTER TABLE iso_fail_open.fail_open_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE iso_fail_open.fail_open_records FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON iso_fail_open.fail_open_records
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid
         OR current_setting('app.tenant_id', true) IS NULL)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

-- Two-tier GLOBAL tables (Domain Part 6.2): NULL tenant_id = platform default,
-- non-NULL = one tenant's override. kf_api reads only, like feature_flags.
CREATE FUNCTION pg_temp.make_two_tier(schema_name text, table_name text, using_expr text) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE format('CREATE SCHEMA %I', schema_name);
  EXECUTE format('GRANT USAGE ON SCHEMA %I TO kf_api', schema_name);
  EXECUTE format(
    'CREATE TABLE %I.%I (
       id         uuid PRIMARY KEY DEFAULT public.uuid_generate_v7(),
       key        text NOT NULL,
       tenant_id  uuid
     )', schema_name, table_name);
  EXECUTE format('GRANT SELECT ON %I.%I TO kf_api', schema_name, table_name);
  EXECUTE format('ALTER TABLE %I.%I ENABLE ROW LEVEL SECURITY', schema_name, table_name);
  EXECUTE format('CREATE POLICY global_read ON %I.%I FOR SELECT USING (%s)',
                 schema_name, table_name, using_expr);
END
$$;

-- The feature_flags shape. Must PASS.
SELECT pg_temp.make_two_tier('iso_two_tier_clean', 'two_tier_clean_flags',
  $p$tenant_id IS NULL OR tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid$p$);

-- "It's reference data, everyone can read it" — including every tenant's overrides.
SELECT pg_temp.make_two_tier('iso_two_tier_leak', 'two_tier_leak_flags', 'true');

-- Append-only tables. The clean one grants SELECT only; the leaky one still lets
-- the runtime role DELETE its own rows, and leaves a partition reachable.
CREATE FUNCTION pg_temp.make_append(schema_name text, table_name text) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE format('CREATE SCHEMA %I', schema_name);
  EXECUTE format('GRANT USAGE ON SCHEMA %I TO kf_api', schema_name);
  EXECUTE format(
    'CREATE TABLE %I.%I (
       id        uuid NOT NULL DEFAULT public.uuid_generate_v7(),
       tenant_id uuid,
       label     text NOT NULL,
       at        date NOT NULL DEFAULT now()
     ) PARTITION BY RANGE (at)', schema_name, table_name);
  EXECUTE format('CREATE TABLE %I.%I PARTITION OF %I.%I DEFAULT',
    schema_name, table_name || '_default', schema_name, table_name);
  EXECUTE format('ALTER TABLE %I.%I ENABLE ROW LEVEL SECURITY', schema_name, table_name);
  EXECUTE format('ALTER TABLE %I.%I FORCE ROW LEVEL SECURITY', schema_name, table_name);
  EXECUTE format(
    'CREATE POLICY tenant_or_platform ON %I.%I
       USING (tenant_id = NULLIF(current_setting(''app.tenant_id'', true), '''')::uuid
              OR (tenant_id IS NULL AND current_setting(''app.platform'', true) = ''on''))',
    schema_name, table_name);
  EXECUTE format('GRANT SELECT ON %I.%I TO kf_api', schema_name, table_name);
  EXECUTE format(
    'CREATE FUNCTION %I.append(p_tenant uuid, p_label text) RETURNS void
       LANGUAGE sql SECURITY DEFINER SET search_path = public
       AS ''INSERT INTO %I.%I (tenant_id, label) VALUES (p_tenant, p_label)''',
    schema_name, schema_name, table_name);
END
$$;

SELECT pg_temp.make_append('iso_append_clean', 'append_clean_records');
SELECT pg_temp.make_append('iso_append_leak', 'append_leak_records');
GRANT DELETE ON iso_append_leak.append_leak_records TO kf_api;
GRANT SELECT ON iso_append_leak.append_leak_records_default TO kf_api;

-- The tenant root: the row IS the tenant, so the discriminator is `id`. A
-- platform context may list it.
CREATE FUNCTION pg_temp.make_root(schema_name text) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE format('CREATE SCHEMA %I', schema_name);
  EXECUTE format('GRANT USAGE ON SCHEMA %I TO kf_api', schema_name);
  EXECUTE format('CREATE TABLE %I.roots (id uuid PRIMARY KEY, label text NOT NULL)', schema_name);
  EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I.roots TO kf_api', schema_name);
  EXECUTE format('ALTER TABLE %I.roots ENABLE ROW LEVEL SECURITY', schema_name);
  EXECUTE format('ALTER TABLE %I.roots FORCE ROW LEVEL SECURITY', schema_name);
  EXECUTE format(
    $p$CREATE POLICY self_tenant_root ON %I.roots
         USING (id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
         WITH CHECK (id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)$p$,
    schema_name);
END
$$;

SELECT pg_temp.make_root('iso_root_clean');
CREATE POLICY platform_registry ON iso_root_clean.roots
  FOR SELECT USING (current_setting('app.platform', true) = 'on');

-- The same with the platform policy left at its default, FOR ALL.
SELECT pg_temp.make_root('iso_root_leak');
CREATE POLICY platform_registry ON iso_root_leak.roots
  USING (current_setting('app.platform', true) = 'on');
