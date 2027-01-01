# `modules/iam` — IdentityAccess

**Domain Model:** Part 2 §2.2 Identity & Access (Users, Roles, Permissions)
**SAD:** §3.1 Module Map, row **IdentityAccess** — AuthN (JWT, refresh), users, roles, permissions, sessions, MFA readiness.

**A session is a refresh-token family.** PostgreSQL holds the family
(`refresh_token_families`) and is the record. Redis lists the sessions whose access
tokens may be used now, and the guard asks it on every request.

| To do this                       | Call, inside a unit of work                 |
| -------------------------------- | ------------------------------------------- |
| end one session                  | `SessionService.revoke(sessionId, reason)`  |
| end all of a user's              | `SessionService.revokeUser(userId, reason)` |
| end all of the tenant's          | `SessionService.revokeTenant(reason)`       |
| make a user's old roles stop now | `SessionService.permissionsChanged(userId)` |

**What a caller may do** comes in two steps. `PermissionGuard` compares the route's one
code with the token's roles. `ScopeGuard` then reads the grants from `user_roles` and
keeps only those whose role holds that code, so a scope never widens another role.
Change a grant and call `permissionsChanged` in the same unit of work.

**From a password to a session** there is one way, `SecondFactorService.signIn`. Platform
staff and owners get a challenge there and give a code of their authenticator app (DISC-051);
`needsSecondFactor` in `domain/session-policy.ts` says who. Nothing but this service and
the tests may call `SessionService.open`.

**Who manages whom** is in `domain/staff-policy.ts`: an owner everyone, a branch manager
the receptionists and teachers of their branches. `RoleGrants` is the only code that
adds or removes a role, and `InvitationService.issue` the only one that makes a link;
send its email after the unit of work commits.

The caller writes the audit entry. Tests: `pnpm --filter @kf/api test:auth`.

Other modules reach this one only through `index.ts` or domain events — never
by deep import, and never by touching its tables.
