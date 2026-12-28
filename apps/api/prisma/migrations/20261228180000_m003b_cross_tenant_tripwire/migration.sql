-- M-003b - the cross-tenant tripwire (KF-S1-IAM-002, ADR-012).
--
-- Under RLS another tenant's record looks the same as one that does not exist. A
-- request for either gets the same 404. This function lets the API tell the two
-- apart for itself, so that the first can raise SEC-PERM-003.
--
-- It answers for the open unit of work's tenant, and says yes or no. The
-- caller already holds the id.
--
-- A new tenant table whose id appears in a URL adds a branch here, a grant and a
-- policy, in its own migration.
--
-- Rollback: deploy the previous image; the function stays unused (Blueprint section 4).

GRANT SELECT (id, tenant_id) ON "branches" TO kf_resolver;
GRANT SELECT (id, tenant_id) ON "classrooms" TO kf_resolver;
GRANT SELECT (id, tenant_id) ON "user_roles" TO kf_resolver;
GRANT SELECT (id, tenant_id) ON "refresh_token_families" TO kf_resolver;

CREATE POLICY resolver_read ON "branches" FOR SELECT TO kf_resolver USING (true);
CREATE POLICY resolver_read ON "classrooms" FOR SELECT TO kf_resolver USING (true);
CREATE POLICY resolver_read ON "user_roles" FOR SELECT TO kf_resolver USING (true);
CREATE POLICY resolver_read ON "refresh_token_families" FOR SELECT TO kf_resolver USING (true);

CREATE FUNCTION belongs_to_another_tenant(p_table text, p_id uuid)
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
    ELSE
      RAISE EXCEPTION 'belongs_to_another_tenant: % is not covered', p_table;
  END CASE;
  -- Not found: a miss, not an attempt. A platform row has no tenant, and naming one
  -- from inside a tenant is an attempt too.
  RETURN FOUND AND v_owner IS DISTINCT FROM v_current;
END
$$;

REVOKE ALL ON FUNCTION belongs_to_another_tenant(text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION belongs_to_another_tenant(text, uuid) TO kf_api;

GRANT CREATE ON SCHEMA public TO kf_resolver;
ALTER FUNCTION belongs_to_another_tenant(text, uuid) OWNER TO kf_resolver;
REVOKE CREATE ON SCHEMA public FROM kf_resolver;
