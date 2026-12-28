/**
 * BR-01: which pickup entries authorize a person. Sprint 3's gate runs the same cases
 * against its own check-out, so the two cannot drift apart.
 */
const APPROVED = { approved_at: new Date() };

export const PICKUP_CASES = Object.freeze([
  { name: 'approved and active', columns: { ...APPROVED, is_active: true }, allowed: true },
  { name: 'waiting for approval', columns: {}, allowed: false },
  { name: 'switched off', columns: { ...APPROVED }, allowed: false },
  { name: 'removed', columns: { ...APPROVED, deleted_at: new Date() }, allowed: false },
  {
    name: 'of a child who left',
    columns: { ...APPROVED, is_active: true },
    child: { status: 'WITHDRAWN' },
    allowed: false,
  },
  {
    name: 'of another child',
    columns: { ...APPROVED, is_active: true },
    asked: 'sibling',
    allowed: false,
  },
]);
