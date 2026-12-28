# `modules/platform` — PlatformAdmin

**Domain Model:** Part 2 §2.1 Platform Core (tenant lifecycle) and §2.13 Audit (break-glass)
**SAD:** §3.1 Module Map, row **PlatformAdmin** — Tenant lifecycle ops, subscription administration, break-glass access, platform health.

Nurseries are provisioned and listed here (`KF-S1-TENANT-008`). Break-glass, plan
administration and suspension arrive in Sprint 7.

Provisioning is one transaction in the new tenant's own context, because row-level
security lets an organization be inserted only under its own id. The id is derived from
the caller, the `Idempotency-Key` and the body. A repeated request that Redis has
forgotten therefore runs into the same id, and the owner gets a new link.

Not done yet, because what they need does not exist:

- The tenant's template data is its settings. The fee-plan skeleton (Domain Part 8)
  comes with the fee plans in Sprint 6.
- `TenantProvisioned` is not published. The outbox arrives with `KF-S2-CHILD-012`
  (DISC-031); until then the audit entry `TENANT-PROVISIONED` is the record.

The module depends on Tenancy and IdentityAccess, and nothing depends on it. Platform
staff see `organizations` and nothing inside a tenant.
