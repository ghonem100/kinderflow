-- M-005b - notifications (KF-S3-ATT-009; Domain Part 3 rows 47 and 48). The sprint plan
-- has these tables in Sprint 5; attendance needs them now (DISC-041).
--
-- Rollback: deploy the previous image; the tables stay unused (Blueprint section 4).

-- CreateEnum
CREATE TYPE "notification_category" AS ENUM ('SAFETY', 'ATTENDANCE');

-- CreateTable
-- @kf-rls TENANT_STANDARD
CREATE TABLE "notifications" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v7(),
    "tenant_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "event_id" UUID NOT NULL,
    "type" VARCHAR(64) NOT NULL,
    "category" "notification_category" NOT NULL,
    "channel" "notification_channel" NOT NULL,
    "status" "notification_status" NOT NULL DEFAULT 'PENDING',
    "data" JSONB NOT NULL,
    "read_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
-- @kf-rls TENANT_STANDARD
CREATE TABLE "notification_preferences" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v7(),
    "tenant_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "category" "notification_category" NOT NULL,
    "channel" "notification_channel" NOT NULL,
    "enabled" BOOLEAN NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "notification_preferences_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "notifications_tenant_id_user_id_created_at_idx" ON "notifications"("tenant_id", "user_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "notifications_tenant_id_event_id_user_id_channel_key" ON "notifications"("tenant_id", "event_id", "user_id", "channel");

-- CreateIndex
CREATE UNIQUE INDEX "notification_preferences_tenant_id_user_id_channel_category_key" ON "notification_preferences"("tenant_id", "user_id", "channel", "category");

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_tenant_id_user_id_fkey" FOREIGN KEY ("tenant_id", "user_id") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "notification_preferences" ADD CONSTRAINT "notification_preferences_tenant_id_user_id_fkey" FOREIGN KEY ("tenant_id", "user_id") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "notifications" ALTER COLUMN "updated_at" SET DEFAULT now();
CREATE TRIGGER notifications_set_updated_at
  BEFORE UPDATE ON "notifications"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
ALTER TABLE "notification_preferences" ALTER COLUMN "updated_at" SET DEFAULT now();
CREATE TRIGGER notification_preferences_set_updated_at
  BEFORE UPDATE ON "notification_preferences"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

ALTER TABLE "notification_preferences"
  ADD CONSTRAINT "notification_preferences_version_check" CHECK ("version" > 0),
  -- API Contract 2.12: a safety alert cannot be switched off.
  ADD CONSTRAINT "notification_preferences_safety_check"
    CHECK ("category" <> 'SAFETY' OR "enabled");

ALTER TABLE "notifications" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "notifications" FORCE ROW LEVEL SECURITY;
ALTER TABLE "notification_preferences" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "notification_preferences" FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_standard ON "notifications"
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY tenant_standard ON "notification_preferences"
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
