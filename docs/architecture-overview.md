# Architecture overview

KinderFlow is a multi-tenant SaaS for nurseries: one NestJS codebase, one PostgreSQL database shared by every tenant, and one Next.js app. This page is the orientation; each section links to the document that decides.

## The system

```mermaid
flowchart LR
    U[Owners, managers, teachers,<br/>parents, gate tablet] --> WEB[Next.js PWA<br/>apps/web]
    WEB --> API[NestJS API<br/>apps/api main.ts]
    API --> PG[(PostgreSQL 16<br/>shared schema + RLS)]
    API --> RD[(Redis<br/>sessions, cache, queues)]
    API --> S3[(S3-compatible storage)]
    RD --> WRK[BullMQ worker<br/>apps/api worker.ts]
    WRK --> PG
    WRK --> S3
    WRK --> EXT[LLM provider,<br/>email / SMS / WhatsApp]
```

The API and the worker are the same build with two entry points. Staging and production run it all in containers on a Coolify host. Full C4 diagrams: [SAD §2](./03_System_Architecture/Architecture_KinderFlow.md).

What runs today is Sprint 0: the API skeleton, the worker with a demo queue, and the reference tables. The state of each task is in [`09_Execution`](./09_Execution).

## Four ideas that shape the code

**1. A tenant can never see another tenant's data.** The tenant comes from the verified token, never from a request body. `withTenant()` opens a transaction and sets `app.tenant_id`; the Prisma extension adds the tenant filter; PostgreSQL RLS refuses whatever slips past both. Repositories therefore contain no tenant code at all. Rules: [ADR-010 §5](./Decisions/ADR-010_RLS_Integration_Pattern.md).

**2. The contract comes first.** [`packages/contracts`](../packages/contracts) holds the OpenAPI spec, permission codes, error codes and enums. Every route declares its contract with `@ApiContract`; the app refuses to boot if one does not, and `openapi:check` fails if the code and the spec disagree. Source: [API Contract](./05_API_Design/API_Contract_KinderFlow.md).

**3. Modules talk through front doors.** Each folder in `apps/api/src/modules` is a bounded context. Others may import only its `index.ts` or react to its events. `domain/` never imports NestJS or Prisma. `pnpm lint:boundaries` enforces it. Source: [SAD §3](./03_System_Architecture/Architecture_KinderFlow.md).

**4. Some things are structurally impossible.** AI drafts have no path to parents without a human approval, money never touches floating point, offline events are never dropped silently, and audit rows cannot be updated or deleted. Source: [Master Backlog §6](./09_Execution/03_Master_Backlog.md).

## Module map

| Folder in `apps/api/src/modules` | Owns |
| --- | --- |
| `iam` | Login, sessions, users, roles, permissions |
| `tenancy` | Organizations, branches, classrooms, plans, feature flags |
| `children` | Child records, guardians, pickup list, medical, consents |
| `attendance` | Check-in and check-out, pickup authorization, offline sync |
| `activities` | Meals, naps, mood, daily report lifecycle |
| `billing` | Fee plans, invoices, payments, credits |
| `communication` | Messages, announcements, incidents, notifications |
| `staff` | Staff profiles and assignments |
| `ai` | Report drafting, prompts, quotas |
| `media` | Uploads, processing, consent-aware URLs |
| `platform` | Tenant lifecycle, break-glass access, platform health |

`apps/api/src/shared-kernel` holds what they all use: tenancy, auth guards, errors, config, logging, audit, queues. Adding to it needs an ADR.

## Where to look

| Question | Document |
| --- | --- |
| What are we building, and for whom? | [Product discovery](./00_Product_Discovery), [BRD](./01_Business_Analysis/BRD_KinderFlow.md) |
| Why this architecture? | [SAD](./03_System_Architecture/Architecture_KinderFlow.md), [ADRs](./Decisions) |
| Who may do what? | [RBAC](./03_System_Architecture/Security_RBAC_Permission_Architecture.md) |
| What does a table look like? | [Domain model and database design](./04_Database_Design/Domain_Model_and_Database_Design.md) |
| What does an endpoint look like? | [API Contract](./05_API_Design/API_Contract_KinderFlow.md) |
| What does a screen look like? | [Design System](./06_UI_UX/Design_System_KinderFlow.md) |
| What is next, and what does done mean? | [Backlog](./09_Execution/03_Master_Backlog.md), [Definition of Done](./09_Execution/15_Definition_of_Done.md) |
| Two documents disagree. Now what? | [Discrepancy register](./09_Execution/02_Discrepancy_Register.md) |

To set up and make a change, go to the [development guide](./development-guide.md).
