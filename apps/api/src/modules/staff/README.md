# `modules/staff` — Staff

**Domain Model:** Part 2 §2.8 Staff
**SAD:** §3.1 Module Map, row **Staff** — Staff profiles, branch/classroom assignment, activation state.

Holds the classroom roster so far: the classroom comes from Tenancy and its teachers
from the TEACHER grants in IdentityAccess. Staff profiles arrive in a later sprint.

Other modules reach this one only through `index.ts` or domain events — never
by deep import, and never by touching its tables.
