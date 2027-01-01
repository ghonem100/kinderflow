# 02 — Architecture / Implementation Discrepancy Register

| Field | Value |
|-------|-------|
| Document | Discrepancy Register (Phase 9) |
| Version | 1.0 |
| Date | 2026-08-10 |
| Rule | **Nothing here is fixed in Phase 9.** Each entry states a recommended resolution and the task that will execute it. Silent modification of either the repository or the approved documents is forbidden |
| Baseline | `01_Implementation_Baseline.md` — zero code exists, so every discrepancy is document-vs-document or document-vs-scaffold |

Severity scale: **P0** blocks Sprint 0 · **P1** must resolve within Sprint 0–1 · **P2** resolve before beta · **P3** cosmetic/housekeeping.

---

## DISC-001 — Repository layout: scaffold vs. approved monorepo

| Field | Content |
|---|---|
| Document | Engineering Blueprint §1; Sprint 0 Guide §1.2 |
| Current implementation | Root folders `backend/`, `frontend/`, `mobile-parent/`, `mobile-teacher/`, `infrastructure/`, `scripts/` (all empty, `.gitkeep` only) |
| Approved design | pnpm monorepo: `apps/api`, `apps/web`, `packages/{contracts,tokens,ui,i18n,shared}`, `configs/`, `tooling/`, `infrastructure/`, `scripts/`, `docs/`. `mobile-parent`/`mobile-teacher` reserved but empty until V2 (ADR-009) |
| Impact | Low technically (no code to move), high if unaddressed — engineers could start work in the wrong tree and violate boundary rules from day one |
| Recommended resolution | Execute Blueprint §1 layout during `KF-S0-INFRA-002`; convert `backend/` → `apps/api`, `frontend/` → `apps/web`; keep `mobile-*` folders with a README stating "V2 — ADR-009, intentionally empty" |
| ADR required | No — Blueprint §1 already approved this layout |
| Priority | **P0** |

## DISC-002 — README describes the superseded structure

| Field | Content |
|---|---|
| Document | Root `README.md` vs. Engineering Blueprint §1 |
| Current implementation | README's "Repository Structure" table lists `backend/`, `frontend/`, `mobile-parent/`, `mobile-teacher/` as the architecture |
| Approved design | Monorepo layout (DISC-001); README should be the quickstart + workspace map per Sprint 0 Guide §9 |
| Impact | **Escalated 2026-08-10 (after `KF-S0-INFRA-002`):** the README no longer merely describes a superseded layout — it points at `backend/` and `frontend/`, directories that have been deleted. It is now actively wrong, and it is the first artifact a new engineer reads |
| Recommended resolution | Rewrite README in `KF-S0-DOC-001` per Sprint 0 Guide §9 (quickstart, workspace map, links to phase docs) |
| Resolution (2026-12-28, `KF-S0-DOC-001`) | **Closed.** The README describes the monorepo as it is, links only to folders that exist, and hands over to `docs/architecture-overview.md` and `docs/development-guide.md` |
| ADR required | No |
| Priority | **Resolved** (was P0) |

## DISC-003 — TR-10 spike not executed; ADR-010 does not exist

| Field | Content |
|---|---|
| Document | SAD §13 (TR-10), Sprint 0 Guide §11, Blueprint §6 (S0 exit criteria) |
| Current implementation | No spike, no benchmark, no ADR-010, no isolation harness |
| Approved design | ADR-008 mandates shared-schema + RLS; the *integration pattern* between Prisma and RLS is explicitly undecided pending the spike, with a documented fallback (option C) |
| Impact | **Critical.** Every database-backed feature depends on the tenant-context pattern. Building modules before this decision risks rewriting every repository and every transaction boundary |
| Recommended resolution | `KF-S0-RLS-001…005` (Sprint 0 Item 0, CRITICAL). No task with a Database Requirements block may start until ADR-010 is merged |
| ADR required | **Yes — ADR-010** (chosen pattern, benchmarks, failure-mode evidence, coding rules) |
| Priority | **P0** |

## DISC-004 — Empty documentation folders vs. content location

| Field | Content |
|---|---|
| Document | Repo `docs/02_Requirements/`, `docs/08_AI/`, `docs/09_Deployment/` (all empty) |
| Current implementation | Empty directories |
| Approved design | Requirements live in BRD §2–3 and SAD §9 (NFRs); AI design lives in SAD §7 + Blueprint §5; deployment lives in SAD §11 + Blueprint §9. The content exists — the folders do not hold it |
| Impact | Low, but a reader following the folder map will conclude the work is missing |
| Recommended resolution | Add a one-paragraph `README.md` pointer file in each empty folder naming the authoritative document and section (`KF-S0-DOC-002`). Do **not** duplicate content |
| Resolution (2026-12-28, `KF-S0-DOC-002`) | **Closed as recommended.** Each of the three folders holds a `README.md` that points to the authoritative sections and repeats none of them |
| ADR required | No |
| Priority | **Resolved** (was P3) |

## DISC-005 — Version control absent

| Field | Content |
|---|---|
| Document | Blueprint §12 (branching, commit convention, PR flow), Sprint 0 Guide §3 (CI on PRs) |
| Current implementation | No `.git`; no remote; no branch protection |
| Approved design | Trunk-based development, conventional commits, PR-gated CI with blocking checks |
| Impact | Blocks every process control the architecture relies on (review, CI gates, CODEOWNERS) |
| Recommended resolution | `KF-S0-INFRA-001` (git init + first commit) and `KF-S0-OPS-001` (remote, branch protection rules requiring the blocking checks) |
| ADR required | No |
| Priority | **P0** |

## DISC-006 — Founder decisions open (F1–F4) referenced as resolved dependencies

| Field | Content |
|---|---|
| Document | BRD §12.2 (F1 price points, F2 PDPL review, F3 payment gateway, F4 hosting region) |
| Current implementation | All four open |
| Approved design | F4 (hosting region) was scheduled to be decided *inside* the architecture phase but was carried forward; F2 is a hard launch gate |
| Impact | F4 blocks production provisioning (`KF-S0-OPS-003`); F2 blocks beta launch and the LLM data-processing decision; F1 blocks subscription-plan seed values (`KF-S1-TENANT-006` ships plan *structure* with placeholder limits flagged as `TODO-F1` in seed data, not in code logic); F3 affects nothing before Phase 2 |
| Recommended resolution | Founder track: decide F4 before Sprint 0 task 0.15; start F2 legal review immediately (longest lead) |
| ADR required | F4 — **yes if** the chosen region implies a hosting-provider change (ADR-011 reserved) |
| Priority | **P1** (F4), **P1** (F2), **P2** (F1), **P3** (F3) |

## DISC-007 — UX decisions UXD-01…04 unconfirmed

| Field | Content |
|---|---|
| Document | Design System §20 (open UX decisions) |
| Current implementation | Unconfirmed |
| Approved design | Recommendations exist: UXD-01 LTR time axis on charts; UXD-02 Western digits in Arabic; UXD-03 Gregorian-only dates; UXD-04 report must be opened before approve is enabled |
| Impact | UXD-02/03 affect the `@kf/i18n` formatters built in Sprint 0 (`KF-S0-FE-004`) — every number and date in the product; UXD-04 affects the S4 report-approval gate; UXD-01 affects S7 charts |
| Recommended resolution | Founder confirms UXD-02/03 before `KF-S0-FE-004`. If unconfirmed at task start, implement the documented recommendation behind a config constant and register as accepted debt (do **not** guess a different behavior) |
| ADR required | No — design decisions, recorded in Design System §20 |
| Priority | **P1** (UXD-02/03), **P2** (UXD-04), **P3** (UXD-01) |

## DISC-008 — Team-size assumption unvalidated

| Field | Content |
|---|---|
| Document | Blueprint §6 (assumes 2 BE, 2 FE, 1 lead, part-time designer); Sprint 0 Guide §10 owner column |
| Current implementation | Team composition unknown |
| Approved design | 9 sprints × 2 weeks with that staffing |
| Impact | Sprint boundaries and owner assignments in this backlog are notional until confirmed; a smaller team does not change task order or content, only calendar duration |
| Recommended resolution | Founder confirms staffing (Sprint 0 item 0.20). Backlog task *content* is staffing-independent by design — re-plan durations only |
| ADR required | No |
| Priority | **P1** |

## DISC-009 — External infrastructure accounts unconfirmed

| Field | Content |
|---|---|
| Document | Blueprint §9; Sprint 0 Guide §7 |
| Current implementation | GitHub org/repo, container registry, Coolify host, S3-compatible storage, SMTP/SMS providers — none confirmed |
| Approved design | CI/CD to Coolify, images in a registry, media + encrypted backups in S3-compatible storage |
| Impact | Blocks `KF-S0-OPS-001…005`; does not block local development tasks |
| Recommended resolution | Founder/DevOps procure before Sprint 0 week 2; local-first tasks proceed meanwhile |
| ADR required | No (unless a different hosting model is chosen → ADR required per instruction §18) |
| Priority | **P1** |

## DISC-010 — Documentation date stamps precede the current date

| Field | Content |
|---|---|
| Document | All Phase 0–8 documents dated 2026-07-18; current date 2026-08-10 |
| Current implementation | n/a |
| Approved design | n/a |
| Impact | Cosmetic only; no content implication |
| Recommended resolution | Leave as authored dates (they record when the decision was made). Phase 9 documents carry 2026-08-10. Add revision-history rows only when content changes |
| ADR required | No |
| Priority | **P3** |

## DISC-011 — Shared zod schema location: `@kf/shared` vs `@kf/contracts`

| Field | Content |
|---|---|
| Document | Blueprint §2 (Forms row) vs. `04_Sprint_0.md` → `KF-S0-CONTRACT-001` (Zod schemas row) |
| Current implementation | Neither package holds schemas yet — both are placeholders (`KF-S0-INFRA-004`) |
| Approved design | **Contradictory.** Blueprint §2: "zod schemas imported from `packages/shared`". CONTRACT-001: zod schemas are a `@kf/contracts` artifact under `schemas/`, consumed by web forms and mirrored by API DTO validators |
| Impact | Would have surfaced as rework in `KF-S0-CONTRACT-001` and every form from Sprint 1 onward. Schemas split across two packages, or duplicated, is the failure mode |
| Resolution (founder, 2026-08-10) | **`@kf/contracts`.** DTO schemas are contract artifacts and must version with the OpenAPI spec they mirror — the OpenAPI diff gate cannot catch drift in a package it does not govern. `@kf/shared` keeps framework-free pure utils only (Money math, domain primitives). Blueprint §2 amended |
| ADR required | No — package-boundary clarification within the approved architecture |
| Priority | **Resolved** (was P1 — would have blocked CONTRACT-001) |

## DISC-012 — The committed model manifest is hand-edited, so `generate.mjs --check` will report it STALE

| Field | Content |
|---|---|
| Document | `tooling/tenancy-manifest/generate.mjs` (its own emitted template) vs. the committed `apps/api/src/shared-kernel/tenancy/model-manifest.generated.ts` |
| Current implementation | The committed manifest carries an "EMPTY ON PURPOSE" explanatory block — why the spike's models were not merged, and what `KF-S0-CI-001` must wire — that the generator does not emit. `--check` compares the whole file byte-for-byte (`current !== body`), so the two have never matched. Found during `KF-S0-CI-003` while adding the table-name sets required by finding F-4, which had to be hand-written into the same file to keep it consistent with the generator |
| Approved design | The file header says "GENERATED … do not edit". A generated file with hand-written prose in it is neither generated nor authored |
| Impact | Low today: nothing can run `--check` because `schema.prisma` does not exist, and `KF-S0-API-003` regenerates the manifest as part of its own work, which resolves the drift by overwriting it. Two real costs remain — `KF-S0-CI-001` wiring `generate.mjs --check` before `API-003` lands would get a STALE failure with no way to fix it, and the "EMPTY ON PURPOSE" rationale (which is genuinely useful) is destroyed on first regeneration with no home to move to |
| Recommended resolution | In `KF-S0-API-003`, when the manifest is first regenerated: let the generator own the file completely, and move the "EMPTY ON PURPOSE" rationale into `tooling/tenancy-manifest/generate.mjs` as a comment where it will survive. Do **not** teach the generator to preserve hand-written blocks — that reintroduces the same ambiguity |
| Resolution (2026-10-02, `KF-S0-API-003`) | **Closed exactly as recommended.** The manifest is regenerated from `schema.prisma` and is byte-for-byte what the generator emits; `generate.mjs --check` passes and a test asserts it. The two notes worth keeping — why the spike's models were not merged, and that `KF-S0-CI-001` must wire `--check` — now live in the generator's header. One thing the entry did not anticipate: Prettier would have rewritten the generated file and made `--check` fail on **formatting** rather than drift, and `lint-staged` runs `prettier --write` on every staged code file. Two guards were added — the generator emits the collapsed `new Set([])` Prettier would produce, and the file is listed in `.prettierignore` |
| ADR required | No — housekeeping within an approved design |
| Priority | **Resolved** (was P3) |

## DISC-013 — `KF-S0-API-003` depends on `KF-S0-CONTRACT-001`, and neither its dependency line nor the critical path says so

| Field | Content |
|---|---|
| Document | `04_Sprint_0.md` → `KF-S0-API-003` Dependencies line, and `13_Dependencies.md` §2 critical path, vs. the body of `KF-S0-API-003` itself |
| Current implementation | API-003's Dependencies names only `KF-S0-RLS-002` and `KF-S0-CI-003`; the §2 diagram draws RLS-002 → API-003 directly |
| Approved design | API-003's own body depends on `@kf/contracts` in three places: Implementation Requirement 4 (permission codes **imported from** `@kf/contracts/permissions`), Acceptance Criterion 3 (DB permission rows must **exactly equal** that map, failing on drift in either direction), and its Testing Requirements (enum parity against `@kf/contracts/enums`) |
| Impact | Not merely ordering — correctness. M-001 creates the PostgreSQL enums and seeds the `permissions` table, and both are measured against this package. Authoring the schema before the enum and permission source of truth exists guarantees a parity argument later with no authority to settle it. AC3 is not checkable at all without the map |
| Recommended resolution | Add `KF-S0-CONTRACT-001` to `KF-S0-API-003`'s Dependencies line and to the `13_Dependencies.md` §2 diagram. No task moves; CONTRACT-001 has no blocking dependency of its own (INFRA-004 is complete), so this records a real edge rather than re-sequencing the sprint |
| ADR required | No |
| Priority | **P1** — must resolve before `KF-S0-API-003` starts |

## DISC-014 — Two permission-code shapes, and an action outside the approved vocabulary

| Field | Content |
|---|---|
| Document | RBAC §2.4 (naming) vs. API Contract §2.14 and §2.17 |
| Current implementation | `packages/contracts/src/permissions.ts` transcribes both shapes verbatim, per the founder-approved transcription rule; `PermissionCode` admits both |
| Approved design | **Contradictory.** RBAC §2.4 defines codes as `{resource}:{action}` and names exactly eight actions plus four specials. §2.17 uses a **three-segment** `platform:{resource}:{action}` form — `platform:tenant:create`, `platform:subscription:update`, `platform:flags:*` (8 codes). §2.14 uses **`ai:configure`**, where `configure` is neither one of the eight actions nor one of the four specials; the §3 *AI configuration & quotas* row holds `R U`, which would give `ai:update` |
| Impact | Low today, structural later. The guard, the `permissions` seed table and every `x-permission-code` all consume this map, so a shape change after Sprint 1 touches all three at once. A parser that assumes two segments silently mis-reads every platform code |
| Recommended resolution | Founder ruling on each, then one PR. Either amend RBAC §2.4 to bless the platform plane's third segment and add `configure` to the action list, or amend API Contract §2.14/§2.17 to fit §2.4. **Do not resolve by editing `permissions.ts`** — it is a transcription, and it must move only after the document it transcribes does |
| ADR required | No — naming clarification within an approved architecture |
| Status | **Impact removed 2026-12-28** by `KF-S1-IAM-002`; the naming itself still waits for the ruling. The guard compares whole codes and never splits one. The only shape it reads is the `platform:` or `breakglass:` prefix, which marks the platform plane |
| Priority | **P2** — before the first guard is written (`KF-S1-IAM-*`) |

## DISC-015 — RBAC §3 grants letters for resources and actions that no API Contract §2 endpoint exposes

| Field | Content |
|---|---|
| Document | RBAC §3 matrix vs. API Contract §2 endpoint catalog |
| Current implementation | **None of these codes exists in `permissions.ts`.** They are listed in `packages/contracts/PERMISSIONS_DERIVATION.md` Part B with the code each would produce |
| Approved design | 20 residue codes across 13 matrix rows. The largest is **Staff members & assignments** — `C R U D Ar` for OWNER and `C R U` for BRANCH_MANAGER, with **no §2 endpoints at all**. Others are single missing actions: `child:delete`/`child:restore`, `consent:create`/`consent:export`, `attendance:export`, `report:export`, `incident:export`, `invoice:export`/`invoice:approve`, `payment:export`, `credit-note:read`/`credit-note:approve`, `role-assignment:read`/`role-assignment:update`, `tenant-export:*`, `breakglass:read`. Separately, **`report:publish`** is one of RBAC §2.4's four named specials and **no §2 row uses it** — §2.7 maps approve-and-publish to `report:approve`. Two **reverse** discrepancies also exist, where §2 names a code the matrix does not authorise: **`activity:delete`** (§2.7 DELETE `/activity-entries/{id}`, but the §3 *Activity entries* row holds only `C R U` — no role holds `D`, so as written the code exists and nobody can ever use it) and `ai:configure` (see DISC-014) |
| Impact | Medium and cumulative. Every residue item is a capability the RBAC matrix promises a role and the API does not deliver; each will surface as a sprint-time "the matrix says the Owner can export invoices, where is the endpoint?". API Contract §2's own closing line calls any §2↔§3 divergence "a spec bug" |
| Recommended resolution | Founder/Tech Lead sweep of Part B in one sitting, deciding per row: add the endpoint to §2, or strike the letter from §3. Staff is the one that likely needs a real endpoint block. Codes are added to `permissions.ts` **only after** the corresponding §2 row exists — a code invented here becomes a permission row in the database (API-003 AC3) and a guard in the API, backed by no specification |
| ADR required | No |
| Priority | **P2** — before the sprint that first needs each area; Staff blocks `KF-S1`/`KF-S2` staff work |

## DISC-016 — The §4 error catalog assigns two HTTP statuses to nine codes

| Field | Content |
|---|---|
| Document | API Contract §4 |
| Current implementation | `packages/contracts/src/errors.ts` carries both statuses as a tuple (founder decision, 2026-08-31) rather than picking one |
| Approved design | Three rows give two statuses each: `402/422` for `SUBSCRIPTION_LIMIT_REACHED`, `STORAGE_QUOTA_EXCEEDED`, `AI_QUOTA_EXCEEDED`; `415/422` for `MEDIA_TYPE_UNSUPPORTED`, `MEDIA_TOO_LARGE`, `MEDIA_QUARANTINED`; and `502/503` for `AI_PROVIDER_UNAVAILABLE`, `STORAGE_UNAVAILABLE`, `SERVICE_UNAVAILABLE`. §4's own rule says "codes are stable API contract (documented per endpoint in OpenAPI)", which a two-valued status cannot satisfy at the OpenAPI level |
| Impact | Low now, real at implementation. Every one of these codes needs a single number in an OpenAPI response object, so the choice cannot be deferred past the endpoint that returns it. None of the nine appears on this task's seeded `/health` or `/auth` paths, which is why carrying the pair costs nothing today |
| Recommended resolution | `KF-S0-API-001` picks the single status per code as it writes each endpoint, and records the reading here. The likely split is not uniform — 415 belongs to a rejected `Content-Type` and 422 to a rejected body, so the `415/422` row plausibly resolves to different numbers for different codes |
| ADR required | No |
| Priority | **P2** — before the first endpoint returning one of the nine |

## DISC-017 — Three Domain Part 8 enums have no member set in any approved document

| Field | Content |
|---|---|
| Document | Domain Model Part 8 (names the enums), Part 2 lifecycles and Part 3 entity catalog (should supply the members) |
| Current implementation | `packages/contracts/src/enums.ts` declares all sixteen. `SyncStatus`, `NotificationChannel` and `PlanCode` ship with an **empty member tuple**, which types them as `never` so any use fails to compile |
| Approved design | Missing per enum: **`SyncStatus`** — API Contract §5 enumerates `APPLIED / DUPLICATE / PENDING_REVIEW / REJECTED`, but that is the per-event *result* in the sync *response*, not the domain of the stored `attendance_events.sync_status` column; §5 confirms exactly one stored value, `pending_review`. **`NotificationChannel`** — ambiguous rather than absent: SAD §10 describes the worker as "Push/email/SMS dispatch" (three), while SAD §2 covers iOS push limits with "in-app + fallback channels" (a fourth). **`PlanCode`** — BRD D2 fixes "exactly three plans" and Part 3 row 4 requires `unique(code)`, but the three codes are named nowhere and §11 lists price points as TBD |
| Impact | **Blocks part of `KF-S0-API-003`.** M-001 creates these as PostgreSQL enums and the tier-1 seed inserts `subscription_plans` rows keyed by `PlanCode`. Part 8's own note says additive changes are safe but renames need expand-contract, so a guessed member becomes a migration rather than an edit |
| Recommended resolution | Founder answers three questions: the stored domain of `sync_status`; whether `IN_APP` is a notification channel alongside push/email/SMS; and the three plan codes. Then `enums.ts` is filled and the gap closes. Members are **not** invented in the meantime — the empty tuple fails the build at the point of use, which is the correct place to find out |
| ADR required | No — documentation gap, not a design decision |
| Resolution (2026-12-28, with `KF-S3-ATT-001`) | `SyncStatus` is `APPLIED, DUPLICATE, PENDING_REVIEW, REJECTED`, the four of API Contract §5. The first three are stored; `REJECTED` is only an answer to the device, and a check keeps it out of the table. `NotificationChannel` is `IN_APP, PUSH, EMAIL, SMS`: the three of SAD §10 and the in-app one of SAD §2. A channel without a provider is simply not used |
| Priority | **Resolved** |

## DISC-018 — Domain Part 8 spells an enum "Media Status", with a space

| Field | Content |
|---|---|
| Document | Domain Model Part 8, Prisma Planning row |
| Current implementation | `packages/contracts/src/enums.ts` exports `MediaStatus` |
| Approved design | The enum list reads `… EmploymentStatus, Media Status, PlanCode`. A space makes it an invalid identifier in TypeScript, Prisma and PostgreSQL alike, so it cannot be transcribed literally |
| Impact | Cosmetic; caught immediately by any attempt to use it |
| Recommended resolution | Correct the typo to `MediaStatus` in Domain Model Part 8 at the next revision of that document. The code already reads `MediaStatus`; nothing depends on the resolution |
| ADR required | No |
| Priority | **P3** |

## DISC-019 — `ActivityType` is enumerated twice, with different members

| Field | Content |
|---|---|
| Document | Domain Model §2.5 vs. API Contract §2.7 |
| Current implementation | `packages/contracts/src/enums.ts` ships **seven** members (founder decision, 2026-08-31) |
| Approved design | **Contradictory.** Domain Model §2.5 defines the aggregate as "ActivityEntry (root; typed: MEAL, NAP, DIAPER, MOOD, LEARNING, NOTE, **MEDICATION_ADMIN**)". API Contract §2.7 describes POST `/activity-entries` as "Log typed event (MEAL/NAP/DIAPER/MOOD/LEARNING/NOTE)" — the same six without `MEDICATION_ADMIN`. Part 8 points at the Domain Model for enums, which is why the seven-member list ships |
| Impact | Low and additive-safe in the direction taken. The risk if §2.7 is the correct list is a PostgreSQL enum member nothing ever writes; the risk in the other direction would have been an expand-contract migration |
| Recommended resolution | Confirm that medication administration is recorded both as its own aggregate (§2.8, `medication_administrations`) **and** as an activity entry for the daily timeline; if so, add `MEDICATION_ADMIN` to API Contract §2.7's list. If not, strike it from Domain §2.5 and drop the member before M-005 |
| ADR required | No |
| Priority | **P2** — before M-005 creates the enum |

## DISC-020 — API Contract §2.1 names an error code the §4 catalog does not define

| Field | Content |
|---|---|
| Document | API Contract §2.1 (`/auth/refresh` row) vs. §4 error catalog |
| Current implementation | `packages/contracts/openapi.yaml` describes the refresh-reuse behaviour **without** naming a code, and says why in the operation description. `errors.ts` does not define one |
| Approved design | §2.1's `/auth/refresh` row reads "`AUTH_TOKEN_REUSED` → family revoked". §4 lists no such code. §4's governance rule (§10) is explicit that "new codes need a catalog PR", and this task's AC3 fails any code named in a path but absent from `errors.ts` |
| Impact | Low but exactly the shape the gate exists to catch: the alternative was inventing a catalog entry to satisfy the test, which would put a code in the API that no approved document authorises |
| Recommended resolution | Add `AUTH_TOKEN_REUSED` to API Contract §4 (401, credential flows) via a catalog PR, then to `errors.ts` and the refresh operation's 401 description. Until then the behaviour is documented in prose and returns a generic 401 from the catalog |
| ADR required | No |
| Status | **Resolved 2026-12-28** by `KF-S1-AUTH-005`: the code is in API Contract §4, `errors.ts` and the refresh operation |
| Priority | **P2** — before `KF-S1-IAM-*` implements refresh rotation |


## DISC-021 — M-000 cannot be a Prisma migration; it is provisioning

| Field | Content |
|---|---|
| Document | Blueprint §4 M-000 row and `KF-S0-API-003` Implementation Requirement 1, vs. `infrastructure/compose/postgres/init/01-init-kinderflow.sh`, `infrastructure/compose/dev.yml` and ADR-008 |
| Current implementation | **Resolved in code.** The extensions, roles, grants and the UUIDv7 generator live in `infrastructure/postgres/bootstrap.sql`, run as a superuser by `bootstrap.sh`. The Prisma migration chain starts at **M-001** |
| Approved design | Requirement 1 asks for extensions and roles in a migration. Three independent blockers, any one decisive: (1) `kf_migrator` is created `NOCREATEROLE` and migrations run as `kf_migrator`, so `CREATE ROLE` is refused; (2) `pg_stat_statements` needs superuser **and** `shared_preload_libraries`, a server setting requiring a restart — `dev.yml` already carries it on the `postgres` command with the comment "must be preloaded or `CREATE EXTENSION` fails"; (3) the compose init script already does all of it, idempotently, as superuser |
| Impact | The task could not be executed as written. The alternative — granting `kf_migrator` `CREATEROLE` and superuser — would dismantle the least-privilege model that ADR-008 and Sprint 0 Guide §2.1 make load-bearing: it is what makes RLS a real backstop in dev rather than a production-only claim, and the TR-10 spike's evidence depends on it |
| Resolution (founder, 2026-09-06) | **M-000 is provisioning.** One committed, idempotent, pure-SQL file with two callers — the compose init hook in dev, and an operator or Coolify pre-deploy job in staging/production, which `KF-S0-OPS-004` wires. There is deliberately no second copy of the statements for production to drift from. Amend Blueprint §4's M-000 row and Requirement 1 to say "provisioning script, run once per environment as a superuser"; `infrastructure/compose/README.md` has already been corrected in place because it gave a now-wrong instruction (write a guarded `CREATE ROLE` into migration M-000) that a reader would have followed |
| ADR required | **No**, and the question was asked rather than skipped. "Is provisioning part of the migration chain?" is answered by the role model, not by a new architectural choice: ADR-008 already fixes least privilege, and that fixes this |
| Priority | **Resolved** (was P0 — blocked the task) |

## DISC-022 — Three approved documents give three different role sets

| Field | Content |
|---|---|
| Document | RBAC §2.1 and §3 vs. SAD §5 vs. Domain Model Part 3 row 11 and `KF-S0-API-003` Requirement 4 |
| Current implementation | **Resolved in code.** `roles` is seeded with eight codes in the RBAC §2.1 spelling: `SUPER_ADMIN`, `SYSTEM`, `OWNER`, `BRANCH_MANAGER`, `ACCOUNTANT`, `RECEPTIONIST`, `TEACHER`, `PARENT` |
| Approved design | **Three-way contradiction.** RBAC §2.1 names **eight** roles in SCREAMING_SNAKE. RBAC §3's matrix has **eight** columns but abbreviates one header to `BRANCH_MGR`. SAD §5 names **seven** in PascalCase and calls the platform role `PlatformAdmin`, omitting `SYSTEM` entirely. Domain Part 3 row 11 says "7 roles (SAD §5.2)" and Requirement 4 says "7 roles" |
| Impact | `roles.code` is unique and seeded, and every `role_permissions` row keys off it. Getting the count or the spelling wrong is a data migration later, not an edit — and the guard pipeline reads both |
| Resolution (founder, 2026-09-06) | **Eight roles, RBAC §2.1 spelling.** The deciding evidence is that RBAC §3's `SYSTEM` column carries real grants — "C (day-close job) R", "C (cycle job) U (overdue)", "C (writer)" — and §2.1 says SYSTEM's "permissions limited to its queue's purpose". Without a `SYSTEM` row those grants have nowhere to live and background-job authorization becomes code-only. SAD §5's list is the source of the "7", but SAD §5 explicitly defers — "Full permission matrix is a Phase 5 deliverable" — and its `PlatformAdmin` naming is already superseded by RBAC. Amend Domain Part 3 row 11, Requirement 4, and SAD §5's role list; `BRANCH_MGR` stays a §3 table-width abbreviation and should be annotated as such |
| ADR required | No |
| Priority | **Resolved** (was P0 — blocked the seed) |

## DISC-023 — RBAC §3 cells that decode to no permission code, and §2 codes with no §3 row

| Field | Content |
|---|---|
| Document | RBAC §3 matrix vs. API Contract §2 / `@kf/contracts/permissions` |
| Current implementation | None of these is seeded. All 37 are listed in `apps/api/prisma/seed-data/ROLE_PERMISSIONS_DERIVATION.md` with the role, the cell and the code each would need |
| Approved design | Two directions, both gaps. **(a) Matrix letters with no endpoint.** Mostly `SYSTEM` job-creates that no API performs: `report:create` (the day-close/draft trigger), `audit:create` (the audit writer), `notification:create` (dispatch), `analytics:create`/`analytics:update` (the projection job), `subscription:update` (billing jobs), `tenant-export:create` (the executor). Each is a real capability a background job needs and no §2 endpoint exposes, so there is no code to grant. **(b) Contract codes with no matrix row.** `role:read` exists because §2.4 `GET /roles` exists, and RBAC §3 has **no row for roles at all** — so the endpoint that lists the roles an OWNER assigns is callable by nobody. Separately, §2.17's platform-lifecycle and health codes (`platform:tenant:*`, `platform:read`) have no §3 row either; they are seeded to `SUPER_ADMIN` from §2.17 directly, listed in the derivation table under "Platform plane operations" so the gap stays visible |
| Impact | (a) Every background job that writes will need an authorization story. The SYSTEM role now exists (DISC-022) and holds 27 codes, but not these — so the first job to need one is blocked until the gap closes. (b) `role:read` is a live endpoint nobody can call; the §2↔§3 divergence API Contract §2's closing line calls "a spec bug" |
| Recommended resolution | One sweep of the derivation table's "Cells that decoded to no code" section. Per row: add the endpoint to §2, add a job-permission convention for SYSTEM, or strike the letter from §3. `role:read` is the urgent one — either add a Roles row to §3 granting it to OWNER and BRANCH_MANAGER, or confirm it is an unauthenticated reference read |
| Resolution (2026-12-28, part) | `role:read` is granted to OWNER and BRANCH_MANAGER, the two roles that assign roles (`KF-S1-IAM-001`). Everything else in the row stays open. The cell-for-cell test against RBAC §3 found two more cells with no code: SUPER_ADMIN's `R (platform + bg)` on the audit log (`platform:audit:read`) and SYSTEM's `R` on feature flags (`feature-flag:read`). Neither is granted; the lookups they describe are internal reads, not endpoints |
| ADR required | No — though a convention for job-only permissions may deserve one if the answer is "SYSTEM needs codes no endpoint has" |
| Priority | **P2** — `role:read` before `KF-S1-IAM-*`; the SYSTEM gaps before the first background job in S3 |

## DISC-024 — Blueprint §4 claims the linter enforces something it no longer enforces

| Field | Content |
|---|---|
| Document | Blueprint §4, "Ordering rules" row |
| Current implementation | M-001 follows the convention: each table's RLS ships in the same migration as the table |
| Approved design | §4 reads: "RLS policies ship **in the same migration** as their table (linter-enforced, TR-01)". After the founder-approved F-3 decision in `KF-S0-CI-003`, the migration linter resolves obligations across the **whole corpus**, precisely so a legitimate "enable RLS on an existing table" migration is not blocked. It will therefore not fail a migration that creates a table and secures it in a later file |
| Impact | Low but corrosive: the sentence is now false and a reader will trust it, then be surprised when the gate lets a split migration through. The convention itself is still right and still followed |
| Recommended resolution | Amend the §4 sentence to "RLS policies ship in the same migration as their table (convention; the linter enforces that every table is secured **somewhere** in the corpus — F-3)". Do **not** change the linter to make the old sentence true: that reopens the reason F-3 was decided |
| ADR required | No |
| Priority | **P3** |

## DISC-025 — `feature_flags` has no write policy, and the platform console will need one

| Field | Content |
|---|---|
| Document | API Contract §2.17 (`platform:flags:*` CRUD) vs. M-001's hand-written RLS block |
| Current implementation | `feature_flags` carries a GLOBAL_READ read policy expressing both tiers of Domain Part 6.2 — a NULL `tenant_id` row is the global default, a non-NULL one is a tenant override. There is **no write policy**, so only the owner (`kf_migrator`) can write, which is what "writes platform-only" means today |
| Approved design | §2.17 gives the platform console full CRUD over feature flags, and that runs as `kf_api`. A write policy gated on the platform predicate is required for those endpoints to work |
| Impact | None yet — the platform console does not exist. It would become a blocker for whichever task implements `platform:flags:*` |
| Recommended resolution | Add the write policy in the migration that first needs it, gated on the platform predicate Domain Part 6.1 describes for `TENANT_OR_PLATFORM` (`app.break_glass` / platform role). It is deliberately not added now because no platform-plane table exists to gate on — `break_glass_grants` is M-007 — and a write policy with nothing to check is indistinguishable from an open one |
| ADR required | No |
| Priority | **P2** — before the platform console's flag endpoints |

## DISC-026 — "Global feature flags" are required by the seed and named by no document

| Field | Content |
|---|---|
| Document | `KF-S0-API-003` Requirement 4 ("global feature flags") vs. every approved document |
| Current implementation | The tier-1 seed inserts **no** feature flags, and says so in its output. The table is created and empty |
| Approved design | Requirement 4 lists global feature flags among the tier-1 seed data. Domain Part 3 row 6 gives the table its shape — `unique(key, tenant_id)`, nullable tenant for the global row — and no document names a single flag key. Blueprint §5 mentions a feature flag for AI A/B testing without naming it |
| Impact | Low, and deliberately so. A flag is reference data: inventing `ai_drafting_enabled` here would put a switch in production that no specification authorises, and something would come to depend on it. An empty `feature_flags` table is meaningful and correct — no flags are defined yet — in a way an empty `roles` table would not be |
| Recommended resolution | Name the MVP's flags, or confirm there are none at MVP and strike the clause from Requirement 4. The AI A/B flag from Blueprint §5 is the only candidate visible in an approved document, and the AI task can seed it when it exists |
| ADR required | No |
| Priority | **P3** |

## DISC-027 — `audit_log` is scheduled for Sprint 7, but Sprint 1 already writes to it

| Field | Content |
|---|---|
| Document | Sprint 0 Guide §4 ("audit_log table lands in M-007") and Blueprint §4 M-007 vs. `KF-S1-AUDIT-001`/`-002` (write and read audit rows in Sprint 1) and `KF-S7-ANLY-001` (M-007a, which assumes the partitions already exist) |
| Current implementation | `KF-S0-API-004` follows the Guide: the writer is complete and tested against a development table, `apps/api/prisma/dev/audit_log.sql`, which is **outside** the migration chain. No deployed database has an `audit_log` |
| Approved design | **Contradictory on timing.** The Guide defers the table to M-007; Sprint 1's audit tasks cannot run without it. Three smaller gaps surfaced with it: (a) Domain table 52 names no ordering column, and `occurred_at` cannot order a chain when two entries share a timestamp, so the development table adds `chain_seq`; (b) `KF-S1-AUDIT-002` gives BranchManager the subset "for own branch", and table 52 has no `branch_id`; (c) platform rows (NULL `tenant_id`, e.g. a failed login for an unknown user) need the `TENANT_OR_PLATFORM` platform predicate, whose `break_glass_grants` table is also M-007. The writer handles tenant rows only until then |
| Impact | Medium. Nothing is blocked in Sprint 0. `KF-S1-AUDIT-001` is blocked until the table is migrated, and a column added after rows exist is not covered by their hashes |
| Recommended resolution | Bring `audit_log` forward into its own Sprint 1 migration, lifted from the development file: add monthly partitions, **repeat the REVOKEs on every partition** (default privileges give `kf_api` full DML on each one, and direct partition access skips the parent's policy), re-run `bootstrap.sql` first for the `kf_audit_writer` grant, and teach the isolation harness that a refused UPDATE/DELETE privilege counts as closed. Decide (a) `chain_seq` and (b) `branch_id` before that migration |
| ADR required | No — sequencing, plus one column within an approved table |
| Resolution (2026-12-28) | **Closed as recommended.** Migration `20261228120000_audit_log` creates the table with monthly partitions; the tier-1 seed keeps a year of them ahead on every deploy. (a) `chain_seq` is kept. (b) `branch_id` is added and hashed. (c) Platform rows are written and read inside `withPlatform(...)`, which sets `app.platform` and can reach NULL-tenant rows only; reading a tenant's rows from the platform plane still waits for break-glass (M-007). Every partition loses its grants and has RLS with no policy, and the isolation harness now checks both that and the refused writes. **Existing databases must re-run `bootstrap.sql` before this migration.** Sprint 7 keeps the partition maintenance and archiving work; Blueprint §4's M-007 row should drop `audit_log` |
| Priority | **Resolved** (was P1) |

## DISC-028 — Design §02 leaves token values open, and two documented color pairs miss §13's contrast floor

| Field | Content |
|---|---|
| Document | Design System §2.1 and §2.2 vs. §13 (all token text pairs ≥4.5:1) |
| Current implementation | `packages/tokens/src/tokens.ts` (`KF-S0-FE-002`). Every value the document states is transcribed exactly and a test re-reads §02 to prove it; every value it leaves open is marked `AUTHORED` in the source |
| Approved design | **Open values.** §2.1 fixes the neutral ramp's step count, tint and endpoints but not the ten steps between. §2.2 gives dark surfaces, text steps, the interactive primary and the 15% overlay rule, but no dark value for the success/warning/danger/AI `-600` colors, which are unreadable on a dark surface at their light values. **Pairs that fail §13.** (1) `text-muted` is `neutral-400` in light mode while §2.2 uses the same step for dark-mode text; no single color is 4.5:1 on both white and `#1C1A19`. (2) `success-600` on `success-100` is 4.31:1 as documented |
| Impact | Low. Colors only; no name or structure changes. Left alone it would have failed the axe gate on the first muted caption and the first "Paid" badge |
| Resolution applied | §13 wins, with the smallest move each time: light `text-muted` uses `neutral-500`; the four status colors are lifted in dark mode the way §2.2 lifts primary; badges carry their label in `text-primary` and use the `-600` color for the icon (3:1). A contrast test covers every pair in both modes |
| Recommended resolution | The designer confirms or replaces the `AUTHORED` values when the Figma foundations file is made. Each is a one-line change |
| ADR required | No |
| Priority | **P3** |

## DISC-029 — Five enum columns of Sprint 1 have no approved member set

| Field | Content |
|---|---|
| Document | Domain Model Part 3 rows 2, 3 and 5 require a status on `branches`, `classrooms` and `subscriptions`, rows 8 and 10 a user status and an MFA type; Part 8's enum list names none of them |
| Current implementation | `KF-S1-TENANT-001` adds `BranchStatus` (ACTIVE, ARCHIVED), `ClassroomStatus` (DRAFT, ACTIVE, ARCHIVED) and `SubscriptionStatus` (ACTIVE, ENDED) to `@kf/contracts` and the schema; `KF-S1-AUTH-001` adds `UserStatus` (INVITED, ACTIVE, LOCKED, DEACTIVATED) and `MfaType` (TOTP) |
| Approved design | Classroom's and user's members are stated in Domain §2.1 and §2.2. RBAC §1.1 designs TOTP only. Branch has one documented transition, `archive` (API Contract §2.3). Subscription has only "unique(tenant_id) where active" |
| Impact | Low. Adding a member later is an additive migration |
| Resolution applied | The smallest set each document supports. Past-due and suspended stay on the organization (`LifecycleStatus`, SAD §4.3), so a subscription row only says whether it is the current one |
| Recommended resolution | Add the five to Domain Part 8 at its next revision |
| ADR required | No |
| Priority | **P3** |

## DISC-030 — API Contract §2.4 gives the session endpoints a permission that most of their users lack

| Field | Content |
|---|---|
| Document | API Contract §2.4 (`/users/{id}/sessions`: `user:update`, "self or admin per matrix") vs. RBAC §3, where teachers, receptionists, accountants and parents hold no `user:update` |
| Current implementation | `KF-S1-AUTH-007` declares both operations `authenticated`. The use case lets everyone act on their own sessions, and those who hold `user:update` on the sessions of the people they manage |
| Approved design | **Contradictory.** `KF-S1-AUTH-007` acceptance 1 says that a user can list and revoke their own sessions. A guard on `user:update` would refuse a teacher theirs |
| Impact | Low. The rule is the documented one; only the declared code differs |
| Recommended resolution | Write `authenticated (self, or user:update)` in §2.4 at its next revision |
| ADR required | No |
| Priority | **P3** |

## DISC-031 — Sprint 1 emits a domain event that nothing can carry before Sprint 2

| Field | Content |
|---|---|
| Document | `KF-S1-TENANT-008` ("emits `TenantProvisioned`") vs. Blueprint §4, which creates `outbox_events` later, and `KF-S2-CHILD-012`, the first task that writes to it |
| Current implementation | **Resolved in code.** `KF-S2-CHILD-012` created `outbox_events` (M-004b), and provisioning writes `TenantProvisioned` to it in its transaction |
| Approved design | Domain events go through the outbox in the same transaction (SAD §3.2). Publishing to a queue directly would lose the event on a crash |
| Impact | Low. Nothing consumes the event yet, and the audit entry has what a backfill needs |
| Recommended resolution | `KF-S2-CHILD-012` creates `outbox_events`, and adds `TenantProvisioned` to the events it writes |
| ADR required | No |
| Priority | **Resolved** (was P3) |

## DISC-032 — Four categories of the child record have no approved member set

| Field | Content |
|---|---|
| Document | Domain Model Part 3 rows 17, 19, 20 and 23 need a relationship, a medical category, an authorization status and a document type; Part 8's enum list names none of them |
| Current implementation | `KF-S2-CHILD-001` adds `GuardianRelationship`, `MedicalRecordCategory`, `MedicationAuthorizationStatus` and `ChildDocumentType` to `@kf/contracts` and the schema |
| Approved design | BR-05 names allergies and conditions. API Contract §2.8 has one transition, `approve`. Nothing lists relationships or document types |
| Impact | Low. Adding a member later is an additive migration |
| Resolution applied | The smallest useful set, each with an `OTHER` where the list is open. There is no `EXPIRED` authorization: the window on the row says so |
| Recommended resolution | Add the four to Domain Part 8 at its next revision |
| ADR required | No |
| Priority | **P3** |

## DISC-033 — Three actions of Sprint 2 have no permission code of their own

| Field | Content |
|---|---|
| Document | API Contract §2.5 vs. RBAC §3: `DELETE /children/{id}/guardians/{guardianId}` is written `guardian:*`, and the Guardians row has no D. Admission carries consents and medical records (`KF-S2-CHILD-003`) while a receptionist may only read alerts and an owner may not record consents. Parents get an account "by invitation" (RBAC §2.1), and no endpoint sends one: `POST /users/invite` takes staff roles only |
| Current implementation | Unlinking uses `guardian:update`. `child:create` covers the whole admission form. `POST /guardians/{id}/invite` (`guardian:update`) is added to the contract |
| Approved design | **Silent.** One endpoint has one code (RBAC §2.4). The Design System's admission flow ends with "Invite parent", so whoever admits a child sends the invitation |
| Impact | Low for unlinking. Without the other two, a receptionist could not note an allergy at admission, and no parent could ever sign in |
| Recommended resolution | Add the invite row to API Contract §2.5, and state in RBAC §3 that `child:create` covers the admission form |
| ADR required | No |
| Priority | **P2** — the founder may prefer that a branch manager invites parents |

## DISC-034 — Those who may add a document or a pickup photo may not upload a file

| Field | Content |
|---|---|
| Document | API Contract §2.10 (`POST /media/uploads`: `media:create`) vs. RBAC §3, where owners, branch managers and parents hold no `media:create`, yet create child documents or pickup entries with a photo |
| Current implementation | Both upload operations are declared `authenticated`. The use case requires the code of what the file belongs to: `document:create`, `pickup:create`, `child:update`, or `media:create` for a classroom photo |
| Approved design | **Contradictory.** A guard on `media:create` would make `document:create` useless to three of the four roles that hold it |
| Impact | Medium if missed. As with DISC-030, only the declared code differs; nobody can attach a file to anything they could not already create |
| Recommended resolution | Write "`authenticated` (the code of the owner type)" in §2.10 at its next revision |
| ADR required | No |
| Priority | **P3** |

## DISC-035 — What the Sprint 2 screens read is not all in the API Contract

| Field | Content |
|---|---|
| Document | API Contract §2.5 and §2.10 vs. Design System §07 and `KF-S2-FE-CON-003`, `KF-S2-FE-PAR-001` |
| Current implementation | Three additions: `GET /authorized-pickups` (`pickup:read`), the branch manager's approval queue over all children; `GET /guardians?q=` (`guardian:read`), which §1 names as searchable and §2.5 leaves out; and the names of the branch and the classroom in a parent's child, because a parent may read neither. Opening a file and confirming an upload are RL-B, 120 a minute, while §2.10 puts all of media in RL-C, 10 a minute |
| Approved design | **Silent** on the first three. RL-C is meant for heavy work (§1), and a profile with five photos would use half of it |
| Impact | Without them the approval queue, linking a sibling's guardian and the parent's profile cannot be built, and two profiles in a minute end in 429 |
| Recommended resolution | Add the rows to API Contract §2.5, and move the two media rows to RL-B in §2.10. Asking for an upload stays RL-C |
| ADR required | No |
| Priority | **P3** |

## DISC-036 — Nothing records who is in a group photo

| Field | Content |
|---|---|
| Document | Domain Model Part 3 row 32 and Part 4 (`media_assets` has one owner) vs. BRD BR-19 and `KF-S2-MEDIA-004` ("consent check per depicted child") |
| Current implementation | A table `media_asset_children`, filled from `child_ids` in the upload request. A classroom photo is shown to staff when every child in it has a photo consent, and to a family when every child in it has the group consent. A profile photo needs the consent for internal photos |
| Approved design | **Silent.** An owner of `classroom` does not say whose consent counts |
| Impact | High if missed. The rule of BR-19 could not be checked at all. The rule itself is one file, `modules/children/domain/photo-consent.ts`, because the lawyer's answer (F2) may change it |
| Recommended resolution | Add the table to Part 3 at its next revision. Confirm the rule for profile photos with F2 |
| ADR required | No |
| Priority | **P2** |

## DISC-037 — No document names an image library or an S3 client

| Field | Content |
|---|---|
| Document | SAD §5.3 and `KF-S2-MEDIA-003` (re-encode, strip EXIF, thumbnails); Blueprint §3 |
| Current implementation | `sharp` 0.35.6 (Apache-2.0, on libvips), which Next.js already brings into the lockfile. No S3 client: the four requests and the two kinds of link are signed in `shared-kernel/storage/presign.ts`, checked against the example that AWS publishes |
| Approved design | **Silent** on both. A PDF is checked and not written anew, because nothing approved can do that; its link always downloads |
| Impact | Low. Both sit behind one file each |
| Recommended resolution | Name both in Blueprint §3 at its next revision. Consider a virus scanner before production (S8) |
| ADR required | No |
| Priority | **P3** |

## DISC-038 — What a correction of attendance holds, and who decides on an event that waits

| Field | Content |
|---|---|
| Document | Domain Model §2.4 and Part 3 rows 24 to 26; API Contract §2.6 and §5.3; `KF-S3-ATT-001`, `KF-S3-ATT-008`, `KF-S3-SYNC-005` |
| Current implementation | Three enums besides those of Part 8: `AttendanceDayStatus` (`OPEN`, `CLOSED`, with a flag for review), `AttendanceAmendmentKind` (`ADD`, `CORRECT`, `VOID`, `REVIEW`) and `AttendanceAmendmentStatus`. Events never change. A manager's decision on an event that waited is an amendment of kind `REVIEW`, so the view `attendance_entries` shows what counts: the applied events with the approved amendments in their place. Both triggers check the order on that view |
| Approved design | Names the three tables and the rules, and lists no members. It does not say where a manager's decision on a waiting event is kept |
| Impact | High if missed: without `VOID` a check-in of the wrong child could never be taken back, and a decision kept on the event would break BR-12 |
| Recommended resolution | Add the enums to Part 8 and the view to Part 3 at the next revision |
| ADR required | No |
| Priority | **P2** |

## DISC-039 — A pickup permission had no end

| Field | Content |
|---|---|
| Document | `KF-S3-ATT-002` (the decision matrix names an expired entry) vs. Domain Model Part 3 row 18 and API Contract §2.5 |
| Current implementation | `authorized_pickups.valid_until`, optional, the last day on which the person may collect the child, counted in the branch's time zone |
| Approved design | **Silent.** No column says when a permission ends |
| Impact | Low. Without it, someone let in for a week stays on the list until a person removes them |
| Recommended resolution | Add the column to Part 3 at its next revision |
| ADR required | No |
| Priority | **P3** |

## DISC-040 — The family PIN of the gate has no data behind it

| Field | Content |
|---|---|
| Document | Design System §11 and `KF-S3-FE-GATE-002` (a 4-digit family PIN as a fallback) vs. Domain Model and API Contract |
| Current implementation | None. The gate finds a child by QR code and by name, both offline |
| Approved design | **Silent.** No table or endpoint has a PIN, and nothing says who issues it or what a family is. Four digits also collide in a large branch |
| Impact | Low. Identifying a child authorizes nothing (BR-01) |
| Recommended resolution | Decide after the pilot whether search and QR are enough |
| ADR required | No |
| Priority | **P3** |

## DISC-041 — Attendance notifies people two sprints before notifications exist

| Field | Content |
|---|---|
| Document | `KF-S3-ATT-009` vs. `KF-S5-NOTIF-001` to `-004`; Domain Model Part 3 rows 47 and 48; API Contract §2.12 |
| Current implementation | Migration M-005b creates `notifications` and `notification_preferences` now. Attendance writes `IN_APP` notifications, and a safety alert also goes out by email. A new enum, `NotificationCategory` (`SAFETY`, `ATTENDANCE`): a check in the database keeps `SAFETY` from being switched off |
| Approved design | Puts both tables in Sprint 5. Names a category without listing its members |
| Impact | Medium until Sprint 5: nothing shows the notifications in the app yet (`GET /notifications` is `KF-S5-NOTIF-003`), so of all this a parent sees only the emailed safety alert. Old rows are not deleted yet either |
| Recommended resolution | Sprint 5 adds the list, push, SMS, retries with an alert, the cleanup and the other categories. Add the enum to Part 8 at its next revision |
| ADR required | No |
| Priority | **P2** |

## DISC-042 — May a parent collect their own child?

| Field | Content |
|---|---|
| Document | BR-01 and Domain Model Part 3 row 18 (nobody collects a child who is not on the approved list) |
| Current implementation | Linking a primary guardian to a child puts them on its pickup list (`authorized_pickups.guardian_id`). It counts at once when an owner or a branch manager links them; otherwise it waits for approval like any entry. They come off the list when they stop being a primary guardian. The entry copies the name, the phone and the last four characters of the national ID as they are at that moment |
| Approved design | **Silent.** The list and the guardians are two tables that know nothing of each other, so a mother nobody added by hand would be refused at the gate, with an alarm |
| Impact | High at the gate |
| Recommended resolution | Founder confirms, or prefers all guardians or none (asked on 2026-12-28). Either is a small change |
| ADR required | No |
| Priority | **P2** |

## DISC-043 — What Sprint 4 needs and API Contract §2.7 and §2.8 do not say

| Field | Content |
|---|---|
| Document | API Contract §2.7, §2.8 and §4; RBAC §3; `KF-S4-ACT-004`, `-006`, `-007`, `KF-S4-RPT-003`, `-004` |
| Current implementation | **Removing an activity** uses `activity:update`, because no role holds `activity:delete`. **Withdrawing a medication authorization** has an endpoint, under `med-auth:create`. **The opened-marker** of UXD-04 is `POST /daily-reports/{id}/open`, and approving without it is the new code `REPORT_NOT_OPENED`. **The feed** is `GET /children/{id}/feed`, by day; `GET /children/{id}/daily-reports` is the archive. New lists: `GET /medication-authorizations` and `GET /classrooms/{id}/care-due`. A dose has one window a day; a second daily dose is a second authorization |
| Approved design | Names none of these. §2.7 calls `GET /children/{id}/daily-reports` the parent feed, although Design §09 and `KF-S4-RPT-004` ask for a timeline of days |
| Impact | Medium: without a way to withdraw it, a wrong authorization could be followed until it expires |
| Recommended resolution | Add them to §2.7, §2.8 and §4 at the next revision |
| ADR required | No |
| Priority | **P3** |

## DISC-044 — When a parent sees the activities of a day

| Field | Content |
|---|---|
| Document | RBAC §3 (activity entries, PARENT "published only") vs. BR-13, which speaks of reports only |
| Current implementation | A parent sees the activities and photos of a day together with its published report, never before. Check-ins and doses of medicine appear at once. Once a report is approved, nobody can add, change or remove an activity of that day, except that a dose can always be recorded |
| Approved design | Nothing says what publishes an activity |
| Impact | Medium: families see nothing of the day but its check-in until the report is approved |
| Recommended resolution | Founder may prefer to show activities as they are logged; that would put them outside BR-13 |
| ADR required | No |
| Priority | **P2** |

## DISC-045 — What the tables of Sprint 4 hold beyond Domain Part 3

| Field | Content |
|---|---|
| Document | Domain Model Part 3 rows 20, 21, 28 and 29, and Part 8; Design System UXD-04 (DISC-007) |
| Current implementation | Migration M-005d. A new enum, `ReportSource` (`TEMPLATE`, `AI`, `EDITED`). `daily_reports.opens` says who opened the text, and `tenant_settings.require_report_open`, on by default, is the setting of UXD-04. An authorization has a window on the clock (`window_start`, `window_end`), a signed name, and who withdrew it and why; a dose has its day, a note and a `client_event_id`. A dose is unique for its authorization and day, so two teachers cannot both give it |
| Approved design | Names a window without its shape. Row 29 describes drafts by AI only, which arrive in Sprint 5, and lists an edit distance, left out until then |
| Impact | Low |
| Recommended resolution | Add the columns and the enum at the next revision |
| ADR required | No |
| Priority | **P3** |

## DISC-046 — How reports are exported, and two names that Sprint 4 adds

| Field | Content |
|---|---|
| Document | `KF-S4-RPT-005`; API Contract §2.7 and §2.13; RBAC §3; Domain Model §1.5; DISC-015 |
| Current implementation | The export is `POST /analytics/exports` with `kind: daily_reports` and the permission `analytics:export`, because `report:export` has no endpoint in §2 and so no code (DISC-015). Both belong to the OWNER alone, so nobody gains or loses anything. It gives a CSV file of published reports, at most 92 days, which only the person who asked can download, for a day. The owners are told in the app, in the notification category `REPORTS`. New event: `ReportsExported`, called `DataExported` since Sprint 7, when other kinds of export joined (DISC-049). New category: `REPORTS`, beside `SAFETY` and `ATTENDANCE` |
| Approved design | The task names §2.13 and §2.7 as its source, and `report:export` as the permission. §1.5 has no event for an export of a nursery's own |
| Impact | Low |
| Recommended resolution | Add the event at the next revision. The notice moved to the category `SECURITY`, which nobody can switch off, in Sprint 7 |
| ADR required | No |
| Priority | **P3** |

## DISC-047 — What Sprint 5 needs and API Contract §2.9, §2.12 and §2.14 do not say

| Field | Content |
|---|---|
| Document | API Contract §2.9, §2.12, §2.14; RBAC §3, §5, FL-09; Domain Model §1.5, §2.6, §2.9; `KF-S5-AI-007`, `KF-S5-COMM-002` to `-007`, `KF-S5-NOTIF-001` to `-004` |
| Current implementation | **AI settings** are changed with `settings:update`, because RBAC §5 gives the switch and the language to the OWNER while `ai:configure` belongs to the platform alone. **Incidents**: a record of a phone call and closing have endpoints, under `incident:update`; one filed by mistake is closed before the approval and never reaches the family. A new event, `IncidentApproved`, tells the family. **Conversations**: with one teacher (`TEACHER`), or with the office of the branch (`OFFICE`). The reception answers for the office. Where a branch has none, the BRANCH_MANAGER does, and never sees what a teacher and a parent write. Whether a conversation is open is worked out each time: when a teacher no longer teaches the child, the teacher loses it, and the next one starts anew. Recalling, marking as read and the list of allowed contacts have endpoints. **Announcements**: a TEACHER holds `announcement:create` alone, and so does not see their draft again. **Notifications**: push subscriptions and the acknowledgment of a safety alert have endpoints. OWNER and BRANCH_MANAGER hold `notification:update` for their own preferences since the founder's decision of 2026-12-30 |
| Approved design | §2.14 gives `PATCH /ai/settings` to `ai:configure (tenant subset)`, which no tenant role holds. §2.9 has no endpoint for the phone call that BR-14 demands. The rest is silent |
| Impact | Medium. A branch without a reception had nobody to answer the office conversation, and a manager could not choose their notifications |
| Recommended resolution | Decided by the founder on 2026-12-30: a BRANCH_MANAGER answers the office conversations of a branch without a reception, and OWNER and BRANCH_MANAGER may change their own notification preferences. Both are in the matrix of RBAC §3 |
| ADR required | No |
| Priority | **P2** |

---

## DISC-048 — What Sprint 6 needs and API Contract §2.11 does not say

| Field | Content |
|---|---|
| Document | API Contract §2.11, §3.2; RBAC §3, FL-03; BRD BR-06 to BR-10; Domain Model §1.5, §2.7; `KF-S6-BILL-003` to `-011`, `KF-S6-PAY-001` to `-007` |
| Current implementation | **Permissions**: approving a manual discount and a credit note use `fee-plan:approve`, which the OWNER alone holds, because the matrix has no code for either (and DISC-015 forbids a new one). Reversing a payment and using credit are `payment:create`, for the accountant. A RECEPTIONIST records CASH only. **Endpoints that §2.11 does not list**: discount rules, the history of assignments, the preview of a cycle, the progress of a run, discarding a draft, the approval of a discount, reversal, `apply-credit`, `/me/balance`, and approval and rejection of credit notes. **Late fee** (BR-10): an invoice is immutable (BR-08), so a late fee is a draft invoice of its own, kind `PENALTY`, once for each overdue invoice, which the accountant issues or discards. It is off by default. **Balance**: every guardian of a child sees its invoices as owed; payments and credit are seen by the guardian who paid. A parent still sees the invoices of a child who left. Credit is used by a call and never by itself. `CLOSED` is not used. **Choices made while building**: a paused child is billed, because the place is kept. A child who leaves counts as a sibling until the cycle ends. A YEARLY or ONCE fee is billed whole and once, and only MONTHLY is prorated. A RECEPTIONIST sees the receipts of cash only. Reversing a payment tells nobody by itself. A credit note on a paid invoice frees the payments that came last first, as credit. `InvoiceOverdue` comes again for each reminder, with `is_reminder`. A run of a cycle is audited as `INVOICE-RUN-REQUESTED` |
| Approved design | §2.11 lists the main endpoints only. BR-07 asks for the owner's approval of manual discounts without saying which permission. BR-10 calls a late fee configurable without saying where it is recorded |
| Impact | Medium. Money and who may move it |
| Recommended resolution | In force for the pilot since 2027-01-01, when the founder asked for the recommended answers: the owner alone approves discounts and credit notes, both guardians of separated parents see the whole invoice, due after 7 days, reminders after 3, 7 and 14 days, no late fee. The founder may change each |
| ADR required | No |
| Priority | **P2** |

---

## DISC-049 — What Sprint 7 needs and API Contract §2.13, §2.15 and §2.17 do not say

| Field | Content |
|---|---|
| Document | API Contract §2.13, §2.15, §2.17; RBAC §3, §7; BRD §8.1, BR-17; Design System §06, §10; Domain Model Part 3 rows 51 to 54, Part 6.1; SAD §4.3; `KF-S7-ANLY-002` to `-006`, `KF-S7-PLAT-001` to `-006` |
| Current implementation | **KPIs**: collection is what is paid of the invoices of the running cycle, less credit notes. Occupancy counts the places of active classrooms. A day on which nobody came is a closed day, because no branch has a calendar of working days. A report counts as opened on the same day when a guardian fetched it that day. The staff ratio of Design §10 is left out: nothing records who works on which day. **Who sees money**: a BRANCH_MANAGER gets no money from `/analytics`, because Design §06 hides financial analytics from them, although `/invoice-aging` shows them the balances of a branch. **Targets and alerts**: no document gives the numbers, so the settings start with a target of 85% occupancy, 95% collection and 70% engagement, and with alerts at a drop of 5 points in occupancy over the period, one invoice 30 days late, and a serious incident 24 hours without an answer. The owner can change each of them. **Exports**: `analytics:export` belongs to the OWNER alone (RBAC §3), while `KF-S7-ANLY-005` speaks of an export by a BRANCH_MANAGER and Design §06 shows exports to the ACCOUNTANT. The code limits what each of them would get, and the matrix is unchanged, so only the OWNER can export today. An export holds at most 92 days, and a failed one is asked for again. **Endpoints that the contract does not list**: revenue trends, the lists of exports and grants, the download of a full export, `/break-glass-grants` for the owner (with `audit:read`, because `breakglass:read` has no code, DISC-015). **Break-glass**: the person who asks gets access at once, without a second person; it is for reading only, through the ordinary GET endpoints, named by the header `X-Break-Glass`. The content of conversations stays closed (FL-09), and so do national ids in full (FL-06). RBAC §3 also gives U on the organization and on users under a grant; that is not built. RBAC §7 lists the expiry as an event: the entry of the opening says when it ends, and there is no second one. The owners are told in a notification category of its own, `SECURITY`, that cannot be switched off. A full export can be made without a grant and downloaded only with one. It holds national ids and medical notes in clear, because the nursery needs them, so whoever of the platform's staff downloads it can read them. It lists photos and documents by their keys in the storage and does not contain them. **Lifecycle**: a requested deletion closes the nursery and can be taken back by a reactivation; nothing purges yet. **Not built**: `PATCH /platform/tenants/{id}/subscription`, which no task of the backlog names |
| Approved design | §2.13 and §2.17 list the main endpoints only. Domain Part 6.1 wants the grant checked in the database |
| Impact | Medium. Who may export, and who sees which figures |
| Recommended resolution | Only the owner exports during the pilot, in force since 2027-01-01, when the founder asked for the recommended answers. To change it: one line for each role in the matrix of RBAC §3 |
| ADR required | No |
| Priority | **P2** |

## DISC-050 — Charts are drawn without Recharts

| Field | Content |
|---|---|
| Document | Design System §05, §19; `KF-S7-FE-001`; DISC-007 (UXD-01) |
| Current implementation | `apps/web/components/charts` draws lines, bars, a stacked bar and a calendar with plain SVG and CSS grid, about 600 lines and no dependency. Every chart has a sentence for screen readers, arrow keys and a table in its place. Occupancy by branch is a bar chart and not a donut, because shares of several branches are compared. The time axis runs from left to right in Arabic too, behind the constant `TIME_AXIS`: the recommendation of UXD-01, which the founder has not confirmed |
| Approved design | Recharts, themed, with a layer for right-to-left labels |
| Impact | Low. No page loads a chart library, a chart is in the first paint without being measured, and labels in Arabic need no layer |
| Recommended resolution | Keep. Take a library when a chart is needed that these parts cannot draw, such as the forecast band of Phase 2 |
| ADR required | No |
| Priority | **P3** |

## DISC-051 — The second factor comes before the session, and before the MVP for platform staff and owners

| Field | Content |
|---|---|
| Document | API Contract §2.1; RBAC §1.1, SEC-AUTH-006; Domain Part 3 row 10; finding 1 of `20_Security_Self_Assessment.md` |
| Current implementation | A SUPER_ADMIN, and since 2027-01-01 an OWNER, needs an authenticator app at every sign-in. After the right password, `/auth/login` and `/auth/invitations/accept` answer with a challenge for ten minutes and open no session. `/auth/mfa/enroll` and `/auth/mfa/verify` are public and take that challenge: a signed-in user calling them, as §2.1 has it with `user:update`, would already be in. Verifying opens the session. A code or a recovery code works once, and five wrong ones lock the step for longer each time (`AUTH_MFA_CODE_INVALID` is new). There are ten recovery codes, shown once. For a lost phone without them, platform staff take the app off an owner's account on the page of the nursery, after a call on the number in the contract; the reason is in the audit log of the nursery. For platform staff an operator runs `reset-second-factor.js`. The person gets an email when an app is set up or removed |
| Approved design | Enrollment only, by a signed-in user, with enforcement after the MVP, first for SuperAdmin and Owner |
| Impact | Medium. Platform staff and owners cannot sign in without the app. Nothing changes for the other staff of a nursery, and for parents |
| Recommended resolution | Keep. Owners followed before the first nursery, so that nobody has to be moved. Who needs the app is the set `SECOND_FACTOR_ROLES` in `session-policy.ts` |
| ADR required | No |
| Priority | **P2** |

## DISC-052 — The owner imports the data of a nursery, and the platform's staff only check the file

| Field | Content |
|---|---|
| Document | `KF-S8-PLAT-001`, `-002`; BRD BR-17; RBAC §3; API Contract §2.17; Database Architecture (pickup authorizations) |
| Current implementation | **Who**: `POST /children/import` belongs to the OWNER, because it needs `child:create` in the whole nursery. The platform's staff have `POST /platform/tenants/{id}/import-check`, which says what is wrong with a workbook and compares it only with the names of branches, classrooms and fee plans. It does not say who is registered already, whose phone a number is, or whether a classroom is full. **The file** is read in memory and never stored or logged; the audit log keeps its SHA-256 and the counts. **Rules**: a row with an error keeps the whole file out. A child is recognised by name and birthday, a guardian by phone, so the same file can be sent again. An import cannot go over the capacity or the ages of a classroom; the admission form can, with a reason. **Left out of the workbook**: national ids, consents, discounts, attendance and old balances. **New endpoint**: `GET /platform/tenants/{id}/setup`, counts only |
| Approved design | `KF-S8-PLAT-001` speaks of a guided import by customer success. BR-17 closes the data of a nursery to the platform's staff without break-glass, and break-glass is for reading only. A pickup authorization names a user of the nursery as the one who gave it |
| Impact | Medium. Customer success guides the import and cannot press the button for the owner |
| Recommended resolution | Keep for the pilot, in force since 2027-01-01, when the founder asked for the recommended answers. If customer success should import on behalf of an owner later, it would need a written permission of the nursery and a grant that can write |
| ADR required | If the platform's staff are to write |
| Priority | **P2** |

## DISC-053 — A teacher deletes a photo added by mistake

| Field | Content |
|---|---|
| Document | RBAC §3 (media assets: TEACHER "C R"); API Contract §2.10; `KF-S4-ACT-008` |
| Current implementation | A TEACHER holds `media:delete`, but only for a photo that they added to an activity of their own, and only until the report of the day is approved. Every other file is refused with `SCOPE_DENIED`: a classroom photo, a photo of an incident, a child or a pickup person, a document. OWNER and BRANCH_MANAGER delete as before, also after the approval |
| Approved design | A TEACHER cannot delete a file. To take a photo away, the whole entry had to be deleted and logged again |
| Impact | Low. A photo of the wrong child goes away at once instead of with its entry |
| Recommended resolution | Keep. Working choice of 2026-12-30, in force since 2027-01-01, when the founder asked for the recommended answers. To take it back: one line in the matrix of RBAC §3, and the button in the day's log |
| ADR required | No |
| Priority | **P3** |

---

## Summary

| Priority | Count | IDs |
|---|---|---|
| P0 | 0 | — (all three original P0 entries are closed: DISC-001 by the monorepo tree, DISC-003 by ADR-010 merged and ratified, DISC-005 by `git init`. Counts corrected 2026-11-06.) |
| P1 | 5 | DISC-006 (F4/F2), DISC-007 (UXD-02/03), DISC-008, DISC-009, DISC-013 |
| P2 | 18 | DISC-014, DISC-015, DISC-016, DISC-019, DISC-023, DISC-025, DISC-033, DISC-036, DISC-038, DISC-041, DISC-042, DISC-044, DISC-047, DISC-048, DISC-049, DISC-051, DISC-052 (plus items contained within DISC-006/007) |
| P3 | 22 | DISC-010, DISC-006 (F3), DISC-018, DISC-024, DISC-026, DISC-028, DISC-029, DISC-030, DISC-032, DISC-034, DISC-035, DISC-037, DISC-039, DISC-040, DISC-043, DISC-045, DISC-046, DISC-050, DISC-053 |
| Resolved | 10 | DISC-002 (closed by `KF-S0-DOC-001`), DISC-004 (closed by `KF-S0-DOC-002`), DISC-020, DISC-027, DISC-011, DISC-012 (closed by `KF-S0-API-003`'s manifest regeneration), DISC-021, DISC-022, DISC-031, DISC-017 |

**No discrepancy requires reversing an approved architectural decision.**

> **Summary refreshed 2026-11-06 (planner).** The paragraph that stood here said the risk concentration was DISC-003 (TR-10) because "it is the only entry where the answer is unknown". That was true when this register was written on 2026-08-10 and is **false now**: TR-10 was answered by `KF-S0-RLS-001` with 26/26 probes and ADR-010 is merged and ratified. Leaving it would have repeated the DISC-002 failure mode — a document a reader trusts while it points at something that no longer exists.
>
> **Where the risk actually sits now.** Not in anything unknown; in what is unexecuted. `DISC-009` (external accounts) still blocks `KF-S0-OPS-001`, and OPS-001 in turn blocks `KF-S0-CI-001`, `CI-002` and `CI-004` — four tasks, including every blocking CI gate the architecture relies on, waiting on one external decision. `DISC-002` (the README naming deleted directories) was the other half of this concentration and closed on 2026-12-28 with `KF-S0-DOC-001`.
>
> The P1/P2/P3 counts below include the sub-items contained within DISC-006 and DISC-007, so they exceed the number of ids listed on each row; that is intentional and is noted here rather than "corrected".
