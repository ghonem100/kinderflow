# Regression run (KF-S8-QA-001)

Every journey, in the build that a server would run. **Date: 2026-12-29.** Main at #108, and the screens of the import.

| Suite | What it runs against | Tests | Result | Time |
| --- | --- | --- | --- | --- |
| Browser, CI job `web-e2e` | Production build of the web app, answers of the API made in the tests | 396 | All passed, none skipped or repeated | 9 min |
| API over HTTP, CI job `auth` | API and worker, PostgreSQL, Redis, storage, mail | 344 | All passed, none skipped | 9.5 min |
| Isolation of nurseries, jobs `isolation` and `isolation-leak-verification` | PostgreSQL | | Green. The second proves that a removed policy is noticed | 4 and 6 min |
| Queues, audit log, billing mutations, images | Their services | | Green | 1 to 4 min |

Evidence: [CI run 52547254114](https://github.com/ghonem100/kinderflow/actions/runs/52547254114).

## The six journeys

| Journey | Arabic | English | Phone or tablet | Desktop | Tests |
| --- | --- | --- | --- | --- | --- |
| Admission | ✓ | ✓ | ✓ | ✓ | `admission.spec.ts` |
| Gate: in, out, refused | ✓ | ✓ new in this run | Tablet | n/a | `gate-flow`, `gate`, `sync-matrix` |
| Quick log, report, family's feed | ✓ | ✓ | ✓ | n/a | `daily-loop`, online and offline |
| Invoice cycle, payment, receipt | ✓ | ✓ | ✓ payment and family | ✓ | `billing-cycle`, `payments` |
| Messages in quiet hours | ✓ | ✓ | ✓ | ✓ | `messages.spec.ts` |
| Break-glass | ✓ | ✓ | ✓ | ✓ | `platform.spec.ts` |

For messages and break-glass, the whole flow runs in Arabic; in English their screens are opened and checked, not walked through. The admission on a phone is checked for its layout, in Arabic.

Offline: all nine required situations are in `sync-matrix.spec.ts`. Accessibility: axe on every page of every role, light and dark.

## Against the real API, in a browser

The answers in the browser suite are made up, so each sprint's screens were also run once against the real API and worker. This time it was the import, with the Arabic template filled by a spreadsheet library:

- Staff of the platform sign in with a second factor and see an empty nursery, 0 of 8 steps.
- A file with two mistakes: both are named with row and column, for the owner and for the platform's check. Nothing was saved.
- The corrected file with 200 children. The page was closed in the middle, after 118 of them. The same file went on with the other 82. **200 children, each of them once**, with their fee plan.

## Not covered

- **Staging.** There is none, so TLS, the proxy, a real email provider, push on real phones and data of production size are untested.
- **The browser suite against the real API in CI** (TD-14, B-07 in the [backlog](../07_Roadmap/launch-gates.md)). A difference between the two is caught by the types from the contract and by the runs by hand, not by CI.
- **Other browsers.** Only Chromium. Safari on an iPhone needs a look by a person before the pilot, because many parents will use it.

## Flaky tests

None in this run. The longest wait in the suites is for the figures of the dashboard, up to five minutes in the runs by hand.
