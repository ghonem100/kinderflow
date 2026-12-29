# Restore runbook

For the loss of the database server (SAD §6.4). Targets: at most 15 minutes of data lost (RPO), running again within 4 hours (RTO).

**State on 2026-12-29**: rehearsed on containers with `tooling/restore/rehearse.mjs`, not on a real server. There is no staging server and no backup storage yet, so nothing is being backed up today. Section 4 is what the first deployment has to set up.

## 1. Decide

| What happened                                              | What to do                                                                                                                       |
| ---------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| The server or its disk is gone                             | Section 2, to the end of the log                                                                                                 |
| Rows were changed or deleted by mistake, or by an attacker | Section 2 on a **second** server, to a time before it. Copy the rows back, or switch over if everything is wrong                 |
| The archive of the log is damaged                          | The nightly dump, section 3. It loses up to a day                                                                                |
| Only the audit check failed (SEC-PLAT-003)                 | Nothing is restored first. Keep the server as it is, compare with the anchors in the anchor bucket, find out who changed the log |

Stop the API and the worker before the restore, so that nobody writes into a server that will be replaced. The gate and the classrooms go on: devices keep the events and send them when the API is back.

Write down the time at each step.

## 2. From the base backup and the log

1. Start a new server with the same PostgreSQL version as `infrastructure/compose/dev.yml`, with an **empty** data directory. Do not run `bootstrap.sql`: the roles are in the backup.
2. Fetch the latest base backup and unpack it as the user `postgres` into the data directory, with mode `700`.
3. Create the empty file `recovery.signal` in the data directory.
4. Set `restore_command` so that it fetches `%f` from the archive to `%p`. For a moment in time, also set `recovery_target_time` and `recovery_target_action = 'promote'`.
5. Set `archive_mode = off` until the check is done, so that the new server does not write into the old archive.
6. Start it. It is done when `SELECT pg_is_in_recovery()` says `false`.
7. Check, section 5. Then point `KF_DATABASE_URL` to the new server, start the worker and the API, and turn the archive on **into a new folder**, with a new base backup at once.

## 3. From the nightly dump

1. Start a new server and run `infrastructure/postgres/bootstrap.sh`: a dump of one database has no roles.
2. `createdb` a new database and run `pg_restore -d <new> -j 4 --exit-on-error nightly.dump`, as the superuser.
3. Go on with section 5.

## 4. To set up with the first deployment

- [ ] `archive_mode = on`, `archive_timeout = 60`, and an `archive_command` that writes to a provider other than the one of the server, encrypted
- [ ] A base backup each night, and a `pg_dump -Fc`. Keep 30 daily and 12 monthly ones
- [ ] An alert when `pg_stat_archiver.last_archived_time` is older than 10 minutes, or `failed_count` grows
- [ ] An alert when no base backup came in 26 hours
- [ ] The key that opens the backups in two places, neither of them the server
- [ ] The keys of the application (`KF_FIELD_KEYS`, `KF_JWT_PRIVATE_KEY`) kept apart from the backups. Without the first, medical notes and identity numbers cannot be read after a restore
- [ ] This runbook once on staging, with real sizes and times, then once a month

## 5. Check before anybody uses it

1. `SELECT max(occurred_at) FROM audit_log` is the last moment that was saved. Note the gap.
2. Run the nightly check of the audit chains (queue `audit-chain`). It compares with anchors that are not in the database. A `HEAD_MISMATCH` right after a restore means that the end of the log was lost **after** the last anchor was written, so compare the position with the gap from step 1.
3. Policies are there: `SELECT count(*) FROM pg_class WHERE relforcerowsecurity` is the same as on staging.
4. Ask for the full export of one nursery and open it with `tooling/archive/open.mjs`.
5. Sign in as an owner, open the dashboard and one child.
6. Tell the nurseries the time from which entries may be missing. Devices send their own again.

## 6. Rehearsals

| Date       | Where                   | Data                                                      | Back in                                    | Lost                             | Checks                                                                                                                             |
| ---------- | ----------------------- | --------------------------------------------------------- | ------------------------------------------ | -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| 2026-12-29 | Containers, one machine | 25 nurseries, 1.6 million rows, base backup of 147 MB | 8.6 s for backup, log and start of the app | 35 s, with an archive every 60 s | Every table has the same number of rows, the export of a nursery has the same checksum in 52 tables, the audit chains fit the anchors |
| 2026-12-29 | The same, from the dump | Dump of 70 MB                                         | 8 s                                        | Up to a day by design            | The same numbers of rows, policies, triggers and grants                                                                            |

The times say that the steps work. They say nothing about a real server, where fetching the backup from another provider takes longest.

**Found on the way**

- A long table can be divided differently between the files of an export after a restore, because its rows have no order. Compare tables, not files.
- Only minutes of log came after the backup here, so replaying it took a second. With a nightly backup it is up to a day of log, so staging has to measure that.
