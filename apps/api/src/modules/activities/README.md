# `modules/activities` — Activities

**Domain Model:** Part 2 §2.5 Daily Activities (Activities, Meals, Nap, Medication)
**SAD:** §3.1 Module Map, row **Activities** — Meals, naps, diapering, mood, photo linkage, daily report lifecycle (draft → approved → published).

Empty by design (`KF-S0-API-001` requirement 7): the folder exists so the
boundary linter has a real tree before the first endpoint lands.

When the module gets code, it follows SAD §3.2 and Blueprint §3:

```
activities/
  domain/          entities and rules — never imports NestJS
  application/     use cases and ports
  infrastructure/  Prisma repositories and adapters
  presentation/    controllers and DTOs (every route carries @ApiContract)
  index.ts         the module's public surface: application services + event contracts only
```

Other modules reach this one only through `index.ts` or domain events — never
by deep import, and never by touching its tables.
