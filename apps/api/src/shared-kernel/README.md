# `shared-kernel/` — SharedKernel

**Domain Model:** Part 1 (strategic DDD — the shared kernel), Part 6
(multi-tenant design: tenant context) and Part 7 (audit strategy).
**SAD:** §3.1 Module Map, row **SharedKernel**; §3.2 rule 3 — the kernel is
minimal and frozen-by-review, additions require an ADR, and it holds no
business logic.

| Folder      | What                                                                                    | Task                    |
| ----------- | --------------------------------------------------------------------------------------- | ----------------------- |
| `tenancy/`  | AsyncLocalStorage tenant context + Prisma RLS extension                                 | KF-S0-RLS-001 / ADR-010 |
| `config/`   | zod-validated, fail-fast environment                                                    | KF-S0-API-001           |
| `logging/`  | pino JSON logs, `trace_id`, `tenant_id`, PII redaction                                  | KF-S0-API-001           |
| `errors/`   | `AppError` + global RFC 7807 filter over the `@kf/contracts` catalog                    | KF-S0-API-001           |
| `http/`     | global `ValidationPipe` → `422 VALIDATION_FAILED`; Redis rate limiter by tier           | KF-S0-API-001           |
| `auth/`     | `@ApiContract` + guard pipeline (auth → tenant → permission → scope); IAM provides auth | KF-S0-API-001           |
| `audit/`    | `AuditWriter` port, per-tenant hash chain, PII-minimized diff, actor/trace interceptor  | KF-S0-API-004           |
| `database/` | runtime Prisma client on the `pg` driver adapter                                        | KF-S0-API-001           |
| `redis/`    | ioredis client for readiness; `redis-keys.ts` namespaced key builder                    | KF-S0-API-001/002       |
| `queue/`    | BullMQ registry, retry policy, per-queue DLQ, `system-heartbeat` demo queue             | KF-S0-API-002           |
| `storage/`  | S3 reachability probe                                                                   | KF-S0-API-001           |
| `health/`   | `/health/live`, `/health/ready`                                                         | KF-S0-API-001           |
| `openapi/`  | Swagger emission, boot-time route assertion, diff against `@kf/contracts`               | KF-S0-API-001           |

## The nightly check of the audit log (`KF-S7-PLAT-006`)

`ChainCheck` reads every chain at 02:00 UTC, compares it with the anchor of the night before, and
writes a new one to the bucket `KF_ANCHOR_S3_*`: `chains/<nursery or platform>/latest.json`, and one
file for each day.

- **The bucket has to be out of reach** of whoever can change the database or its backups: another
  provider or account, credentials of its own, and versions or an object lock. The configuration
  refuses the bucket of the media and that of the backups.
- **When it fails** (`SEC-PLAT-003`): an error line in the log with `alert`, an email to
  `KF_ONCALL_EMAIL`, an entry in the platform's own chain, and a job in the dead-letter queue. It
  comes again every night until the cause is gone. Change nothing in the database, keep a copy of
  it, and compare it with the last backup before the anchor of the day that still fits.
- `the first anchor of this chain` in the log is right for a new nursery only. For an old one,
  somebody removed its anchor.

| Reason               | What happened                                          |
| -------------------- | ------------------------------------------------------ |
| `ROW_HASH_MISMATCH`  | The entry was changed                                  |
| `PREV_HASH_MISMATCH` | The entry before it was replaced                       |
| `SEQUENCE_MISMATCH`  | An entry is missing or was inserted                    |
| `HEAD_MISMATCH`      | The end was cut off, or the whole chain computed again |
