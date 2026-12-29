-- M-007g: indexes that another one makes spare (KF-S7-QA-002).
--
-- Each starts with the same columns as an index that has to stay, because it is unique or is
-- the one for a foreign key. The planner never needs both, and every write keeps both.

DROP INDEX "children_live";                         -- children_tenant_id_id_key
DROP INDEX "authorized_pickups_active";             -- authorized_pickups_tenant_id_child_id_is_active_idx
DROP INDEX "medical_records_alerts";                -- medical_records_tenant_id_child_id_idx
DROP INDEX "user_roles_user_id_idx";                -- user_roles_grant_key
DROP INDEX "conversations_tenant_id_child_id_idx";  -- conversations_pair_key

-- And one that nothing reads: events are found by their day, and waiting ones by the partial index.
DROP INDEX "attendance_events_tenant_id_branch_id_occurred_at_idx";
