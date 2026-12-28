<!-- Title: KF-S1-AUTH-003 — Login endpoint -->

## Task

<!-- Task id and a link to its spec in docs/09_Execution/ -->

## What and why

<!-- What changes for a user or a developer, and why. -->

## Screenshots

<!-- UI changes only: Arabic (RTL) and English (LTR). Otherwise write "No UI change". -->

## Checklist

<!-- Tick what is done. Where an item does not apply, write "n/a" and the reason next to it; do not leave it silently empty. Full list: docs/09_Execution/15_Definition_of_Done.md -->

- [ ] Tests cover the change, including the cases that must be refused
- [ ] OpenAPI parity: the spec changed first, and `openapi:check` and `generate:check` pass
- [ ] Isolation suite passes and covers every new table and endpoint
- [ ] Audit events are emitted with the documented codes
- [ ] Design QA: tokens only, RTL, dark theme, keyboard, contrast
- [ ] Docs updated where behavior changed

## Risk

<!-- What could go wrong, and how to undo it. Required for billing, attendance, auth, tenancy and migrations. -->
