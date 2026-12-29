# First deployment

From an empty server to the first nursery (`KF-S8-OPS-001`, `-003`). Do it on staging first, then the same on production. Nothing here was run on a real server yet; the images, the migration job and the start in production mode run in CI (job `images`) with every change.

## 1. Decide before buying

- [ ] **Region** (F4). Children's data outside Egypt needs a licence of the Personal Data Protection Centre for transfers. The lawyer answers this **first**, because it decides the provider
- [ ] Provider of the server, and **another** one for backups, and for the anchors of the audit log
- [ ] Domain. Three names: the app, the storage (`media.…`), the monitoring
- [ ] Email provider that delivers in Egypt, with SPF, DKIM and DMARC on the domain
- [ ] Who has access: two people, each with an account of their own and a second factor. Nobody shares one

A start for the pilot (up to 10 nurseries): 4 cores, 8 GB of memory, 160 GB SSD for production, half of that for staging. An estimate from the load test on one machine; measure again on staging.

## 2. Server

- [ ] SSH with keys only, a firewall that opens 22 (own addresses), 80 and 443, automatic security updates
- [ ] PostgreSQL 16 and Redis 7 are not reachable from the internet
- [ ] PostgreSQL with `shared_preload_libraries=pg_stat_statements`. Redis with `appendonly yes` and `maxmemory-policy noeviction`
- [ ] Coolify, with a second factor. Its settings are exported to the password safe
- [ ] **Each part is an application of its own from an image, not one Compose project.** Coolify replaces a container without a gap only for those; for Compose it stops the old one first ([Coolify, rolling updates](https://coolify.io/docs/applications/deployments/rolling-updates)). No fixed container name and no published port, or it falls back to stopping first

## 3. Parts

| Part | Image | Command | How many |
| --- | --- | --- | --- |
| Migration, before each deployment | `apps/api/Dockerfile`, target `migrate` | its own | 1, then it ends |
| API | `apps/api/Dockerfile` | its own | 2 |
| Worker | the same image | `node dist/worker.js` | 1 |
| Web | `apps/web/Dockerfile` | its own | 1, later 2 |

The browser speaks to the web app only, which passes `/api/v1` on. The storage needs a public name of its own.

Once, as the superuser: `infrastructure/postgres/bootstrap.sh` with four new passwords.

## 4. Variables

`.env.example` explains each one. A process that misses a required one does not start and says which.

| Variable | For |
| --- | --- |
| `KF_DATABASE_URL` | API and worker, role `kf_api` |
| `KF_DATABASE_MIGRATION_URL` | Migration only, role `kf_migrator` |
| `KF_REDIS_URL` | API and worker |
| `KF_JWT_PRIVATE_KEY`, `KF_FIELD_KEYS` | API and worker. New for each environment. **Put `KF_FIELD_KEYS` in the safe before the first child is entered** |
| `KF_S3_*`, `KF_S3_BUCKET_MEDIA` | API and worker. A private bucket that lets the web origin upload (CORS: `PUT`, `GET`) |
| `KF_ANCHOR_S3_*` | API and worker. Another provider. Turn on object lock there, if it has it |
| `KF_SMTP_*` | API and worker |
| `KF_WEB_ORIGIN` | API and worker. `https://…`, without a slash at the end |
| `KF_ONCALL_EMAIL` | API and worker |
| `KF_TRUSTED_PROXY_HOPS` | API. The number of proxies in front, the web app included. **Wrong means that all users share one limit, or that anybody can write their own address** |
| `KF_VAPID_*` | API and worker, for push |
| `KF_API_URL`, `KF_MEDIA_ORIGIN` | Web. Without the second, photos are blocked |

- [ ] `KF_WEB_STUB_AUTH` is **not** set
- [ ] `KF_AI_PROVIDER=none` until the zero-retention agreement is signed
- [ ] Production and staging share no secret. Compare `sha256sum` of each pair, never the values

## 5. Backups

[Restore runbook](Restore_Runbook.md), section 4. A tool does it better than scripts. Proposal: **pgBackRest 2.60**, which saves the log and the base backups encrypted to S3 and restores to a moment. Its maintainer stopped in April 2026 and sponsors took it over in May ([news](https://pgbackrest.org/news.html)), so look at that again before choosing; WAL-G is the alternative. Coolify's own scheduled backups are dumps, which alone lose up to a day.

- [ ] First backup, then at once a restore on staging, before the first nursery
- [ ] The key of the backups found and used by somebody other than who made it

## 6. Pipeline

- [ ] CI pushes images to a registry, named by commit. Staging deploys each merge to `main`
- [ ] Production deploys the same image after a person approved it (GitHub environment `production` with required reviewers)
- [ ] The ruleset of `main` requires all jobs of CI and Security
- [ ] A deployment that is broken on purpose: the health check fails, the old container stays

## 7. Is it right?

1. `GET /api/v1/health/ready` gives 200, from outside, over HTTPS.
2. `curl -I` on the sign-in page shows `strict-transport-security` and `content-security-policy`.
3. From another address, `/api/v1/health/live` twenty times. In the log the address is that of the caller, not of the proxy.
4. `node dist/invite-platform-admin.js <email> <name>` in the API container. The email comes, the link opens, and the authenticator app is set up. This shows that worker, email and `KF_WEB_ORIGIN` are right.
5. Make a nursery for tests, sign in as its owner, add a child with a photo. The photo shows. This shows that storage and `KF_MEDIA_ORIGIN` are right.
6. Install the app on a phone from the browser and allow notifications. Publish a daily report, and the push comes.
7. Turn the tablet's network off, record an arrival at the gate, turn it on again. The arrival is there once.
8. Page Health in the platform console: no queue waits, none failed.
9. The next morning: the anchors of the night are in their bucket, and the backup in its own.
10. Every alert in [Alerts](Alerts.md) was fired once.

## 8. Going back

The images of the last three releases stay. Going back is choosing the one before in Coolify. The database never goes back: a migration only adds, and what it replaces is removed in a later release.
