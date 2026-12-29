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
- **Before a branch closes**, `DraftSchedule` drafts what nobody drafted, `KF_REPORT_DRAFT_LEAD_MINUTES`
  ahead, and later what a tablet sends late. One job for a classroom and day. Nobody approves
  for the teacher.
- **An export** (`ReportExports`, `ExportWorker`) holds published reports only. Whoever asked
  downloads it, for a day. The request and the finished file are in the audit log as SEC-DATA-001,
  and the owners are told.
- **The preview is the published report**: `ReportReader.family` and `publishedView` make both.
- **Doses** are not part of a report, because one may be given after the approval.

## Medication (FL-08)

- **A guardian signs, a manager approves.** The signature is of the parent's account, or of a paper
  that staff hold, and then they name the guardian. The family withdraws it at any time, at once.
- **Whether a dose may be given** is decided by `refusalOf` in `domain/medication.ts`, by the
  server's clock at the branch. A trigger checks it again. One authorization is one dose a day; for
  two a day the family signs twice.
- **A dose** repeats what was authorized, and never changes. `DosesService` puts it into the day
  of the child too, where nobody edits it, and tells the rest with `MedicationAdministered`.
- **Values stay out of the audit log**, because they are medical.
- **What is due** (`CareDueService`) is worked out on every read, for the children who came.

## What a family sees (DISC-044)

- **`FeedService`** gives the days of a child: check-ins and doses at once, activities, text and
  photos only with the published report. Staff who open the feed see the same.
- **Photos** (`DayMedia`) are left out, not marked, when a consent is missing, so their ids reach
  nobody. A photo that came after the approval was not approved and stays out too.
- **Adding a photo** to an activity (`ActivityMedia`) is for its author, with `PHOTO_INTERNAL`,
  until the approval. Taking one away is possible later too.
- `test/feed.integration.mjs` holds the consent rules (KF-S4-QA-002) and measures the first page
  against the 500 ms of the NFR.
