# Analytics

The dashboard of a nursery (`KF-S7-ANLY-001` to `-006`; SAD §3.3; BRD §8.1).

## Daily figures

`kpi_daily_snapshots` has one row for each branch and day. `Projector` works a whole day out again
and stores the result. It never adds to a figure, so an event that comes twice, late or not at all
does no harm.

| When                                     | Which days                                   |
| ---------------------------------------- | -------------------------------------------- |
| Seconds after an event                   | From the day before the event's day to today |
| Every 5 minutes, for every nursery       | Yesterday and today                          |
| Once a night, after 03:00 at the nursery | The last 35, and a wrong row is logged       |
| `node dist/rebuild-figures.js [tenant]`  | All of them, after they were thrown away     |

- The figures come from the `*Facts` readers of the modules that own the records. Analytics writes
  to its own tables only (`test/analytics-boundary.test.mjs`).
- Attendance, reports and incidents go by the calendar of the branch, money by that of the nursery.
- A day of the past is worked out as it was then: `child_placements` and `classroom_places` are
  written by triggers, and money comes from what moved an invoice and when. `report_opens` holds the
  first time a guardian opened a report.
- What does change the past: another time zone or billing day in the settings, and a child that is
  deleted because it was entered by mistake.
- `computed_at` says when a row was last found to be right.

## Dashboard

`GET /analytics/overview` answers with the KPIs, the branches and the alerts of a range; the trends
and the ages of the balances have endpoints of their own.

- What the dates of a range add up to (attendance, revenue, engagement) is compared with the period
  before it. What is counted as a day ends (occupancy, collection, balances) comes from the newest
  day.
- `null` means that there is nothing to work it out from. It is not zero.
- `Sight` says who sees what: an OWNER everything, a BRANCH_MANAGER their branches without money,
  an ACCOUNTANT money only. An endpoint of which nothing is left answers `SCOPE_DENIED`.
- `projected_at` is the oldest `computed_at` of the rows of the newest day.
- An answer stays in Redis for 60 seconds, under a key with the person's sight and the version of
  the settings.

The rules of the alerts are pure functions in `domain/alerts.ts`. Their thresholds and the targets
of the KPIs are in the settings of the nursery (`analytics`), and each rule can be turned off.
Unanswered incidents are counted when the overview is asked for, not from the daily figures. The
filter of an alert's link has the names of the list that it opens.

## Exports

`POST /analytics/exports` and `POST /audit-log/exports` write a row in `data_exports`; the queue
`exports` makes the file, CSV or XLSX, and `MadeFiles` in `modules/media` keeps it for a day.

- `domain/exports.ts` says which kinds a role gets, and `ExportsService.limits` in which branches.
  Both are stored with the request. Today the OWNER alone may export at all (DISC-049).
- `ExportTables` has one query for each kind. Reports are published ones only (BR-13), invoices
  issued ones only. Money is in pounds, not piastres.
- Only the person who asked can download the file. The list shows the others that it exists.
- The request and the finished file are in the audit log as SEC-DATA-001, and `DataExported` tells
  the owners in the category `SECURITY`, which cannot be switched off.
- A file that could not be made after the last attempt is `failed`; the person asks again.
