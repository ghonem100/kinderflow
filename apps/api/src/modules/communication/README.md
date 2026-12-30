# `modules/communication` — Communication

**Domain Model:** Part 2 §2.9 Communication (Messaging, Notifications, Announcements) and §2.6 Incidents
**SAD:** §3.1 Module Map, row **Communication** — Announcements, direct messaging, incident reports, notification dispatch preferences, quiet hours.

Sprint 3 brought the part that attendance needs (`KF-S3-ATT-009`), and Sprint 4 the inbox and the
notice of a published report. Sprint 5 brought incidents, conversations, announcements, the other
channels and the preferences.

- `Notifier` decides who is told of an event and how, once for each event. The app shows it at once.
- `NotificationDispatch` sends the rest, with a queue for each channel, eight attempts and a dead
  letter. The row says what is still to be sent, and a job every minute starts what is due. What stays
  undelivered is an error in the log, which operations are alerted by.
- `NotificationChannels` holds `EmailChannel` and `PushChannel`. A new provider is one class more that
  implements `OutsideChannel`. SMS and WhatsApp have none, because there is no provider account yet.
- `NotificationCleanup` deletes what is older than `KF_NOTIFICATION_RETENTION_DAYS`.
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
  The reception answers for the office of a branch. Where there is none, the branch manager reads
  and answers it, until there is one (DISC-047). Without either, the office is not offered.
- `ConversationsService` opens conversations between the pairs that are allowed, and escalates one
  for an hour because of an incident about the same child.
- `MessagesService` sends, recalls and reads. What a parent writes to a teacher in the quiet hours of
  the branch waits for their end (BR-18). Each view with an escalation is a `SEC-MSG-001`.
- `MessageDelivery` announces what waited, every minute, and `MessageNotices` tells the other side.
- `AnnouncementsService`: everyone writes a draft, and an owner or a branch manager publishes it.
  The audience is within the author's scope. What was published never changes; a correction is
  another one with `follows_id`. `AnnouncementNotices` tells the families in the audience.
- `InboxService` is what a person reads of it, marks as read, and acknowledges when it is `SAFETY`.
  Nobody reads another's.
- `PushSubscriptionsService` keeps the browsers of a person. An address that is not at the push service
  of a browser is refused, because the server sends requests to it.
- **`SAFETY` cannot be switched off**, in `Notifier` and by a check in the database. It goes out by
  email too, also to a guardian without an account.
  Quiet hours hold back every other push and email, and never what the app shows.
- A notification holds the ids of its event and no names. The reader's language makes the text.

## What a person gets until they choose

The same for every role. `domain/notification.ts` holds it.

| Category                            | In the app | Push   | Email  | SMS    |
| ----------------------------------- | ---------- | ------ | ------ | ------ |
| `SAFETY`                            | always     | always | always | always |
| `INCIDENTS`, `ANNOUNCEMENTS`        | on         | on     | on     | off    |
| `ATTENDANCE`, `REPORTS`, `MESSAGES` | on         | on     | off    | off    |

Push needs a key pair (`KF_VAPID_*`) and a browser that subscribed. Nothing goes out by SMS yet.

Other modules reach this one only through domain events, and it asks them only through their
`index.ts`: who the guardians are (Children) and who answers for a branch (IdentityAccess).
