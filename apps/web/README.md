# @kf/web

One Next.js app with five surfaces: `/console`, `/teacher`, `/parent`, `/gate` and `/platform`. Each has its own route group, layout, `loading.tsx` and `error.tsx`.

```bash
pnpm --filter @kf/web^... build   # the packages it imports
pnpm --filter @kf/web dev         # http://localhost:3001
```

## Signing in

`/login` signs in and returns to the page that was asked for, when the person's roles allow it. `lib/auth/session.ts` holds the session.

- The access token is in memory. The refresh token is an httpOnly cookie that script cannot read.
- `kf_session` holds the user's id and roles so that the server can pick a shell. It protects nothing: the API authorizes every request.
- Emailed links open `/reset-password#token=…` and `/accept-invite#token=…`. Browsers never send the part after `#`, so the token stays out of server logs.
- Surfaces never handle an expired session. A call refreshes the token by itself. If that fails, a sign-in dialog opens over the page, the call waits, and it completes after sign-in.
- Signing out clears the stored pages and answers from the device. Unsent events stay, and only the person who recorded them can send them.
- The API sees the visitor's address in `X-Forwarded-For`. Next.js passes on the header it receives, so a deployed environment needs a reverse proxy in front that sets it.

To see a surface without an API, `pnpm dev` sets `KF_WEB_STUB_AUTH=1`, which enables `http://localhost:3001/stub-login?role=TEACHER`. Roles: `OWNER`, `BRANCH_MANAGER`, `ACCOUNTANT`, `RECEPTIONIST`, `TEACHER`, `PARENT`, `SUPER_ADMIN`. Never set the flag in a deployed environment.

## Calling the API

`useApi()` gives a typed client and TanStack Query holds the results. `app/(platform)/platform/health/readiness.tsx` is the example to copy.

- `proxy.ts` gives every page a content security policy with a nonce (`lib/security-headers.ts`). An inline `<script>` or `<style>` needs it, and photos load only from `KF_MEDIA_ORIGIN`, which every deployment has to set.
- The browser calls `/api/v1` on this origin and `proxy.ts` forwards it to `KF_API_URL` (default `http://localhost:3000`).
- Build keys with `queryKey(surface, resource, params)`.
- A failed call throws `ApiError`. `ApiErrorCard` shows its message and support code.
- An operation marked `x-idempotency: required` throws before sending if there is no key.
- Teacher and parent results are kept on the device only when the query sets `meta: { offline: true }`. Never set it for medical or financial data.

## Forms

Name each control by the JSON Pointer of the value it holds, such as `/name/ar`. `useForm` (`lib/use-form.ts`) then builds the body, checks it against the contract's schema, sends it, and puts the schema's and the API's errors beside the right field. `components/children/child-forms.tsx` is the example to copy.

- `changesOnly` sends only what differs from the opened form. Pass the version that was read as `ifMatch: versionTag(version)`.
- An empty control is left out of the body. Add `data-nullable` when empty means "clear it".
- A form with several pages passes `reveal`, which shows the page of the field that gets the focus. `checkPart` checks one page. `components/admission/wizard.tsx` does both, and keeps a draft with `draftStore`.
- `useViewer().can('child:update')` decides which buttons and tabs a role sees. A test compares its table with the one the API seeds.

## Working offline

Teacher, parent and gate pages open without a network. Teacher and gate also record events without one.

- `app/sw.ts` is the service worker. It stores the build's static files and the surface's pages, and never an API response. It is not registered under `pnpm dev`, so use `pnpm build` and `next start` to see it.
- `useWriteQueue().enqueue(endpoint, payload)` saves an event in IndexedDB and sends it when it can. An event leaves the queue only when the server answers for it. Whoever is signed in sends everyone's events, and each one names who recorded it.
- A failed batch is retried with the same `Idempotency-Key` and the same body, first after about a second and at most every five minutes.
- An event that waits longer than 24 hours stays in the queue, and a banner names the child. Refused events and events that wait for the manager show until someone deals with them.
- Sending needs an open page: the access token lives in memory, so the service worker cannot send for a closed app.

## Attendance

`AttendanceProvider` (`lib/attendance`) serves the gate and the teacher app. Use its hooks and never call the attendance endpoints from a screen.

- `useRoster` reads the children of the branch from the device's own copy, which `GET /sync/state` keeps current. Signing out deletes it.
- `usePresence()(child)` says whether a child is in, counting events that have not synced.
- `useRecorder()` records an event. It saves first, then asks the server, and hands over to the queue under the same id when no answer comes within four seconds.
- Gate mode (`lib/gate/lock.ts`) locks a tablet with a PIN that lives on the device.
- `components/teacher/today.tsx` is the classroom. It shares `CheckInCard` with the gate, so both ask for the health alerts first.
- `components/attendance/manager` is the branch manager's side: events that wait for a decision, the days and their corrections, correction requests, and the pickup list for paper (`paper-list.tsx`; `data-print-sheet` prints a sheet of several pages in place of the page). It is online only. Times are typed on the clock of the branch (`toLocalInput`, `fromLocalInput`).
- `e2e/sync-matrix.spec.ts` holds the nine offline scenarios. Extend it with every change to the queue or to recording.

## Activities

The teacher's quick log is `components/teacher/log`. Entries travel through the same queue as attendance, to their own endpoint, and one endpoint that fails does not hold back the other.

- `lib/activity/entry.ts` builds the payload of each type. `useDescribe` turns an entry into words, for the teacher and the family alike.
- One save makes one event per child. The events wait on the device for six seconds, and "Undo" takes them back before they are sent.
- A running nap is kept in `localStorage` and becomes an entry when the child wakes, with both times.
- The medicines and gaps of the day (`GET /classrooms/{id}/care-due`) are health data. They are never kept on the device, and offline the page says so.
- Photos are added to an entry that has reached the server, in the day's log (`photos.tsx`). Its author can delete one until the report is approved (DISC-053).
- `e2e/log.spec.ts` counts the taps (BRD O1: five at most). Do not raise the number.

## Daily reports

- `components/reports` is the staff side: the day's queue and the review page. There is no "approve all" on purpose. The page tells the API that a report was opened once the end of its text has been on the screen, and approving needs that.
- `ReportView` is what the family sees. The preview before approving and the parent's page both render it. Change it in one place, and never build a second one.
- Editing one language drops the other, unless the teacher says that it is still right (`content.ts`).
- `components/family` is the parent's feed and archive. A report's address is the child and the day: `/parent/reports/{child}?date=`. Feeds hold health data, so they are never kept on the device.
- Photos come only from the `MediaRef`s in an answer. Never ask for a photo by any other id: the API leaves out what the consents do not allow, and `e2e/family.spec.ts` checks the requests.
- `components/notifications` is the bell and the inbox of every nursery surface. Opening the inbox marks everything as read except `SAFETY` alerts, which stay on top until the person confirms them (KF-S5-NOTIF-003). It makes the text of a notification from its event name. A new event needs an entry in `KNOWN` and in the messages, else the general text shows.
- `e2e/daily-loop.spec.ts` runs a day from the classroom to the family on two devices.

A draft says what wrote it (`content_source`), from which activities (`drafting.activity_ids`), and what is left of the day's quota once that is nearly used up (Design §12). Nothing on the screen names a model, a prompt or a cost: the API gives a nursery none of it (FL-10).

## Incidents

`components/incidents` serves every nursery surface: the form, the manager's review, and what the family reads and confirms (BR-14).

- Each child gets a text and a record of their own. A text that names another child of the same incident is refused by the API, and the message shows beside that text.
- A serious incident asks for what was done, and closes only after a call that a guardian answered. `REVIEW_WITHIN_MS` in `data.ts` says when a waiting one is marked as late; no document names a limit.
- `review` is null for a family, and everything that the nursery keeps for itself is in it. Never show a family anything from another source.
- Incidents are health data and are never kept on the device.

## Messages

`components/messages` is one set of screens for the family, the staff and the managers (BR-18, FL-09).

- The API decides who may write to whom, when a message arrives and who reads it: `can_send`, `delivers_at` and `content_access` of a conversation. The page repeats none of these rules.
- `delivers_at` shows above the field before anything is sent. The conversation is asked for every minute, because the quiet hours begin by themselves.
- The same text keeps its `client_message_id` until it is sent, so a second press after a lost answer sends nothing twice.
- Owners and branch managers see who writes to whom. Each request for the messages of an escalated conversation is written to the audit log, so that page asks once and does not refresh.
- A teacher has no Messages tab (Design §06). The way to them is on top of the inbox.

## Announcements

`components/announcements`. Everything starts as a draft, and only a branch manager or an owner publishes it. A published one never changes: a correction is another announcement with `follows_id`. A teacher holds only `announcement:create`, so their page has a form and no list. Drafts wait among the approvals.

## Notification settings and push

- `components/notifications/preferences.tsx` saves each box when it is ticked, and shows only the channels that work (`channels`).
- Push belongs to a browser. `lib/push/browser.ts` starts and stops it, and signing out stops it, so the next person on the device gets nothing of the last one's.
- The worker writes the text from `@kf/i18n/push` by the type of the event. A locked phone shows it to anyone, so none of these texts names a child. The language is the one of the last visit to the settings page.

## AI settings

`components/settings/ai.tsx`: an owner switches AI drafts on and off, chooses the language and sees the usage. While the platform offers no AI (`is_available`), it cannot be switched on.

## Billing

`components/billing`. Every query sits under one key (`useBillingKey`), so a write refreshes invoices, balances and ages together, and nothing about money is kept on the device. An amount is an integer of minor units: calculate with `Money` of `@kf/shared`, show it with `Money` of `components/money`, and read it with `AmountInput`, which accepts Arabic digits and never guesses (`1.500` is refused). ESLint refuses arithmetic on a name that ends in `_minor`.

- **A month** (`cycle.tsx`): the preview, the run with its progress, the drafts, and issuing. What stands out comes first. A draft with an unusual or zero total has to be ticked by hand, and one with a manual discount cannot be ticked before the owner approves. Issuing sends the versions on the screen, 200 at a time, and a retry repeats the same keys.
- **An invoice** (`invoice.tsx`): only a draft changes. After that a credit note takes something off, once the owner approves it.
- **A payment** (`record-payment.tsx`): the guardian, the split (oldest first, or by hand), the receipt as it will be, and only then the request. It sends the split that was on the screen. The same content keeps its idempotency key even when the preview is closed and opened again. Reception records cash only.
- **A receipt** (`receipt.tsx`) is downloaded or printed by the browser: only what has `data-print` goes on paper.
- **The parent's page** (`family.tsx`) asks for the balance on every visit and never shows a stored one. There is no payment in the app: the owner writes how to pay in the settings (`components/settings/billing.tsx`, hidden until the server serves `billing`).
- **Who sees what**: the accountant has the navigation, the owner comes by the billing page, and reception and managers see the fees tab of a child. An accountant sees names of children and nothing else about them.

`e2e/billing-api.ts` is the stand-in. It keeps the rules: versions, idempotency keys, oldest invoice first, credit. `billing-cycle.spec.ts` runs a month for a hundred children and prints the time it took.

## Approvals and the manager's first page

`components/approvals` puts everything that waits for a branch manager on one page (KF-S7-FE-004). `useApprovals` reads the six lists and `waitingIn` counts them, for the inbox and for the first page alike. Each list is the same query and the same card as on the page it comes from, so a decision made anywhere shows everywhere. A new kind of approval needs an entry in `APPROVAL_KINDS`, `useApprovals` and `SINCE`. A list that could not be read says so: silence would read as "nothing waits".

## Figures and charts

- `components/analytics` reads `/analytics`: the owner's first page (`components/dashboard/owner.tsx`), the figures on the manager's first page, and `/console/analytics` behind both. The API leaves out what a role may not see, so no page checks for money. Period and branch are in the address (`useScope`), and links between these pages take them along.
- The figures are counted in the background. `Freshness` says how old they are, and says so when they were never counted.
- `components/charts` holds the charts: plain SVG and CSS grid, no library (DISC-050). Time runs from left to right in Arabic too (`TIME_AXIS`, UXD-01). `dir` and a logical inset never go on the same element: the inset would count from the other side.
- A chart goes into a `Figure`, which wants the same figures as a table. Two series is the most that a line chart takes; text never has the color of a series.
- Targets and alert limits: `components/settings/analytics.tsx`, hidden until the server serves `analytics`.
- `e2e/analytics-api.ts` is the stand-in.

## Audit log

`components/audit` shows owners, branch managers and accountants their part of the log. Nothing on the page changes an entry. Reading is itself written to the log (RBAC §6), so the page asks only when somebody filters, asks for more, or refreshes. An action without a text in the messages shows by its code: add one to `audit.actions` with every new action. The owner also reads there when platform staff opened the nursery (`/break-glass-grants`), and those entries carry a badge.

## Exports

`components/exports` is the owner's page of files (`/analytics/exports`, `/audit-log/exports`). RBAC gives exports to the owner alone (DISC-049). A file is made by the worker, so the page asks again while one is pending. Only the person who asked can download it, through a link that `GET /media/{id}` makes at that moment. The log is exported from its own page, with the filters on it.

## Import from Excel

`components/imports` is the owner's page `/console/import` (KF-S8-PLAT-001). The file stays in the memory of the page. It is sent once to be looked at, and after the owner agrees it is sent again until `remaining` is 0, because one call writes for a few seconds. Choosing the same file later goes on from there. The names of the columns are in the texts (`imports.columns`), and `test/imports.test.ts` compares them with the ones the API reads. The templates in `public/templates` are made by `tooling/import-template`.

## Platform console

The sign-in of platform staff and owners has a second step, `components/auth/second-factor.tsx`: a code of their authenticator app, which the first sign-in or the invitation sets up. `signIn` and `acceptInvitation` answer with a `Challenge` then.

`components/platform` is for platform staff. It shows counts, never the data of a nursery, except on `/platform/break-glass/{id}`:

- The page of a nursery shows the steps of setting it up, worked out by the API from counts, and checks an import file without storing it.
- The page of a grant exists for one grant, and every request on it names that grant (`breakGlass` in `useApi().request`, sent as `X-Break-Glass`). It only reads.
- What it read is dropped from memory when the grant ends or the page is left (`gcTime: 0`). The server refuses after that as well.
- The countdown goes by `server_time`, not by the clock of the device.
- Suspending, deletion, flags and full exports each ask for a reason. A deletion also asks for the nursery's code. The key of a full export is shown apart from its link and is never kept.

## Branches, classrooms and staff

- `components/places` holds the owner's branches and the classrooms in them. A branch manager starts at the classrooms and has no page for a branch, only its details to edit. Queries share the keys of `usePlaces`, so `useRefreshPlaces` updates every list and field.
- A classroom's page and card read its roster. The roster holds health alerts, so it is never kept on the device.
- `components/staff` is the list of people, one account with its roles and sessions, and the invitation. The API says which roles a person may give (`GET /roles`), and `useManages` follows from that. Nobody gets a button that takes their own access away.
- Inviting an address again replaces its roles by the one in the invitation, so sending again is offered only for an account with one role.

## Subscription

`components/subscription` shows the owner the plan and its use. It has no prices and no payment: both wait for the founder (F1, F3). `PlanUsage` is the same on the platform console. A GB is 1024³ bytes, as the API counts it.

## Medicines

`components/children/medications.tsx` holds a guardian's signed permissions: a tab in the child's record, and the manager's approval queue. The teacher's list of the day is `components/teacher/care.tsx`. Neither is kept on the device, and a dose is recorded online only, because the server checks the permission at that moment (BR-06).

## Rules

- `lib/surfaces.ts` decides which role sees which page. Someone with two roles gets both. The navigation and the 404 check both read it, so add a section there and nowhere else.
- A page a role may not open gets the same 404 as a page that does not exist. Signed out, both lead to sign-in.
- Colors, sizes and spacing come from `@kf/tokens`. A class outside the token scale generates no CSS.

## Tests

`pnpm test` runs the route rules. `pnpm build && pnpm test:e2e` runs the browser suite with axe. `accessibility.spec.ts` finishes the four critical flows with a keyboard alone and puts every page of the navigation through axe. `KF_COLOR_SCHEME=dark` runs the whole suite in the dark theme (the two reference images are light, so `i18n.spec.ts` fails there). Results: `docs/09_Execution/18_Accessibility_Audit.md`. Set `KF_CHROMIUM_PATH` to use an already installed Chromium.
