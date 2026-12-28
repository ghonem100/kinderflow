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

## Rules

- `lib/surfaces.ts` decides which role sees which page. The navigation and the 404 check both read it, so add a section there and nowhere else.
- A page a role may not open gets the same 404 as a page that does not exist.
- Colors, sizes and spacing come from `@kf/tokens`. A class outside the token scale generates no CSS.

## Tests

`pnpm test` runs the route rules. `pnpm build && pnpm test:e2e` runs the browser suite with axe. Set `KF_CHROMIUM_PATH` to use an already installed Chromium.
