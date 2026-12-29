# `modules/platform` — PlatformAdmin

**Domain Model:** Part 2 §2.1 Platform Core (tenant lifecycle) and §2.13 Audit (break-glass)
**SAD:** §3.1 Module Map, row **PlatformAdmin** — Tenant lifecycle ops, subscription administration, break-glass access, platform health.

The module depends on Tenancy and IdentityAccess, and nothing depends on it.

## Provisioning (`KF-S1-TENANT-008`)

One transaction in the new tenant's own context, because row-level security lets an organization
be inserted only under its own id. The id is derived from the caller, the `Idempotency-Key` and the
body. A repeated request that Redis has forgotten therefore runs into the same id, and the owner
gets a new link.

## Closing and reopening (`KF-S7-PLAT-001`)

| Step               | From                                 | To                 |
| ------------------ | ------------------------------------ | ------------------ |
| `suspend`          | `PROVISIONING`, `ACTIVE`, `PAST_DUE` | `SUSPENDED`        |
| `request-deletion` | the same, and `SUSPENDED`            | `PENDING_DELETION` |
| `reactivate`       | `SUSPENDED`, `PENDING_DELETION`      | `ACTIVE`           |

- Every step ends all sessions in its own transaction. A sign-in under way holds a shared lock that
  the step waits for, so nobody comes in beside it.
- `parent_read_only_days` lets guardians sign in and read. Their access token says `rdo`, and
  `TenantContextGuard` refuses them everything but reading and signing out. An account that is also
  staff stays out.
- **Nothing deletes anything.** `purge_after` is only a date. What acts on it comes after the MVP.
- Reminders and late fees stop while a nursery is closed (`due_invoice_tenants`).
- The audit entry `SEC-PLAT-002` is in the log of the nursery, with the reason, and the owners get
  an email.

## Break-glass (`KF-S7-PLAT-002`, BR-17)

Platform staff have no tenant, so every route of a nursery answers them 404. A grant opens one nursery
to the person who asked, for 15 minutes to 4 hours, to read only.

1. `POST /platform/break-glass` writes the grant, `SEC-PLAT-001` and the event `BreakGlassAccessed` in one
   transaction of the nursery. The worker tells the owners in the app (`SECURITY`, which cannot be
   switched off) and by email, with the reason.
2. A request names the grant in `X-Break-Glass`. `TenantContextGuard` looks it up by its id and the
   caller, and takes the tenant from the row. The request goes on with `BREAK_GLASS_PERMISSIONS`
   (`shared-kernel/auth/break-glass.ts`), which is RBAC §3 "R (bg)" without the content of conversations.
   Anything but GET is refused.
3. `AuditContextInterceptor` writes `BREAK-GLASS-READ` before the handler runs. Every entry of the
   request carries `break_glass_id`, which is part of its hash.
4. Every unit of work sets `app.tenant_id` from the row of the grant, if it is still open. So one that
   ends in the middle of a request stops the next look at the database, and nobody has to sign in again.

Nothing runs when a grant expires: the entry of its opening says when it ends. A trigger keeps the row
as it was given. A link to a file that was read under a grant works until it expires by itself.

## Flags (`KF-S7-PLAT-003`)

The flags are in the code (`modules/tenancy/domain/flags.ts`); the database holds only what somebody
changed. A kill switch that is off globally is off for everybody. A change shows within 30 seconds.
Only the platform context can write `feature_flags`.

## Health (`KF-S7-PLAT-004`)

`TenantStates` opens a context for one nursery after the other, and reads counts only. Whoever adds
a field there adds something that platform staff see without a grant, so it may name no person and no
amount. Requests and errors are counted in Redis (`TenantTraffic`) and are gone after a day.
