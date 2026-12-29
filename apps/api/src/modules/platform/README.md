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

## Flags (`KF-S7-PLAT-003`)

The flags are in the code (`modules/tenancy/domain/flags.ts`); the database holds only what somebody
changed. A kill switch that is off globally is off for everybody. A change shows within 30 seconds.
Only the platform context can write `feature_flags`.

## Health (`KF-S7-PLAT-004`)

`TenantStates` opens a context for one nursery after the other, and reads counts only. Whoever adds
a field there adds something that platform staff see without a grant, so it may name no person and no
amount. Requests and errors are counted in Redis (`TenantTraffic`) and are gone after a day.
