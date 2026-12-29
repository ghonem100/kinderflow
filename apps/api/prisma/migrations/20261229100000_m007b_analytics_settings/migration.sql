-- M-007b - what a nursery wants of its figures, and when the dashboard warns (KF-S7-ANLY-003
-- and 006; BRD section 8.1). Part of `tenant_settings`, so its policies hold already.
--
-- Rollback: deploy the previous image; the columns have defaults (Blueprint section 4).

ALTER TABLE "tenant_settings"
  ADD COLUMN "occupancy_target_bp" SMALLINT NOT NULL DEFAULT 8500,
  ADD COLUMN "collection_target_bp" SMALLINT NOT NULL DEFAULT 9500,
  ADD COLUMN "engagement_target_bp" SMALLINT NOT NULL DEFAULT 7000,
  ADD COLUMN "alert_occupancy_drop_bp" SMALLINT NOT NULL DEFAULT 500,
  ADD COLUMN "alert_overdue_days" SMALLINT NOT NULL DEFAULT 30,
  ADD COLUMN "alert_overdue_count" SMALLINT NOT NULL DEFAULT 1,
  ADD COLUMN "alert_incident_hours" SMALLINT NOT NULL DEFAULT 24,
  ADD COLUMN "alerts_off" VARCHAR(32)[] NOT NULL DEFAULT ARRAY[]::VARCHAR(32)[];

ALTER TABLE "tenant_settings"
  ADD CONSTRAINT "tenant_settings_analytics_check" CHECK (
    "occupancy_target_bp" BETWEEN 1 AND 10000
    AND "collection_target_bp" BETWEEN 1 AND 10000
    AND "engagement_target_bp" BETWEEN 1 AND 10000
    AND "alert_occupancy_drop_bp" BETWEEN 1 AND 10000
    AND "alert_overdue_days" IN (30, 60, 90)
    AND "alert_overdue_count" BETWEEN 1 AND 1000
    AND "alert_incident_hours" BETWEEN 1 AND 168
  );
