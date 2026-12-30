# `modules/children` — ChildrenFamilies

**Domain Model:** Part 2 §2.3. **SAD:** §3.1, row ChildrenFamilies.

Children, their guardians, medical records, consents and the people who may collect them.

| You want to                                | Use                                                                    |
| ------------------------------------------ | ---------------------------------------------------------------------- |
| read or change anything about a child      | `ChildAccess.find`, `hold` or `lock` first: it decides the scope       |
| list children                              | `ChildAccess.scope(access)` in the Prisma filter                       |
| answer by role                             | `domain/views.ts` picks the form, `presentation/views.ts` builds       |
| know who sits in a classroom, from outside | `ClassroomChildren.of(tenantId, classroomId)`                          |
| react to a change, from outside            | `DomainEvents.on('ChildEnrolled', …)` in the worker                    |
| know whether a person may collect a child  | `PickupAuthorization.decide(childId, pickupId)`, inside a unit of work |
| store a national id or a medical note      | `FieldCipher`, never a plain column                                    |

- A child out of reach is a 404. Inside the tenant it is recorded as SEC-PERM-002, across
  tenants as SEC-PERM-003.
- Parents hold `guardian:update` for themself only. Where the same code would let them do
  more, the use case asks for a staff role (`requireStaff`).
- A pickup entry from a parent, new or changed, authorizes nobody until a manager approves
  it (BR-01). The list is never cached.
- Who may see a photo of a child is decided in `domain/photo-consent.ts` (BR-19).
- The wording of the consents has had no legal review. It is versioned in
  `domain/consent-notice.ts`.
- A child who is checked in is not withdrawn: record the check-out first (`in-building.ts`).
- Nothing deletes a child. Withdrawal sets `retention_until`; the purge is Sprint 7 work.
