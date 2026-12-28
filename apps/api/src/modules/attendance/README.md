# `modules/attendance` — Attendance

**Domain Model:** Part 2 §2.4 Attendance & Safety (Check-in/out, Amendments)
**SAD:** §3.1 Module Map, row **Attendance** — Check-in/out, pickup authorization enforcement, offline sync reconciliation, ratio snapshot.

Safety-critical: these records say who has a child. A second person reviews this module
before the beta.

## Rules

- **An event never changes** (BR-12), in code and by trigger. A correction is an amendment.
- **What counts** is `AttendanceEntries`, over the view `attendance_entries`: applied events,
  with approved amendments in their place. Never read `attendance_events` to find out who is here.
- **One way in.** `AttendanceRecorder` judges and writes every event, online or offline. The
  rules are `domain/day.ts`; a trigger checks the order again.
- **BR-01** is asked of `PickupAuthorization` with the child locked. A refusal goes through
  `PickupAlarm` and the unit of work must commit, so return the error and throw it outside.
- **The server's clock** says when. A day is a calendar day at the branch; a child collected
  before 03:00 leaves the day on which they came.
- **A day closes** in the worker (`DayClose`), at 03:00 at the branch. Who is still checked in
  is flagged; a check-out is never invented.
- **Who is here now** is `PresenceService`, read fresh each time. Nothing caches it.
- **Offline events** (`SyncService`) are judged by the lists of now, not those of the device. What
  cannot be applied waits in `ReviewsService` until the branch manager decides; nothing is dropped.
  Only an event that is malformed, or about a child out of the sender's reach, is not stored.
- **`GET /sync/state`** is the only copy of the pickup lists that leaves the server.
