-- M-005c - a primary guardian is on the pickup list (DISC-042; BR-01).
--
-- Entries made before stay as they are: a guardian who was linked earlier goes on the
-- list by hand. No nursery has real children yet.
--
-- Rollback: deploy the previous image; the column stays unused (Blueprint section 4).

-- AlterTable
ALTER TABLE "authorized_pickups" ADD COLUMN     "guardian_id" UUID;

-- AddForeignKey
ALTER TABLE "authorized_pickups" ADD CONSTRAINT "authorized_pickups_tenant_id_guardian_id_fkey" FOREIGN KEY ("tenant_id", "guardian_id") REFERENCES "guardians"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

CREATE UNIQUE INDEX "authorized_pickups_one_per_guardian"
  ON "authorized_pickups" ("tenant_id", "child_id", "guardian_id") WHERE "deleted_at" IS NULL;

-- The entry of a guardian has the end of their national id to compare with their papers,
-- and not the id itself, which nobody reads in full from a guardian either (FL-06).
ALTER TABLE "authorized_pickups"
  DROP CONSTRAINT "authorized_pickups_national_id_check",
  ADD CONSTRAINT "authorized_pickups_national_id_check" CHECK (
    ("national_id_ciphertext" IS NULL) = ("national_id_last4" IS NULL)
    OR ("guardian_id" IS NOT NULL AND "national_id_ciphertext" IS NULL)
  );
