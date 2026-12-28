# `modules/tenancy` — Tenancy

**Domain Model:** Part 2 §2.1 Platform Core (Tenancy: Organization, Branches, Subscriptions, Feature Flags, Settings, Storage quotas)
**SAD:** §3.1 Module Map, row **Tenancy** — Organizations, branches, classrooms, subscription plans, quotas, feature flags.

This module depends on no other. IAM and the rest depend on it.

| To do this                               | Call                                                      |
| ---------------------------------------- | --------------------------------------------------------- |
| refuse what goes over the plan           | `PlanService.requireWithin(key, total)` in a unit of work |
| ask whether a feature is on for a tenant | `FeatureFlags.isEnabled(tenantId, key)`                   |
| read a classroom the caller may see      | `ClassroomService.get(tenantId, access, id)`              |

- Every update takes the version the client read. A stale one is `VERSION_CONFLICT`.
- `BranchService.archive` and `ClassroomService.create` lock the branch first, so a
  classroom cannot appear in a branch that is being archived.
- The first branch turns an organization from `PROVISIONING` to `ACTIVE`.
- Plan limits are `null` until F1 is decided, and `null` is not enforced. Without an
  active subscription everything with a limit is refused.

Other modules reach this one only through `index.ts` or domain events — never
by deep import, and never by touching its tables.
