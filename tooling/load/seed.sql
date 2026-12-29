-- 25 nurseries, 5,000 children, two months of history (KF-S7-QA-001). For a scratch database.
-- Run as the superuser: the triggers are off, so that history can be written as it was.
-- `:'password_hash'` is replaced by run.mjs.
SET session_replication_role = replica;
SET synchronous_commit = off;

CREATE TEMP TABLE t AS
  SELECT n, uuid_generate_v7() AS id FROM generate_series(1, 25) n;
INSERT INTO organizations (id, slug, name_ar, name_en, status)
  SELECT id, 'load-' || n, 'حضانة ' || n, 'Nursery ' || n, 'ACTIVE' FROM t;
INSERT INTO tenant_settings (tenant_id, locale, timezone, quiet_hours_start, quiet_hours_end,
                             billing_cycle_day, retention_years)
  SELECT id, 'ar-EG', 'Africa/Cairo', '20:00', '08:00', 1, 5 FROM t;
INSERT INTO subscriptions (tenant_id, plan_id, starts_at, limit_overrides)
  SELECT t.id, p.id, now() - interval '1 year', '{"max_children": null}'
    FROM t, (SELECT id FROM subscription_plans ORDER BY code LIMIT 1) p;

CREATE TEMP TABLE b AS
  SELECT t.id AS tenant_id, t.n, k, uuid_generate_v7() AS id FROM t, generate_series(1, 2) k;
INSERT INTO branches (id, tenant_id, name_ar, name_en, timezone, closing_time)
  SELECT id, tenant_id, 'فرع ' || k, 'Branch ' || k, 'Africa/Cairo', '23:59' FROM b;
CREATE TEMP TABLE r AS
  SELECT b.tenant_id, b.n, b.k, b.id AS branch_id, m, uuid_generate_v7() AS id
    FROM b, generate_series(1, 4) m;
INSERT INTO classrooms (id, tenant_id, branch_id, name_ar, name_en, status, capacity,
                        age_min_months, age_max_months, created_at)
  SELECT id, tenant_id, branch_id, 'فصل ' || m, 'Classroom ' || m, 'ACTIVE', 30, 12, 60,
         now() - interval '1 year' FROM r;
INSERT INTO classroom_places (tenant_id, classroom_id, branch_id, places, since)
  SELECT tenant_id, id, branch_id, 30, now() - interval '1 year' FROM r;

-- Staff: an owner for each nursery, a manager and two receptionists for each branch, a teacher
-- for each classroom.
CREATE TEMP TABLE s AS
  SELECT uuid_generate_v7() AS id, id AS tenant_id, 'OWNER' AS role, NULL::uuid AS branch_id,
         NULL::uuid AS classroom_id, 'owner-' || n AS login FROM t
  UNION ALL
  SELECT uuid_generate_v7(), tenant_id, 'BRANCH_MANAGER', id, NULL,
         'manager-' || n || '-' || k FROM b
  UNION ALL
  SELECT uuid_generate_v7(), tenant_id, 'RECEPTIONIST', id, NULL,
         'desk-' || n || '-' || k || '-' || d FROM b, generate_series(1, 2) d
  UNION ALL
  SELECT uuid_generate_v7(), tenant_id, 'TEACHER', NULL, id,
         'teacher-' || n || '-' || k || '-' || m FROM r;

CREATE TEMP TABLE c AS
  SELECT r.tenant_id, r.n, r.k, r.branch_id, r.id AS classroom_id, r.m, i,
         uuid_generate_v7() AS id, uuid_generate_v7() AS guardian_id,
         uuid_generate_v7() AS user_id
    FROM r, generate_series(1, 25) i;
INSERT INTO s
  SELECT user_id, tenant_id, 'PARENT', NULL, NULL,
         'parent-' || n || '-' || k || '-' || m || '-' || i FROM c;
INSERT INTO users (id, tenant_id, email, full_name, status, password_hash)
  SELECT id, tenant_id, login || '@load.example.test', login, 'ACTIVE', :'password_hash' FROM s;
INSERT INTO user_roles (tenant_id, user_id, role_id, branch_id, classroom_id)
  SELECT s.tenant_id, s.id, roles.id, s.branch_id, s.classroom_id
    FROM s JOIN roles ON roles.code = s.role;

INSERT INTO children (id, tenant_id, branch_id, classroom_id, name_ar, name_en, date_of_birth,
                      status, enrolled_on, created_at)
  SELECT id, tenant_id, branch_id, classroom_id, 'طفل ' || i, 'Child ' || i,
         current_date - 900 - i, 'ENROLLED', current_date - 200, now() - interval '200 days'
    FROM c;
INSERT INTO child_placements (tenant_id, child_id, branch_id, since)
  SELECT tenant_id, id, branch_id, now() - interval '200 days' FROM c;
INSERT INTO guardians (id, tenant_id, user_id, full_name, phone)
  SELECT guardian_id, tenant_id, user_id, 'Guardian ' || i,
         '+2010' || lpad((n * 10000 + k * 1000 + m * 100 + i)::text, 8, '0') FROM c;
INSERT INTO child_guardians (tenant_id, child_id, guardian_id, relationship, is_primary)
  SELECT tenant_id, id, guardian_id, 'MOTHER', true FROM c;
INSERT INTO authorized_pickups (tenant_id, child_id, full_name, relationship, phone, is_active,
                                approved_by, approved_at, guardian_id)
  SELECT tenant_id, id, 'Guardian ' || i, 'MOTHER', '+201001234567', true, user_id,
         now() - interval '200 days', guardian_id FROM c;

-- Days that are over: here from eight to four, a published report, three moments.
CREATE TEMP TABLE d AS
  SELECT c.*, (current_date - back)::date AS date, uuid_generate_v7() AS day_id,
         p.id AS pickup_id, desk.id AS desk_id, teacher.id AS teacher_id
    FROM c
    CROSS JOIN generate_series(1, 60) back
    JOIN authorized_pickups p ON p.child_id = c.id
    JOIN s desk ON desk.login = 'desk-' || c.n || '-' || c.k || '-1'
    JOIN s teacher ON teacher.login = 'teacher-' || c.n || '-' || c.k || '-' || c.m
   WHERE extract(isodow FROM current_date - back) NOT IN (5, 6) AND (c.i + back) % 10 <> 0;
INSERT INTO attendance_days (id, tenant_id, child_id, branch_id, classroom_id, date, status,
                             closed_at, created_at)
  SELECT day_id, tenant_id, id, branch_id, classroom_id, date, 'CLOSED', date + time '22:00', date
    FROM d;
INSERT INTO attendance_events (tenant_id, attendance_day_id, child_id, branch_id, direction,
                               occurred_at, device_recorded_at, client_event_id, sync_status,
                               pickup_person_id, recorded_by, created_at)
  SELECT tenant_id, day_id, id, branch_id, w.direction::attendance_direction, date + w.at,
         date + w.at, gen_random_uuid(), 'APPLIED',
         CASE WHEN w.direction = 'CHECK_OUT' THEN pickup_id END, desk_id, date + w.at
    FROM d, (VALUES ('CHECK_IN', time '06:00'), ('CHECK_OUT', time '14:00')) w(direction, at);
INSERT INTO daily_reports (tenant_id, child_id, branch_id, classroom_id, date, status, content_ar,
                           content_en, content_source, approved_by, approved_at, published_at,
                           created_at)
  SELECT tenant_id, id, branch_id, classroom_id, date, 'PUBLISHED',
         repeat('يوم جميل مليء باللعب. ', 12), repeat('A nice day with a lot of play. ', 12),
         'EDITED', teacher_id, date + time '14:00', date + time '14:00', date FROM d;
INSERT INTO activity_entries (tenant_id, child_id, branch_id, classroom_id, date, type, payload,
                              payload_version, occurred_at, device_recorded_at, client_event_id,
                              recorded_by, created_at)
  SELECT tenant_id, id, branch_id, classroom_id, date, 'NOTE', '{"text": "played outside"}', 1,
         date + make_interval(hours => 7 + h), date + make_interval(hours => 7 + h),
         gen_random_uuid(), teacher_id, date FROM d, generate_series(1, 3) h;
INSERT INTO notifications (tenant_id, user_id, event_id, type, category, channel, status, data,
                           created_at)
  SELECT tenant_id, user_id, gen_random_uuid(), 'ReportPublished', 'REPORTS', 'IN_APP', 'SENT',
         jsonb_build_object('child_id', id, 'date', date), date + time '14:00' FROM d;

-- Six months of invoices. The last one is open.
INSERT INTO invoices (tenant_id, status, number, sequence, child_id, branch_id, cycle, period_from,
                      period_to, currency, subtotal_minor, total_minor, paid_minor, balance_minor,
                      issued_at, issued_by, due_date)
  SELECT tenant_id, CASE WHEN back = 0 THEN 'ISSUED' ELSE 'PAID' END::invoice_status,
         'INV-' || seq, seq, id, branch_id, to_char(month, 'YYYY-MM'), month,
         (month + interval '1 month - 1 day')::date, 'EGP', 250000, 250000,
         CASE WHEN back = 0 THEN 0 ELSE 250000 END, CASE WHEN back = 0 THEN 250000 ELSE 0 END,
         month, owner_id, month + 7
    FROM (SELECT c.*, back, o.id AS owner_id,
                 (date_trunc('month', current_date) - make_interval(months => back))::date AS month,
                 row_number() OVER (PARTITION BY c.tenant_id ORDER BY back DESC, c.id) AS seq
            FROM c CROSS JOIN generate_series(0, 5) back
            JOIN s o ON o.tenant_id = c.tenant_id AND o.role = 'OWNER') x;

INSERT INTO kpi_daily_snapshots (tenant_id, branch_id, date, enrolled, capacity, present,
    reports_published, reports_opened, incidents, issued_minor, credited_minor, collected_minor,
    cycle_billed_minor, cycle_paid_minor, previous_billed_minor, previous_paid_minor,
    not_due_minor, days_1_30_minor, days_31_60_minor, days_61_90_minor, days_over_90_minor,
    not_due_count, days_1_30_count, days_31_60_count, days_61_90_count, days_over_90_count,
    computed_at)
  SELECT tenant_id, id, current_date - back, 100, 120, 80 + back % 15, 80, 60, 0, 0, 0, 0,
         25000000, 20000000, 25000000, 25000000, 5000000, 0, 0, 0, 0, 20, 0, 0, 0, 0, now()
    FROM b, generate_series(1, 120) back;

SET session_replication_role = origin;
