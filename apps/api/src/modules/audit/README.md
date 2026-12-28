# `modules/audit` — reading the audit log

**API Contract:** §2.15 · **RBAC:** §6 (who reads what) · **Task:** `KF-S1-AUDIT-002`

Entries are written by `AuditWriter` in the shared kernel, and only there. This module
reads them. It has one GET route and no other, which `test/audit-log.integration.mjs`
checks against the route table.

`domain/subsets.ts` decides who sees what. A module that adds a table about money adds
its name to `FINANCIAL_ENTITIES` there; anything else is operational.

Platform staff have `platform:audit:read`, for which the API Contract names no endpoint
yet. The nursery's log is closed to them until break-glass (Sprint 7).
