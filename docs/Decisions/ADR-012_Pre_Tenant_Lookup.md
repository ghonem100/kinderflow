# ADR-012 — Lookups Before the Tenant Is Known

**Status:** Accepted · 2026-12-28 · Relates to: ADR-008, ADR-010, RBAC §1.1 · Task: KF-S1-AUTH-001
**Numbering:** ADR-011 stays reserved for the hosting decision.

## Context
Every tenant table is filtered by `app.tenant_id`, and `kf_api` cannot bypass that. Two places need an answer across tenants:

1. **Login.** It has an email address and perhaps a nursery slug. The same address may exist in several tenants, so the tenant has to be found first.
2. **The cross-tenant tripwire.** `SEC-PERM-003` fires when someone asks for another tenant's record. Under RLS that record looks the same as one that does not exist.

## Decision
A role, `kf_resolver`, that cannot log in and is a member of nothing. It owns a small number of `SECURITY DEFINER` functions.

- It has `SELECT` on named columns only, and a `FOR SELECT TO kf_resolver` policy on the tables it reads. It has no write privilege.
- Each function returns the least that answers its question: ids, or a boolean. Never a name, a password hash or a status.
- `kf_api` may execute the functions. It cannot become the role.
- The caller then opens that tenant's own unit of work (`withTenant`) and reads the rest there, under the normal policies.

The functions are `auth_login_candidates(email, slug)` here, and the tripwire's boolean with `KF-S1-IAM-002`.

## Alternatives Considered
- **`BYPASSRLS` for a second connection.** One mistake there exposes every table and column. Rejected by ADR-008.
- **A global directory table of addresses.** A second copy of personal data to keep in step and to erase, readable by the ordinary role.
- **Make the slug mandatory at login.** Simple, but parents do not know a slug, and it does not solve the tripwire.

## Consequences
(+) The whole cross-tenant surface is a short list of functions, each reviewable on one screen.
(+) The isolation harness still holds for every runtime role: it counts the policies that reach one, and a separate test pins what `kf_resolver` may read.
(−) An existing database must re-run `bootstrap.sql` before migration M-003, because the migration chain cannot create roles.
(−) A new function here widens the surface. It needs the same review as a policy change.
