# Security self-assessment (KF-S7-QA-004)

Made on 2026-12-29 against the chapters of OWASP ASVS 5.0, level 2, by the same side that wrote the code. It says where each chapter stands and what proves it. It is not a penetration test and does not replace one.

**Result**: no known finding of high severity in the code. Three things are open that level 2 asks for or that this task names: a second factor for owners (finding 1; platform staff have one), the ZAP scan and the checks of a real deployment, both of which need the staging server.

## By chapter

| Chapter                       | State                    | What proves it                                                                                                                                                    |
| ----------------------------- | ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| V1 Encoding, injection        | Met                      | SQL only through Prisma or tagged templates; React escapes; cells of an export cannot become formulas (`exports.integration.mjs`)                                 |
| V2 Validation, business rules | Met                      | Every request body has a schema that equals the contract (`dto-parity.test.mjs`); unknown fields are refused; idempotency keys                                     |
| V3 Web frontend               | Met                      | Policy with a nonce for each page, HSTS, no frames (`headers.spec.ts`); every screen of the browser suite fails if the policy blocks something; cookies `HttpOnly`, `SameSite=Strict` |
| V4 API                        | Met                      | Contract and code are compared in CI; answers of the API may not be cached, framed or sniffed (`api-bootstrap.test.mjs`)                                          |
| V5 Files                      | Met                      | Type by content, re-encoded, EXIF removed, others quarantined (`media-files.test.mjs`, `media.integration.mjs`); links are signed and short                        |
| V6 Authentication             | **Partly**, finding 1    | Argon2id, 10 characters, list of leaked passwords, lock that grows (`login.integration.mjs`, `password-reset.integration.mjs`); an authenticator app for platform staff (`second-factor.integration.mjs`) |
| V7 Sessions                   | Met                      | Rotation, a reused token ends the family, 12 hours for admin roles (`sessions.integration.mjs`)                                                                   |
| V8 Authorization              | Met                      | Every role against every endpoint (`rbac-matrix.integration.mjs`), every table and endpoint across nurseries (`test/isolation`), row level security below all of it |
| V9 Tokens                     | Met                      | RS256 only, type and expiry required, 15 minutes                                                                                                                  |
| V10 OAuth, OIDC               | Does not apply           | Not used                                                                                                                                                          |
| V11 Cryptography              | Met                      | AES-256-GCM for medical fields, identity numbers and archives; keys come from the environment                                                                     |
| V12 Communication             | **Open**, deployment     | TLS ends at a proxy that does not exist yet                                                                                                                       |
| V13 Configuration             | Partly, findings 2 and 3 | Start is refused without the needed settings; secrets scan and dependency audit on every PR; images run without root and are scanned                              |
| V14 Data protection           | Met                      | No personal data in logs (`redaction.ts`), purge after deletion, exports noted and told to the owners                                                             |
| V15 Architecture              | Met                      | Module boundaries in CI; least privilege of the database roles                                                                                                    |
| V16 Logging, errors           | Met                      | Audit log with a hash chain, checked each night against an anchor elsewhere (`chain-check.integration.mjs`); errors say nothing of the inside                     |
| V17 WebRTC                    | Does not apply           | Not used                                                                                                                                                          |

## What the task asked for

| Asked for                                    | State                                                                                                                                      |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Every role × every endpoint, from the contract | Done, in CI since Sprint 2. No unexpected allow                                                                                          |
| Headers                                      | Done. Before, the web app sent none                                                                                                        |
| Rate limits of each tier, with `Retry-After` | Done for RL-A, RL-B, RL-C and RL-T. RL-T, 3,000 a minute for a nursery together, did not exist before (`guards.integration.mjs`)          |
| Upload corpus again                          | Done                                                                                                                                       |
| ZAP baseline                                 | **Not done**: it runs against staging, which does not exist                                                                                |

## Findings

| #   | Finding                                                                                                                                                                                                                                                                       | Severity | State                                                                                  |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- | -------------------------------------------------------------------------------------- |
| 1   | A nursery's staff have no second factor. When this was first written, nobody had one. An account of platform staff, which reaches the export of every nursery, now needs an authenticator app (DISC-051). Level 2 asks for it from owners too. | Medium | Closed for platform staff on 2026-12-29. Open for owners: one role in `session-policy.ts`, and an owner's way back after losing the phone |
| 2   | `KF_WEB_STUB_AUTH=1` opens a stand-in for the sign-in, also in a production build, because the browser tests use one. It shows screens and gives no access to the API.                                                                                                        | Low      | Open. The deployment must not set it; add it to the smoke test of the first deployment |
| 3   | API and worker sign in to the database as the same role. A role for the worker exists and is not used yet.                                                                                                                                                                   | Low      | Open                                                                                   |
| 4   | The policy allows style attributes and one style element of the toast library, by its hash. Neither can run code.                                                                                                                                                             | Info     | Accepted                                                                               |
| 5   | No virus scanner for uploads. Pictures are written anew; a PDF is checked for active content only.                                                                                                                                                                            | Low      | Open                                                                                   |

## Before the beta

1. ZAP baseline and a check of the TLS settings on staging.
2. A person from outside looks at sign-in, billing and the gate.
3. A decision on when owners get a second factor (finding 1).
