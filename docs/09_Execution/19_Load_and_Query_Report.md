# Load test and query review (KF-S7-QA-001, KF-S7-QA-002)

Measured on 2026-12-29 with `tooling/load/run.mjs`. To repeat it: start the dev stack, then `pnpm build --filter @kf/api && node tooling/load/run.mjs`. `--burst` sends everything at once, `--rate=40` doubles the arrivals.

## What was measured

- **Data**: 25 nurseries, 5,000 children, 60 days of attendance, activities and reports, six months of invoices.
- **Processes**: one API process and one worker, with PostgreSQL, Redis and k6 on the same machine (4 cores, 15 GB). There is no staging server yet, so these are not numbers of the real one. A server that runs k6 elsewhere has more left for the API.
- **Traffic**: 20 check-ins a second, with 20 feeds, 5 gate lists and 5 dashboards a second beside them. The real hour is calmer: 5,000 check-ins between 07:00 and 09:00 are 0.7 a second on average.
- Afterwards 30, 45 and 60 check-ins a second, 15 seconds each, without the readers.

## Results

| Run                                     | Requests | Failed | p50     | p95      | p99      | Target (300 / 800 ms)     |
| --------------------------------------- | -------- | ------ | ------- | -------- | -------- | ------------------------- |
| Morning, first run: check-in            | 2,975    | 0      | 40 ms   | 87 ms    | 666 ms   | Met                       |
| Morning, first run: feed                | 2,981    | 0      | 37 ms   | 80 ms    | 665 ms   | Met                       |
| Morning, first run: gate list           | 745      | 0      | 30 ms   | 58 ms    | 605 ms   | Met                       |
| Morning, first run: dashboard           | 746      | 0      | 14 ms   | 43 ms    | 490 ms   | Met                       |
| Morning, second run: check-in           | 2,975    | 0      | 44 ms   | 105 ms   | 877 ms   | p95 met, **p99 missed**   |
| Morning, second run: feed               | 2,981    | 0      | 40 ms   | 96 ms    | 857 ms   | p95 met, **p99 missed**   |
| 60 check-ins a second, no readers       | 900      | 0      | 37–72 ms | 67–183 ms | 95–253 ms | Met in every run         |
| Twice the traffic (40 + 30 a second)    | 5,102    | 206    | 1.5–2 s | 3–6 s    | 4–6 s    | **Missed**                |
| 5,000 check-ins in the same instant     | 5,000    | 0      | 2.5 s   | 109 s    | 111 s    | All in after 2 minutes    |

- **Connections**: at most 36 to PostgreSQL, 34 of them busy.
- **Queues**: the outbox never held more than 113 events in the morning runs and 168 when all came at once, and was empty 2 seconds after the last request. In the morning runs the worker also sent 3,600 reminders of overdue invoices, which at 10 emails a second take minutes. That is the limit of the mail provider and not a backlog of ours.
- **The same instant**: 243 connections were reset and about 5,400 requests got `503` with `Retry-After`. The gate and the classroom screen keep an event on the device and send it again, as k6 did here, so nothing is lost.

## What is left to do about it

| #   | Task                                                                                                                                                                                                   | When                   |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------- |
| 1   | **Replica**: start two API processes. One takes about 60 requests a second on this machine, and by the times of the queries it is the process that is full, not the database. The process holds no state. | First deployment       |
| 2   | Repeat both runs on staging, with k6 on another machine. The p99 is above the target in one of two runs here, and the query that was changed since (#4 below) ran during both.                         | When staging exists    |

## Queries that were changed

| #   | Query                                              | Before                       | After                    | Why it was slow                                                                                     |
| --- | -------------------------------------------------- | ---------------------------- | ------------------------ | --------------------------------------------------------------------------------------------------- |
| 1   | Children who came, for the dashboard               | 367 ms on average under load | 0.3 ms                   | `EXISTS` on the view `attendance_entries` became a join over every entry of the nursery              |
| 2   | Days with an entry, for the feed                   | 71 ms                        | 0.4 ms                   | The same                                                                                            |
| 3   | Events that wait for a review; open days           | Read the whole table         | Partial index            | Prisma sends an enum as a value, and PostgreSQL then cannot see that a partial index fits           |
| 4   | Notifications that wait to be sent, every minute   | 50 to 190 ms                 | Partial index, under 1 ms | The same, and sorting by id made the primary key look cheaper                                       |

Before 1 and 2, 100 check-ins a second made more than half of the requests fail. When no connection to the database comes free, the API now answers `503` with `Retry-After` instead of `500`.

**For new queries**: a condition that a partial index is made for (`WHERE status = …`) belongs in SQL (`rawSql()`), not in a Prisma filter. And on `attendance_entries`, use `(SELECT true … LIMIT 1)` instead of `EXISTS`.

## The twenty queries with the most time

After the changes all use an index that starts with the tenant. The slowest on average takes 2.2 ms, and none has a mean plus two deviations above 20 ms, so the p95 is under the 50 ms of the acceptance criteria. `pg_stat_statements` keeps no percentiles, so this is an estimate. `report.json` has the list of every run.

## Indexes

230 indexes before the change, 145 of them unique. Unique ones are rules and stay, whether they are read or not.

**Removed** (migration `m007g`):

| Index                                                   | Why                                                          |
| ------------------------------------------------------- | ------------------------------------------------------------ |
| `children_live`                                         | `children_tenant_id_id_key` starts with the same columns     |
| `authorized_pickups_active`                             | `authorized_pickups_tenant_id_child_id_is_active_idx`        |
| `medical_records_alerts`                                | `medical_records_tenant_id_child_id_idx`                     |
| `user_roles_user_id_idx`                                | `user_roles_grant_key`                                       |
| `conversations_tenant_id_child_id_idx`                  | `conversations_pair_key`                                     |
| `attendance_events_tenant_id_branch_id_occurred_at_idx` | Nothing reads it, and every check-in had to write it         |

**Not read in the morning, and kept**: 41 support a foreign key, so that deleting or moving a row does not read the whole table it points from. The others have these readers:

| Table                                              | Index on                                          | Reader                                                          |
| -------------------------------------------------- | ------------------------------------------------- | --------------------------------------------------------------- |
| `activity_entries`, `daily_reports`                | classroom and time or date                        | Quick log and reports of a classroom                            |
| `attendance_amendments`, `credit_notes`            | status                                            | The lists that wait for approval                                |
| `attendance_days`, `attendance_events`             | partial: open, waiting                            | Closing of days, reviews                                        |
| `audit_log` (five)                                 | time, branch, entity, position in the chain       | Audit log screen and its exports, nightly check                 |
| `children`, `guardians`                            | trigram of the names; phone                       | Search                                                          |
| `data_exports`, `discount_rules`, `invoice_runs`   | id; position; cycle                               | Their lists                                                     |
| `invoice_lines`                                    | component                                         | Foreign key of a fee component                                  |
| `invoices`                                         | status and due date; partial: open                | Invoice list, overdue run, aging                                |
| `media_assets`                                     | owner; time; partial: to sweep                    | Files of a child, photos of a day, quota, nightly sweep         |
| `messages`, `invoice_runs`, `tenant_archives`      | partial: waiting, running, ready                  | Workers                                                         |
| `notifications`                                    | time                                              | Deletion of old ones                                            |
| `payments`, `report_opens`                         | time; branch and date                             | Exports, daily figures                                          |
| `users`                                            | email                                             | Sign-in, which does not know the nursery yet                    |

Whether these are really read can only be seen in production. Look at `pg_stat_user_indexes` after the first month of the beta.
