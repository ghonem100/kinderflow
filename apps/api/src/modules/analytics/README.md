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
