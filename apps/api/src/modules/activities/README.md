# `modules/activities` — Activities

**Domain Model:** Part 2 §2.5 Daily Activities (Activities, Meals, Nap, Medication)
**SAD:** §3.1 Module Map, row **Activities** — Meals, naps, diapering, mood, photo linkage, daily report lifecycle (draft → approved → published).

## Rules

- **Payloads** have a schema per type and version in `@kf/contracts` (`ACTIVITY_PAYLOADS`). To
  change one, add a version. A shipped version never changes, because stored entries keep theirs.
- **One way in.** `ActivityRecorder` writes every activity a teacher logs: one, a whole
  classroom, or an offline batch. Each child has a unit of work of their own.
- **The device's clock** is trusted when it agrees with ours within five minutes. Otherwise its
  times, those inside a nap too, are moved by the difference.
- **An entry belongs to a day** at the branch, today or yesterday, and to the report of that day.
  Whoever changes a day locks the child first (`ChildAccess.hold`), so an approval and a late
  entry cannot pass each other. A trigger holds the same rule.
- **FL-07:** only its author corrects or removes an entry, until the report is approved. A
  removed row stays in the table.

## Daily reports (BR-13)

- **The only way to the family** is `ReportsService.approve`, which needs a person with
  `report:approve` who opened the text (UXD-04, `tenant_settings.require_report_open`).
  `test/report-publication.test.mjs` proves that no other code publishes. It is permanent.
- **`ReportStore`** makes every change of a report, **`ReportDays`** opens one: on a check-in, in
  the worker, or with the first activity. No other file writes to `daily_reports`.
- **Drafts** are written from `domain/snapshot.ts`, which Sprint 5 sends to a model too. It holds
  nothing that a person typed, and no doses. A new payload field stays out until it is named there.
- **The preview is the published report**: `ReportReader.family` and `publishedView` make both.
- **Doses** are not part of a report, because one may be given after the approval.
