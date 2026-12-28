-- M-003 - identity (KF-S1-AUTH-001).
--
-- Domain Part 3 rows 8, 9, 10 and 14; Domain 2.2; RBAC section 1.
--
-- PREREQUISITE on an existing database: re-run infrastructure/postgres/bootstrap.sql
-- first. This migration hands a function to kf_resolver, which that file creates.
--
-- Rollback: deploy the previous image; the schema stays (Blueprint section 4).

-- CreateEnum
CREATE TYPE "user_status" AS ENUM ('INVITED', 'ACTIVE', 'LOCKED', 'DEACTIVATED');

-- CreateEnum
CREATE TYPE "mfa_type" AS ENUM ('TOTP');

-- CreateTable
-- @kf-rls TENANT_OR_PLATFORM
CREATE TABLE "users" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v7(),
    "tenant_id" UUID,
    "email" VARCHAR(320) NOT NULL,
    "phone" VARCHAR(20),
    "phone_verified_at" TIMESTAMPTZ(6),
    "full_name" VARCHAR(200) NOT NULL,
    "locale" VARCHAR(16),
    "status" "user_status" NOT NULL DEFAULT 'INVITED',
    "password_hash" VARCHAR(255),
    "password_changed_at" TIMESTAMPTZ(6),
    "permissions_version" INTEGER NOT NULL DEFAULT 1,
    "last_login_at" TIMESTAMPTZ(6),
    "invite_token_hash" CHAR(64),
    "invite_expires_at" TIMESTAMPTZ(6),
    "reset_token_hash" CHAR(64),
    "reset_expires_at" TIMESTAMPTZ(6),
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "deleted_at" TIMESTAMPTZ(6),

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
-- @kf-rls TENANT_OR_PLATFORM
CREATE TABLE "refresh_token_families" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v7(),
    "tenant_id" UUID,
    "user_id" UUID NOT NULL,
    "current_token_hash" CHAR(64) NOT NULL,
    "generation" INTEGER NOT NULL DEFAULT 1,
    "device_fingerprint" VARCHAR(128),
    "device_label" VARCHAR(120),
    "ip" VARCHAR(64),
    "rotated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "absolute_expires_at" TIMESTAMPTZ(6),
    "revoked_at" TIMESTAMPTZ(6),
    "revoked_reason" VARCHAR(32),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "refresh_token_families_pkey" PRIMARY KEY ("id")
);

-- CreateTable
-- @kf-rls TENANT_OR_PLATFORM
CREATE TABLE "mfa_enrollments" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v7(),
    "tenant_id" UUID,
    "user_id" UUID NOT NULL,
    "type" "mfa_type" NOT NULL,
    "secret_ciphertext" VARCHAR(512) NOT NULL,
    "recovery_code_hashes" CHAR(64)[] NOT NULL DEFAULT ARRAY[]::CHAR(64)[],
    "last_used_step" BIGINT,
    "verified_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "mfa_enrollments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
-- @kf-rls TENANT_OR_PLATFORM
CREATE TABLE "user_roles" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v7(),
    "tenant_id" UUID,
    "user_id" UUID NOT NULL,
    "role_id" UUID NOT NULL,
    "branch_id" UUID,
    "classroom_id" UUID,
    "granted_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "user_roles_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "users_tenant_id_status_idx" ON "users"("tenant_id", "status");

-- CreateIndex
CREATE INDEX "users_email_idx" ON "users"("email");

-- CreateIndex
CREATE UNIQUE INDEX "users_tenant_id_email_key" ON "users"("tenant_id", "email");

-- CreateIndex
CREATE UNIQUE INDEX "users_tenant_id_id_key" ON "users"("tenant_id", "id");

-- CreateIndex
CREATE INDEX "refresh_token_families_tenant_id_user_id_revoked_at_idx" ON "refresh_token_families"("tenant_id", "user_id", "revoked_at");

-- CreateIndex
CREATE INDEX "refresh_token_families_user_id_revoked_at_idx" ON "refresh_token_families"("user_id", "revoked_at");

-- CreateIndex
CREATE INDEX "mfa_enrollments_tenant_id_user_id_idx" ON "mfa_enrollments"("tenant_id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "mfa_enrollments_user_id_type_key" ON "mfa_enrollments"("user_id", "type");

-- CreateIndex
CREATE INDEX "user_roles_tenant_id_user_id_idx" ON "user_roles"("tenant_id", "user_id");

-- CreateIndex
CREATE INDEX "user_roles_tenant_id_branch_id_idx" ON "user_roles"("tenant_id", "branch_id");

-- CreateIndex
CREATE INDEX "user_roles_tenant_id_classroom_id_idx" ON "user_roles"("tenant_id", "classroom_id");

-- CreateIndex
CREATE INDEX "user_roles_user_id_idx" ON "user_roles"("user_id");

-- CreateIndex
CREATE INDEX "user_roles_role_id_idx" ON "user_roles"("role_id");

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "refresh_token_families" ADD CONSTRAINT "refresh_token_families_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "mfa_enrollments" ADD CONSTRAINT "mfa_enrollments_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_tenant_id_branch_id_fkey" FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_tenant_id_classroom_id_fkey" FOREIGN KEY ("tenant_id", "classroom_id") REFERENCES "classrooms"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- ===========================================================================
-- HAND-WRITTEN BLOCK
-- ===========================================================================

-- updated_at: default for raw inserts, trigger for updates (see M-001).
ALTER TABLE "users" ALTER COLUMN "updated_at" SET DEFAULT now();
ALTER TABLE "refresh_token_families" ALTER COLUMN "updated_at" SET DEFAULT now();
ALTER TABLE "mfa_enrollments" ALTER COLUMN "updated_at" SET DEFAULT now();
ALTER TABLE "user_roles" ALTER COLUMN "updated_at" SET DEFAULT now();

CREATE TRIGGER users_set_updated_at
  BEFORE UPDATE ON "users"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER refresh_token_families_set_updated_at
  BEFORE UPDATE ON "refresh_token_families"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER mfa_enrollments_set_updated_at
  BEFORE UPDATE ON "mfa_enrollments"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER user_roles_set_updated_at
  BEFORE UPDATE ON "user_roles"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- --------------------------------------------------------------------------
-- Invariants.
-- --------------------------------------------------------------------------
ALTER TABLE "users"
  -- Lower case only: "Mona@x.com" and "mona@x.com" are one account.
  ADD CONSTRAINT "users_email_check" CHECK ("email" = lower("email") AND "email" LIKE '%_@_%'),
  ADD CONSTRAINT "users_password_check" CHECK ("status" <> 'ACTIVE' OR "password_hash" IS NOT NULL),
  ADD CONSTRAINT "users_invite_check" CHECK (("invite_token_hash" IS NULL) = ("invite_expires_at" IS NULL)),
  ADD CONSTRAINT "users_reset_check" CHECK (("reset_token_hash" IS NULL) = ("reset_expires_at" IS NULL)),
  ADD CONSTRAINT "users_version_check" CHECK ("version" > 0 AND "permissions_version" > 0);

ALTER TABLE "refresh_token_families"
  ADD CONSTRAINT "refresh_token_families_generation_check" CHECK ("generation" > 0),
  ADD CONSTRAINT "refresh_token_families_revoked_check"
    CHECK (("revoked_at" IS NULL) = ("revoked_reason" IS NULL));

ALTER TABLE "user_roles"
  -- One level per row: tenant, branch or classroom (RBAC 2.3).
  ADD CONSTRAINT "user_roles_scope_check" CHECK (num_nonnulls("branch_id", "classroom_id") <= 1),
  -- A NULL tenant would switch the scope foreign keys off, so it has no scope.
  ADD CONSTRAINT "user_roles_platform_scope_check"
    CHECK ("tenant_id" IS NOT NULL OR num_nonnulls("branch_id", "classroom_id") = 0),
  -- Domain Part 3 row 14. NULLS NOT DISTINCT: a tenant-wide grant has two NULLs
  -- and must still be unique.
  ADD CONSTRAINT "user_roles_grant_key"
    UNIQUE NULLS NOT DISTINCT ("user_id", "role_id", "branch_id", "classroom_id");

-- unique(tenant_id, email) lets two platform rows share an address, because their
-- tenant is NULL.
CREATE UNIQUE INDEX "users_platform_email_key" ON "users" ("email") WHERE "tenant_id" IS NULL;

-- A child row belongs to a user of the SAME tenant. The plain foreign key on
-- user_id stays: this one is not checked when tenant_id is NULL.
ALTER TABLE "refresh_token_families" ADD CONSTRAINT "refresh_token_families_tenant_user_fkey"
  FOREIGN KEY ("tenant_id", "user_id") REFERENCES "users" ("tenant_id", "id")
  ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "mfa_enrollments" ADD CONSTRAINT "mfa_enrollments_tenant_user_fkey"
  FOREIGN KEY ("tenant_id", "user_id") REFERENCES "users" ("tenant_id", "id")
  ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_tenant_user_fkey"
  FOREIGN KEY ("tenant_id", "user_id") REFERENCES "users" ("tenant_id", "id")
  ON DELETE RESTRICT ON UPDATE RESTRICT;

-- A platform role in a tenant, or a tenant role on the platform, is refused here
-- whatever the application believed. SUPER_ADMIN is the one grant that must never
-- be reachable from a tenant's role-assignment endpoint.
CREATE FUNCTION user_roles_check_plane()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  role_code text;
BEGIN
  SELECT code INTO role_code FROM roles WHERE id = NEW.role_id;
  IF (role_code IN ('SUPER_ADMIN', 'SYSTEM')) <> (NEW.tenant_id IS NULL) THEN
    RAISE EXCEPTION 'role % does not belong to this plane', role_code
      USING ERRCODE = 'check_violation', CONSTRAINT = 'user_roles_plane_check', TABLE = 'user_roles';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER user_roles_check_plane
  BEFORE INSERT OR UPDATE ON "user_roles"
  FOR EACH ROW EXECUTE FUNCTION user_roles_check_plane();

-- --------------------------------------------------------------------------
-- RLS - class TENANT_OR_PLATFORM, the predicate of audit_log: tenant rows need
-- `app.tenant_id`; staff rows (NULL tenant) need `app.platform`, which never opens
-- a tenant row.
-- --------------------------------------------------------------------------
ALTER TABLE "users" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "users" FORCE ROW LEVEL SECURITY;
ALTER TABLE "refresh_token_families" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "refresh_token_families" FORCE ROW LEVEL SECURITY;
ALTER TABLE "mfa_enrollments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "mfa_enrollments" FORCE ROW LEVEL SECURITY;
ALTER TABLE "user_roles" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "user_roles" FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_or_platform ON "users"
  USING (
    tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
    OR (tenant_id IS NULL AND current_setting('app.platform', true) = 'on')
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
    OR (tenant_id IS NULL AND current_setting('app.platform', true) = 'on')
  );

CREATE POLICY tenant_or_platform ON "refresh_token_families"
  USING (
    tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
    OR (tenant_id IS NULL AND current_setting('app.platform', true) = 'on')
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
    OR (tenant_id IS NULL AND current_setting('app.platform', true) = 'on')
  );

CREATE POLICY tenant_or_platform ON "mfa_enrollments"
  USING (
    tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
    OR (tenant_id IS NULL AND current_setting('app.platform', true) = 'on')
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
    OR (tenant_id IS NULL AND current_setting('app.platform', true) = 'on')
  );

CREATE POLICY tenant_or_platform ON "user_roles"
  USING (
    tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
    OR (tenant_id IS NULL AND current_setting('app.platform', true) = 'on')
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
    OR (tenant_id IS NULL AND current_setting('app.platform', true) = 'on')
  );

-- --------------------------------------------------------------------------
-- Pre-tenant lookup (ADR-012).
--
-- Login has an address and no tenant, so no policy above can answer it. This
-- function does, and gives back two ids. It runs as kf_resolver, which cannot log
-- in and can read only the columns named here; the caller then opens that
-- tenant's own unit of work to read anything else.
--
-- An account that can never sign in is left out, so it does not make an address
-- ambiguous.
-- --------------------------------------------------------------------------
GRANT SELECT (id, tenant_id, email, status, deleted_at) ON "users" TO kf_resolver;
GRANT SELECT (id, slug, deleted_at) ON "organizations" TO kf_resolver;

CREATE POLICY resolver_read ON "users" FOR SELECT TO kf_resolver USING (true);
CREATE POLICY resolver_read ON "organizations" FOR SELECT TO kf_resolver USING (true);

CREATE FUNCTION auth_login_candidates(p_email text, p_slug text)
RETURNS TABLE (user_id uuid, tenant_id uuid)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT u.id, u.tenant_id
    FROM public.users u
    LEFT JOIN public.organizations o ON o.id = u.tenant_id
   WHERE u.email = lower(p_email)
     AND u.deleted_at IS NULL
     AND u.status IN ('ACTIVE', 'LOCKED')
     AND o.deleted_at IS NULL
     AND (p_slug IS NULL OR o.slug = lower(p_slug))
   ORDER BY u.id
   LIMIT 10
$$;

REVOKE ALL ON FUNCTION auth_login_candidates(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION auth_login_candidates(text, text) TO kf_api;

-- A function's new owner must hold CREATE on its schema at the moment of the
-- transfer, and only then.
GRANT CREATE ON SCHEMA public TO kf_resolver;
ALTER FUNCTION auth_login_candidates(text, text) OWNER TO kf_resolver;
REVOKE CREATE ON SCHEMA public FROM kf_resolver;
