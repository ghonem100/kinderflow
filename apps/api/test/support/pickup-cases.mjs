/**
 * BR-01: which pickup entries authorize a person. Sprint 3's gate runs the same cases
 * against its own check-out, so the two cannot drift apart.
 */
const APPROVED = { approved_at: new Date() };
const day = (offset) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

export const PICKUP_CASES = Object.freeze([
  { name: 'approved and active', columns: { ...APPROVED, is_active: true }, refusal: null },
  {
    name: 'on the last day',
    // Any time zone's today is at most a day ahead of UTC's.
    columns: { ...APPROVED, is_active: true, valid_until: day(1) },
    refusal: null,
  },
  { name: 'waiting for approval', columns: {}, refusal: 'PENDING_APPROVAL' },
  { name: 'switched off', columns: { ...APPROVED }, refusal: 'SWITCHED_OFF' },
  { name: 'removed', columns: { ...APPROVED, deleted_at: new Date() }, refusal: 'REMOVED' },
  {
    name: 'past the last day',
    columns: { ...APPROVED, is_active: true, valid_until: day(-2) },
    refusal: 'EXPIRED',
  },
  {
    name: 'of a child who left',
    columns: { ...APPROVED, is_active: true },
    child: { status: 'WITHDRAWN' },
    refusal: 'CHILD_NOT_IN_CARE',
  },
  {
    name: 'of another child',
    columns: { ...APPROVED, is_active: true },
    asked: 'sibling',
    refusal: 'OTHER_CHILD',
  },
]);
