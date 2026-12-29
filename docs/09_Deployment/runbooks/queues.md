# Queues: backlog and dead letters

Emails, notifications, daily reports, invoice runs, figures and the audit check are jobs in Redis. One worker process does them. A job that fails is tried again: 5 times in about a minute, or 8 times in about ten minutes when it goes through an outside provider. After that a copy goes to `<queue>-dlq`, and stays there until somebody decides.

**How you know**: the page **Health** of the platform console shows for each queue what waits and what failed. In the log, the last failure of a job is an `error` line `job failed` with `"dead": true`.

## A queue grows

1. Does the worker run? It writes the key `kf:system:heartbeat` in Redis every minute, and the key is gone three minutes after the last time: `redis-cli get kf:system:heartbeat`. If nothing is there, restart the worker. It finishes what it had begun, and jobs of a worker that died are given to the next one after 30 seconds.
2. Is one queue long, or all of them?

| What you see | Likely | Do |
| --- | --- | --- |
| Only `mail` or `notifications` | The provider is slow or refuses | Look at its status page and at `errCode` in the log. The queue empties itself afterwards |
| Only `invoicing` in the first days of the month | A normal invoice run | Wait. It is one job for each nursery |
| `outbox` or `domain-events` | The database is slow, or an event handler fails | Look for `domain events could not be sent` |
| All | Worker, Redis or database | [Host loss](host-loss.md), first ten minutes |

3. If it is only slow, raise `KF_WORKER_CONCURRENCY` (5) or start a second worker. Several can run at once.
4. **Never empty a queue by hand.** Safety alerts go through the same ones.

To compare: a normal morning of 25 nurseries had at most 113 events waiting, and a burst 168, which were gone in 2 seconds (`docs/09_Execution/19_Load_and_Query_Report.md`).

## Dead letters

On the server, in the container of the API or the worker:

```bash
node dist/dead-letters.js                       # how many wait, by queue
node dist/dead-letters.js show  mail            # each one: id, time, job, attempts, reason, error, nursery
node dist/dead-letters.js retry mail <id> <id>  # back to its queue
node dist/dead-letters.js retry mail all
node dist/dead-letters.js drop  mail <id>       # away for good
```

It never shows the content of a job, because that can name people.

1. `show` the queue and read the error. **Repair the cause first.** A job that is sent back too early only comes here again.
2. Decide:

| Queue | Send it back? |
| --- | --- |
| `notifications`, `mail` with a **safety** alert (an unauthorized pickup, an incident) | Call the nursery first, now. Then send it back |
| `mail` with a link (invitation, new password) | Cannot be sent back, since the link is not kept. The person asks for a new one |
| other `mail`, `notifications` | Yes, up to a day old. Later it only confuses people: drop it |
| `invoicing`, `reminders`, `daily-reports`, `projections` | Yes. They look at what exists and do nothing twice |
| `domain-events`, `messages` | Yes, always. Something did not happen because of it |
| `exports`, `tenant-archives` | Yes, or the person asks again |
| `audit-chain` with `SEC-PLAT-003` | **No.** Go to [Security incident](security-incident.md) |
| `attendance` | Yes. It closes the days |

3. `non-retryable` means that trying again cannot help, for example because the job names no nursery. That is a defect: open an issue with the error and the job's name, never with its content.
4. The list should be empty at the end of each working day.
