# `modules/communication` — Communication

**Domain Model:** Part 2 §2.9 Communication (Messaging, Notifications, Announcements) and §2.6 Incidents
**SAD:** §3.1 Module Map, row **Communication** — Announcements, direct messaging, incident reports, notification dispatch preferences, quiet hours.

Sprint 3 brought the part that attendance needs (`KF-S3-ATT-009`), and Sprint 4 the inbox and the
notice of a published report. Sprint 5 brings incidents, conversations, announcements, the other
channels and the preferences. The tables of all of them are here since `M-005g`.

- `Notifier` writes what a person sees in the app, once for each event.
- `AttendanceNotices` decides who hears about attendance. It runs in the worker.
- `ReportNotices` tells the family that a report was published, in the category `REPORTS`,
  and the owners that somebody exported reports.
- `IncidentsService` files, reviews, approves and closes incidents (BR-14). One record is about one
  child, and no text may name another child of the same event (`domain/incident.ts`). A family sees
  an incident once a manager approved it, and nothing of the review. A SERIOUS one is closed only
  after a phone call that reached a guardian; the database holds that too.
- `IncidentNotices` tells the managers of a new one and the guardians of an approved one. SERIOUS
  goes out as `SAFETY`, with an email that does not say what happened.
- `IncidentPhotos` is the policy for photos of an incident. Only those that were there at the
  approval are shown.
- `ConversationAccess` decides who takes part in a conversation. It is worked out with each request:
  a teacher who no longer teaches the child has lost it, and the next one starts anew. Owners and
  branch managers see who writes to whom, and never what (FL-09).
- `ConversationsService` opens conversations between the pairs that are allowed, and escalates one
  for an hour because of an incident about the same child.
- `MessagesService` sends, recalls and reads. What a parent writes to a teacher in the quiet hours of
  the branch waits for their end (BR-18). Each view with an escalation is a `SEC-MSG-001`.
- `MessageDelivery` announces what waited, every minute, and `MessageNotices` tells the other side.
- `AnnouncementsService`: everyone writes a draft, and an owner or a branch manager publishes it.
  The audience is within the author's scope. What was published never changes; a correction is
  another one with `follows_id`. `AnnouncementNotices` tells the families in the audience.
- `InboxService` is what a person reads of it, and marks as read. Nobody reads another's.
- **`SAFETY` cannot be switched off**, in `Notifier` and by a check in the database. It goes out by
  email too, also to a guardian without an account.
- A notification holds the ids of its event and no names. The reader's language makes the text.

Other modules reach this one only through domain events, and it asks them only through their
`index.ts`: who the guardians are (Children) and who answers for a branch (IdentityAccess).
