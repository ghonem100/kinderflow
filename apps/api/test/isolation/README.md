# Tenant isolation harness (KF-S0-RLS-003)

Tries to cross the tenant boundary for every tenant table and every OpenAPI operation, and fails the build if it can, or if something tenant-scoped has no coverage. It is release-blocking (Blueprint §8).

## Run it locally

```bash
cp .env.example .env                       # once
docker compose --env-file .env -f infrastructure/compose/dev.yml up -d --wait postgres
pnpm build
pnpm test:isolation                        # or: pnpm --filter @kf/api test:isolation
```

Each suite creates its own scratch database (`kf_iso_*`), bootstraps it with `infrastructure/postgres/bootstrap.sql`, applies the migrations and seed as `kf_migrator`, and drops it at the end. Nothing touches `kf_dev`. The run fails, rather than skips, when PostgreSQL is unreachable.

To see the harness catch a leak: `KF_ISOLATION_VERIFY_LEAK=1 pnpm --filter @kf/api test:isolation` must go red, naming `kf_isolation_deliberate_leak`.

## What it checks

As `kf_api` (never a superuser or `BYPASSRLS` role), with one fixture row per tenant A and B:

| ID      | Check                                                                                                   | Expect                                                      |
| ------- | ------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| S1 / S2 | RLS enabled / FORCED                                                                                    | both true                                                   |
| S3      | a `FOR ALL` policy reads `app.tenant_id`; no permissive policy ignores it                               | —                                                           |
| P1      | read with no tenant context, fresh and reused connection                                                | 0 rows (22P02 on a reused connection also counts as closed) |
| P2      | tenant A reads its own row                                                                              | ≥ 1 (else the rest is vacuous)                              |
| P3      | tenant A reads anything else                                                                            | 0 rows                                                      |
| P4 / P5 | tenant A updates / deletes tenant B rows                                                                | 0 rows affected                                             |
| P6      | tenant A inserts a tenant B row                                                                         | rejected, 42501                                             |
| P7      | tenant A moves its row to tenant B                                                                      | rejected, 42501                                             |
| S4      | partitions of the table grant nothing to a runtime role                                                 | none                                                        |
| P8      | a platform context (`app.platform`) sees platform rows only; it can list `organizations`, not change it | 0 tenant rows                                               |
| A1      | append-only tables: direct INSERT / UPDATE / DELETE                                                     | refused, no privilege                                       |
| T1–T3   | global tables with a nullable `tenant_id` override (`feature_flags`)                                    | no other tenant's override visible or writable              |
| G1 / G2 | probing role is plain `kf_api`; `app.tenant_id` does not survive COMMIT                                 | —                                                           |

Endpoints: every operation whose `x-permission-code` is a real permission must have a probe (expects 404 and `SEC-PERM-003`, for every role, in both directions) or a written exemption. `public` and `authenticated` operations carry no tenant authority.

`harness-sensitivity.integration.mjs` points the same harness at `fixtures/sensitivity.sql`: one correct table that must pass and one table per kind of mistake that must fail with its name. That is the proof the harness can fail.

## Adding a tenant table

1. Annotate the model `/// @kf-tenancy tenant-scoped` and regenerate the manifest (`node tooling/tenancy-manifest/generate.mjs`).
2. Give the table RLS + FORCE + the `TENANT_STANDARD` policy in its migration (the migration linter enforces the annotation).
3. Add an entry to `TABLE_FIXTURES` in `coverage.mjs`, parents before children. `row(tenantId, refs)` returns one valid row; use `refs.<parent_table>.id` for foreign keys and `uniq()` for unique columns.

A table that also holds platform rows (NULL tenant) sets `platformRow: true`. The tenant root, `organizations`, sets `tenantColumn: 'id'` and `platformRegistry`. An append-only table sets `appendOnly`, which returns the call to its insert function.

Skip step 3 and the harness fails with `has no isolation fixture`. Skip step 1 and it fails with `does not mark it tenant-scoped`.

A global table that carries per-tenant override rows goes in `TWO_TIER_FIXTURES` instead.

## Adding an endpoint

Add an `ENDPOINT_PROBES` entry keyed by `operationId` that calls the endpoint as `caller` against a `victim`-tenant resource and returns `{ status, tripwire }`. If the operation cannot name another tenant's resource at all, add an `ENDPOINT_EXEMPTIONS` entry that says why. No probes exist yet because no endpoint serves requests before KF-S0-API-001.
