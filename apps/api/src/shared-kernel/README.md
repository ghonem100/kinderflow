# `shared-kernel/` — SharedKernel

**Domain Model:** Part 1 (strategic DDD — the shared kernel), Part 6
(multi-tenant design: tenant context) and Part 7 (audit strategy).
**SAD:** §3.1 Module Map, row **SharedKernel**; §3.2 rule 3 — the kernel is
minimal and frozen-by-review, additions require an ADR, and it holds no
business logic.

| Folder      | What                                                                                        | Task                    |
| ----------- | ------------------------------------------------------------------------------------------- | ----------------------- |
| `tenancy/`  | AsyncLocalStorage tenant context + Prisma RLS extension                                     | KF-S0-RLS-001 / ADR-010 |
| `config/`   | zod-validated, fail-fast environment                                                        | KF-S0-API-001           |
| `logging/`  | pino JSON logs, `trace_id`, `tenant_id`, PII redaction                                      | KF-S0-API-001           |
| `errors/`   | `AppError` + global RFC 7807 filter over the `@kf/contracts` catalog                        | KF-S0-API-001           |
| `http/`     | global `ValidationPipe` → `422 VALIDATION_FAILED`                                           | KF-S0-API-001           |
| `auth/`     | `@ApiContract` + guard pipeline (auth → tenant → permission → scope), placeholders until S1 | KF-S0-API-001           |
| `audit/`    | `AuditWriter` port, per-tenant hash chain, PII-minimized diff, actor/trace interceptor      | KF-S0-API-004           |
| `database/` | runtime Prisma client on the `pg` driver adapter                                            | KF-S0-API-001           |
| `redis/`    | ioredis client for readiness; `redis-keys.ts` namespaced key builder                        | KF-S0-API-001/002       |
| `queue/`    | BullMQ registry, retry policy, per-queue DLQ, `system-heartbeat` demo queue                 | KF-S0-API-002           |
| `storage/`  | S3 reachability probe                                                                       | KF-S0-API-001           |
| `health/`   | `/health/live`, `/health/ready`                                                             | KF-S0-API-001           |
| `openapi/`  | Swagger emission, boot-time route assertion, diff against `@kf/contracts`                   | KF-S0-API-001           |
