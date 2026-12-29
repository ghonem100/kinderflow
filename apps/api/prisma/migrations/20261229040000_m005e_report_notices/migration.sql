-- M-005e - notifications about reports are a category of their own, so that a parent can
-- switch them off and keep those about attendance (KF-S4-FE-PAR-003; Domain 2.9).
--
-- Rollback: deploy the previous image. A value cannot leave an enum, and an unused one
-- does no harm.
ALTER TYPE "notification_category" ADD VALUE 'REPORTS';
