# `modules/media` — Media

**Domain Model:** Part 2 §2.10. **SAD:** §3.1, row Media, and §5.3.

Files: upload links, checking and cleaning, links to open them, storage use.

1. `POST /media/uploads` checks who may add the file and the quota, and gives a signed PUT
   link. Storage refuses another type or length.
2. `POST /media/uploads/{id}/complete` publishes `MediaUploaded`.
3. The worker compares the content with the announced type. A picture is decoded and
   written anew, without EXIF. A file that fails is `QUARANTINED` and not kept.
4. `GET /media/{id}` gives links for five minutes. Scope and consent are checked each time.

| You want to                          | Use                                                       |
| ------------------------------------ | --------------------------------------------------------- |
| let files belong to something new    | `MediaOwners.register(type, policy)` in your module       |
| point a record to a file             | `MediaFiles.attach`, and `discard` when it is given up    |
| show small pictures in a list        | `MediaFiles.thumbs(ids)`, after checking who may see them |
| make a file yourself, as an export   | `MadeFiles`. It is gone after a day                       |
| know how much storage a nursery uses | `StorageQuota` in Tenancy                                 |

- This module knows no children. Their rules are in `modules/children/application/child-media.ts`.
  Those of activities are in `modules/activities/application/activity-media.ts`, and
  of incidents in `modules/communication/application/incident-photos.ts`.
- The checked file is stored under another key than the upload, because the uploader's link
  still works for a while.
- Someone who covers a whole branch deletes any file that they see. A teacher deletes only what
  a policy allows with `mayRemoveOwn` (DISC-053). Leave it out, and teachers delete nothing.
- Deleting hides a file at once. An hourly sweep frees the storage after
  `KF_MEDIA_PURGE_AFTER_DAYS`, and that of unused uploads after a day.
- The bucket must stay private, and must allow PUT and GET from the web app's origin (CORS).
