# Development guide

How to set up KinderFlow, run every test tier, and make the common kinds of change. For how the system fits together, read the [architecture overview](./architecture-overview.md) first.

## Setup

You need:

- **Node.js 22 or newer**, selected explicitly. With nvm, run `nvm install 22 && nvm use 22`; nvm may have no default version.
- **pnpm 9.15.9**, pinned in `package.json`. `corepack enable` picks it up. Another major version rewrites the lockfile.
- **Docker** with Compose v2.
- **bash**. On Windows use Git Bash or WSL.

```bash
git clone https://github.com/ghonem100/kinderflow.git && cd kinderflow
corepack enable
pnpm install
scripts/dev-setup.sh             # starts the services, creates .env, migrates, seeds, prints URLs
pnpm build
pnpm --filter @kf/api dev
```

`curl localhost:3000/api/v1/health/ready` answers 200 when PostgreSQL, Redis and storage are reachable.

A first `pnpm install` on a Windows volume has taken more than 10 minutes; a warm one takes seconds.

If a port is taken, `dev-setup.sh` names the variable to change in `.env`. Update the URLs in the same file too, because nothing recomputes them. Services, ports and database roles: [`infrastructure/compose/README.md`](../infrastructure/compose/README.md).

### The first account

No endpoint creates platform staff, so the first one is invited from the command line:

```bash
openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 | base64 | tr -d '\n'
# put the output in .env as KF_JWT_PRIVATE_KEY, then restart the API
set -a; . ./.env; set +a
pnpm --filter @kf/api start:worker &   # sends the email
node apps/api/dist/invite-platform-admin.js you@example.test "Your Name"
```

The invitation arrives in Mailpit. A SUPER_ADMIN then creates nurseries in the platform console, and each owner gets an invitation of their own. In a deployment, run the same command in the API container. `node apps/api/dist/invite-owner.js <nursery code> <email> <name>` sends the first owner of a nursery another invitation, until one has signed in; the page of the nursery in the platform console does the same.

A SUPER_ADMIN and an OWNER need an authenticator app on a phone, also in development: the first sign-in shows the QR code to scan. Without the phone and the recovery codes, `node apps/api/dist/reset-second-factor.js you@example.test` takes the app off the account, and the next sign-in sets up a new one. In a deployment, make sure first that it is they who ask.

## Daily commands

| Command | What it does |
| --- | --- |
| `pnpm --filter @kf/api dev` | API with recompile and restart on change |
| `pnpm --filter @kf/web dev` | Web app on port 3001. Without an API, pick a role at `/stub-login?role=TEACHER` ([web README](../apps/web/README.md)) |
| `pnpm --filter @kf/api start:worker` | Queue worker, after `pnpm build`. Export the variables first: `set -a; . ./.env; set +a` |
| `pnpm verify` | Build, types, unit tests, lint-rule tests, migration and boundary gates |
| `pnpm exec eslint .` | Lint. CI runs it separately from `verify` |
| `scripts/dev-setup.sh --down` | Stop the services, keep the data |
| `scripts/dev-setup.sh --reset` | **Deletes all local data**, then rebuilds |

Run turbo only through pnpm scripts. `npx turbo` makes each task download pnpm again, and one network error fails the build.

## Tests

| Tier | Command | Needs |
| --- | --- | --- |
| Unit and contract | `pnpm test` | Nothing |
| Gate fixtures | `pnpm lint:rules`, `pnpm test:migration-lint`, `pnpm test:boundaries` | Nothing |
| API against its spec | `pnpm --filter @kf/api openapi:check` | A build |
| Generated contract files | `pnpm --filter @kf/contracts generate:check` | Nothing |
| Tenant isolation | `pnpm test:isolation` | A build, PostgreSQL |
| Auth, tenancy, platform and every role against every endpoint, over HTTP | `pnpm --filter @kf/api test:auth` | A build, PostgreSQL, Redis, Mailpit |
| Queues | `pnpm --filter @kf/api test:queue` | A build, PostgreSQL, Redis |
| Audit chain | `pnpm --filter @kf/api test:audit` | A build, PostgreSQL |
| Browser, with accessibility checks | `pnpm --filter @kf/web test:e2e` | A build, Chromium (`pnpm --filter @kf/web exec playwright install chromium`) |
| All API suites with services | `pnpm --filter @kf/api test:integration` | A build, PostgreSQL, Redis |

The suites that need services read `.env` or the default ports. Isolation, audit and migration tests create their own scratch database and drop it.

**Run the isolation suite before you push** any change to a table, a policy or an endpoint. To see it catch a leak, run `KF_ISOLATION_VERIFY_LEAK=1 pnpm --filter @kf/api test:isolation`; it must fail and name `kf_isolation_deliberate_leak`. Details: [harness README](../apps/api/test/isolation/README.md).

CI runs all of this again on every pull request, because local hooks can be skipped. With a warm cache the CI workflow took about 50 seconds on 2026-12-28 (jobs run in parallel).

## Changing the database

1. Edit `apps/api/prisma/schema.prisma`. Mark every model `/// @kf-tenancy tenant-scoped` or `/// @kf-tenancy global`.
2. Run `node tooling/tenancy-manifest/generate.mjs`.
3. Generate the SQL from the schema change. `prisma migrate dev` does not work here: it wipes its shadow database, including the `uuid_generate_v7()` function that provisioning installs.

   ```bash
   git show origin/main:apps/api/prisma/schema.prisma > /tmp/before.prisma
   pnpm --filter @kf/api --silent exec prisma migrate diff \
     --from-schema /tmp/before.prisma --to-schema prisma/schema.prisma --script
   ```

   Save it as `apps/api/prisma/migrations/<YYYYMMDDHHMMSS>_<mnnn_name>/migration.sql`.
4. Put the policy annotation on the line directly above each `CREATE TABLE`, and add the hand-written RLS block below the generated SQL. Copy [fixture 21](../tooling/migration-lint/__fixtures__/21-prisma-generated-shape.sql). Nothing may sit between the annotation and the table. Never write the annotation marker in ordinary comments.
5. Add the table to `TABLE_FIXTURES` in `apps/api/test/isolation/coverage.mjs`.
6. Run `pnpm lint:migrations`, `pnpm --filter @kf/api migrate`, `pnpm --filter @kf/api test:integration`.

Three rules:

- Never edit a migration that has reached `main`. Write a new one, and expand before you contract.
- Never drop or disable a policy in a migration. The linter rejects it.
- Extensions and roles do not belong in migrations. They live in `infrastructure/postgres/bootstrap.sql`.

`pnpm lint:migrations` fails when it finds no migrations at all. That is deliberate: a green check over zero files proves nothing. The repository has migrations, so on a normal clone it passes.

## Adding an endpoint

- [ ] The endpoint is in the [API Contract](./05_API_Design/API_Contract_KinderFlow.md). If it is not, or the contract looks wrong, register a discrepancy; do not invent it.
- [ ] Write the path in `packages/contracts/paths/` with `x-permission-code`, `x-rate-limit-tier`, `x-audit-events` and `x-idempotency`. Use only codes that exist in `permissions.ts` and `errors.ts`.
- [ ] Run `pnpm --filter @kf/contracts generate` and commit the output.
- [ ] Build it inside its module: `domain/`, `application/`, `infrastructure/`, `presentation/`. No tenant handling in repositories ([ADR-010 §5](./Decisions/ADR-010_RLS_Integration_Pattern.md)).
- [ ] Put `@ApiContract` on the route. The app does not boot without it.
- [ ] Declare its scope: `fromContract(OPERATIONS, 'opId', { scope: 'branch' })`. The values are explained at `RouteScope` in `shared-kernel/auth/access.ts`.
- [ ] Filter lists by `accessOf(req)`. For one record by id, answer a missing or out-of-scope record with `CrossTenantTripwire.notFound(table, id)`. For a branch id in the body, call `access.requireBranch(id)`.
- [ ] Emit the audit events the spec lists.
- [ ] Add an `ENDPOINT_PROBES` entry to the isolation suite, and tests for the roles that must be refused.
- [ ] Run `pnpm build`, `pnpm --filter @kf/api openapi:check`, `pnpm test:isolation`.

## Adding a component

- [ ] The component is specified in the [Design System §05](./06_UI_UX/Design_System_KinderFlow.md).
- [ ] Colors, spacing and sizes come from `@kf/tokens`. Raw hex and `px` values fail lint.
- [ ] Use logical utilities: `ps-4`, not `pl-4`; `text-start`, not `text-left`. The full list is in [`configs/README.md`](../configs/README.md).
- [ ] Every state exists: hover, focus, disabled, loading, error, empty.
- [ ] Checked in Arabic RTL and English LTR, light and dark, with a keyboard, at WCAG 2.1 AA contrast.
- [ ] Arabic and English screenshots are in the pull request.

## Branches, commits, pull requests

- Short-lived branches from `main`, under three days: `feat/kf-s1-auth-003-login`. One task per pull request, squash-merged. Releases are tags.
- Conventional Commits with a scope from `commitlint.config.mjs`: `feat(iam): add login endpoint`. Task ids go in the text, not the scope.
- When you change a shared package in a way another package would notice, run `pnpm exec changeset`.
- Done means the [Definition of Done](./09_Execution/15_Definition_of_Done.md). A wrong gate is fixed in its own pull request, never disabled.

The pre-commit hook lints and formats staged files, then type-checks. It took 11 to 17 seconds when measured. It never formats `docs/`, because those documents are controlled by hand.

## House style and known traps

- **Formatting is settled:** 100 columns, single quotes, semicolons, trailing commas, LF. The only Prettier config is `configs/prettier/index.json`.
- **Never write a glob such as `foo-*/` inside a `/** */` comment.** The `*/` ends the comment and the file fails with an unhelpful `SyntaxError`. Write `foo-…` instead.
- **Zero rows and no error usually means RLS.** An `UPDATE` or `DELETE` without a tenant context matches nothing and stays silent ([ADR-010 §7.1](./Decisions/ADR-010_RLS_Integration_Pattern.md)). Assert the affected row count.
- **`git fsck` reports dangling commits.** They are leftovers of lint-staged's backup stash, harmless, and `git gc` removes them in time.
- **New dependencies** need an approved document that names them, and must pass `pnpm audit --audit-level high`.
