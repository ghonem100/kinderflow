/**
 * KF-S0-RLS-003 requirement 1 — the two-tenant fixture.
 *
 * Fixed ids so a failure message is reproducible across runs. Each tenant has
 * one identity per role in ROLE_CODES (SUPER_ADMIN included: without a
 * break-glass grant it must be refused like everyone else, RBAC §3).
 *
 * Tenant rows are written per table by the harness from `coverage.mjs`; the
 * identities are carried for the endpoint probes. They are not persisted until
 * M-002 creates `users` — at which point `users` gets a TABLE_FIXTURES entry and
 * these ids become its rows.
 */
import { ROLE_CODES } from '../../prisma/seed-data/role-permission-matrix.mjs';

const identities = (tenantId, marker) =>
  Object.freeze(
    ROLE_CODES.map((role, i) =>
      Object.freeze({
        role,
        userId: `${marker}0000000-0000-7000-8000-${String(i + 1).padStart(12, '0')}`,
        tenantId,
      }),
    ),
  );

export const TENANT_A = Object.freeze({
  id: 'a0000000-0000-7000-8000-00000000000a',
  label: 'A',
  users: identities('a0000000-0000-7000-8000-00000000000a', 'a'),
});

export const TENANT_B = Object.freeze({
  id: 'b0000000-0000-7000-8000-00000000000b',
  label: 'B',
  users: identities('b0000000-0000-7000-8000-00000000000b', 'b'),
});
