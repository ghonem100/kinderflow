# Host loss

The server is gone and the provider still works. Target: running again within 4 hours, with at most 15 minutes of data lost.

**How you know**: the uptime check fails, `/api/v1/health/live` does not answer, and SSH does not either. If `live` answers and `ready` says 503, the server is there and one of its dependencies is not: the log line `readiness check failed` names it (`database`, `redis` or `storage`).

## First ten minutes

1. Look at the provider's console and status page. A server that is only stopped is started again, and you are done.
2. If the whole region is down, go to [Provider loss](provider-loss.md) when the provider gives no time, or a time beyond 4 hours.
3. Tell the nurseries: gate and classroom devices go on without the server and send everything later. Devices that were never signed in cannot start, so those use the [paper sheet](gate-offline.md).
4. **Do not delete the old server or its disk**, even if you build a new one. It may hold the last minutes.

## Build a new one

| Step | What | Note |
| --- | --- | --- |
| 1 | A new server in the same region, with Coolify | The settings are in the export of the project. The secrets are in the password safe |
| 2 | PostgreSQL from the backup | [Restore runbook](../Restore_Runbook.md), section 2. This is the longest step, so start it first |
| 3 | Redis, empty, with `appendonly yes` | Nothing is copied. See below |
| 4 | The images of the last release: migrate, API (two processes), worker, web | The same version as before. Do not use the moment for an upgrade |
| 5 | `GET /api/v1/health/ready` answers 200 | On the server itself, before DNS |
| 6 | The checks of the restore runbook, section 5 | Before anybody else signs in |
| 7 | DNS to the new address | TTL is 300 seconds |
| 8 | Backups and the alert on them | Into a new folder, with a new base backup at once |

**What an empty Redis means.** No business data is lost (SAD §6), but:

- Everybody has to sign in again, or their app does it by itself.
- Jobs that waited are gone. Domain events that were not sent yet are in the database (`outbox`) and are sent. The planners find due reports, invoices, reminders and notifications by themselves.
- Emails with a link (invitation, new password) that were waiting are gone. People ask for a new one.
- The dead letters are gone. Note them first if Redis can still be read.

## Afterwards

- Devices send what they kept. Look at `/platform/health` for an hour, and ask each branch manager to open the page Attendance, tab "To review".
- Tell the nurseries the time from which entries that were made in a browser may be missing.
- Delete the old disk only when a week has passed and the backups of the new server were tested.
