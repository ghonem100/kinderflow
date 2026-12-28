# @kf/web

One Next.js app with five surfaces: `/console`, `/teacher`, `/parent`, `/gate` and `/platform`. Each has its own route group, layout, `loading.tsx` and `error.tsx`.

```bash
pnpm --filter @kf/web^... build   # the packages it imports
pnpm --filter @kf/web dev         # http://localhost:3001
```

## Seeing a surface before sign-in exists

Real sign-in is `KF-S1-IAM-001`. Until then `pnpm dev` sets `KF_WEB_STUB_AUTH=1`, which enables a role switch:

```
http://localhost:3001/stub-login?role=TEACHER
```

Roles: `OWNER`, `BRANCH_MANAGER`, `ACCOUNTANT`, `RECEPTIONIST`, `TEACHER`, `PARENT`, `SUPER_ADMIN`. Without the flag nobody has a role and every surface answers 404. Never set it in a deployed environment.

## Calling the API

`useApi()` gives a typed client and TanStack Query holds the results. `app/(platform)/platform/health/readiness.tsx` is the example to copy.

- The browser calls `/api/v1` on this origin and `proxy.ts` forwards it to `KF_API_URL` (default `http://localhost:3000`).
- Build keys with `queryKey(surface, resource, params)`.
- A failed call throws `ApiError`. `ApiErrorCard` shows its message and support code.
- An operation marked `x-idempotency: required` throws before sending if there is no key.
- Teacher and parent results are kept on the device only when the query sets `meta: { offline: true }`. Never set it for medical or financial data.

## Working offline

Teacher, parent and gate pages open without a network. Teacher and gate also record events without one.

- `app/sw.ts` is the service worker. It stores the build's static files and the surface's pages, and never an API response. It is not registered under `pnpm dev`, so use `pnpm build` and `next start` to see it.
- `useWriteQueue().enqueue(endpoint, payload)` saves an event in IndexedDB and sends it when it can. An event leaves the queue only when the server answers for it.
- A failed batch is retried with the same `Idempotency-Key` and the same body, first after about a second and at most every five minutes.
- Syncing uses a mock until `KF-S3-SYNC-007`. `/stub-offline` adds test events to the teacher queue (development flag only).
- Before sign-in is real, sign-out must clear the page cache, and queued events must record who made them. A shared tablet needs both.

## Rules

- `lib/surfaces.ts` decides which role sees which page. The navigation and the 404 check both read it, so add a section there and nowhere else.
- A page a role may not open gets the same 404 as a page that does not exist.
- Colors, sizes and spacing come from `@kf/tokens`. A class outside the token scale generates no CSS.

## Tests

`pnpm test` runs the route rules. `pnpm build && pnpm test:e2e` runs the browser suite with axe. Set `KF_CHROMIUM_PATH` to use an already installed Chromium.
