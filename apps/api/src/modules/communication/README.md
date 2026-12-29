# `modules/communication` — Communication

**Domain Model:** Part 2 §2.9 Communication (Messaging, Notifications, Announcements) and §2.6 Incidents
**SAD:** §3.1 Module Map, row **Communication** — Announcements, direct messaging, incident reports, notification dispatch preferences, quiet hours.

Sprint 3 brought the part that attendance needs (`KF-S3-ATT-009`); Sprint 4 added the
inbox and the notice of a published report. The other channels and the preferences are Sprint 5.

- `Notifier` writes what a person sees in the app, once for each event.
- `AttendanceNotices` decides who hears about attendance. It runs in the worker.
- `ReportNotices` tells the family that a report was published, in the category `REPORTS`,
  and the owners that somebody exported reports.
- `InboxService` is what a person reads of it, and marks as read. Nobody reads another's.
- **`SAFETY` cannot be switched off**, in `Notifier` and by a check in the database. It goes out by
  email too, also to a guardian without an account.
- A notification holds the ids of its event and no names. The reader's language makes the text.

Other modules reach this one only through domain events, and it asks them only through their
`index.ts`: who the guardians are (Children) and who answers for a branch (IdentityAccess).
