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
