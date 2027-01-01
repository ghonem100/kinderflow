# Alerts

What wakes somebody, from where it is known, and why at that point (`KF-S8-OPS-002`).

**State on 2026-12-29**: a proposal. There is no server, so no alert is connected and none was fired. The thresholds marked *measured* come from the [load report](../09_Execution/19_Load_and_Query_Report.md); the others are estimates to be set again after two weeks of staging.

**P1** wakes the person on call, day and night, answer within 15 minutes. **P2** goes to the channel, on the same working day.

## Security

Every line of the log is JSON. These have a field `security_event`, and the rule is on that field.

| Alert | Rule | | Why |
| --- | --- | --- | --- |
| Another nursery's data was asked for | One line `SEC-PERM-003` | P1 | It never happens in normal use |
| The audit log is not intact | One line `SEC-PLAT-003`. It is also emailed to `KF_ONCALL_EMAIL` | P1 | It never happens in normal use |
| The nightly audit check did not run | No finished job in `audit-chain` for 26 hours | P2 | An alarm that is silent looks like good news |
| A session token was used twice | One line `SEC-TOKEN-002` | P2 | One can be a browser with an old copy. The session is closed anyway |
| The same, many | 5 in 10 minutes | P1 | Several people at once is an attack, or a defect that signs people out |
| Refused pickups | More than 10 in 15 minutes over all nurseries, or more than 5 in one hour with `blocked: false` | P1 | The nursery is always told by itself. This is for a defect in the lists. An estimate |
| Failed sign-ins | More than 20 lines `SEC-AUTH-002` with the same `from` in 10 minutes | P2 | RBAC §7. `from` stands for the address and does not show it: the audit log has the address, under the same `trace_id`. Many people of one nursery can share an address. An estimate |

## Service

| Alert | Rule | | Why |
| --- | --- | --- | --- |
| Down | `GET /api/v1/health/live` and the sign-in page fail 3 times, a minute apart, **from outside** | P1 | A deployment takes less than 3 minutes |
| Not ready | `GET /api/v1/health/ready` is 503 for 3 minutes | P1 | Database, Redis or storage. The log names which |
| Errors | More than 2% of requests are 5xx for 5 minutes, and at least 20 of them | P1 | The load test had none (*measured*) |
| Slow | p95 over 600 ms for 15 minutes between 7 and 10 in the morning (Cairo) | P2 | The target is 300 ms, twice that is felt at the gate |
| No worker | `kf:system:heartbeat` is not in Redis | P1 | It is gone after 3 minutes without a worker. Safety alerts go through it |
| Certificate | Fewer than 14 days left | P2 | It renews 30 days before, so 14 means that failed |

## Queues

| Alert | Rule | | Why |
| --- | --- | --- | --- |
| A job failed for good | A line `job failed` with `dead: true` | P2 | None is normal |
| The same, for safety | The same in `mail` or `notifications`, or a line `a safety alert was not delivered` | P1 | A parent or a manager does not know about a child |
| Events wait | More than 500 in `outbox` or `domain-events` for 5 minutes | P1 | 113 on a normal morning, 168 in a burst, gone in 2 seconds (*measured*, 25 nurseries) |
| Others wait | More than 1,000 in one queue for 15 minutes | P2 | An estimate. An invoice run is one job for each nursery |

## Data

| Alert | Rule | | Why |
| --- | --- | --- | --- |
| The log is not saved | `pg_stat_archiver.last_archived_time` older than 10 minutes, or `failed_count` grows | P1 | At most 15 minutes may be lost |
| No backup | No base backup and dump for 26 hours | P1 | Nightly, and 2 hours to spare |
| Disk | 80% full, P1 at 90% | P2 | SAD §11. A database on a full disk stops |
| Memory of Redis | 75% of `maxmemory`, with `noeviction` | P2 | Redis holds the queues, so it must not drop keys |
| Database connections | 80% of `max_connections` for 5 minutes | P2 | Without a free one, requests get 503 |
| Cost of AI | A line `AI cost above the threshold` | P2 | `KF_AI_COST_ALERT_USD` a day |

## To build with the server

- [ ] A collector that keeps the log for 30 days and makes rules on fields (Loki, or what the host has). It lies in the same country as the data
- [ ] Uptime Kuma or similar, **at another provider**
- [ ] node, PostgreSQL and Redis exporters. Queue lengths are lists in Redis (`kf:q:<queue>:wait`), so the Redis exporter reads them. The API has no `/metrics`
- [ ] Sentry, with no personal data in the events, or without Sentry at first
- [ ] Fire each alert once by hand and note the date here, with who got it and after how long
- [ ] A check once a week that the alerting itself works
