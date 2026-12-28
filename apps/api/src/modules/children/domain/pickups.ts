/** Who may collect a child (BR-01; KF-S2-CHILD-005). */

export const PICKUP_STATUS = ['pending_approval', 'active', 'inactive'] as const;
export type PickupStatus = (typeof PICKUP_STATUS)[number];

export interface PickupState {
  readonly isActive: boolean;
  readonly approvedAt: Date | null;
  readonly deletedAt: Date | null;
}

export function pickupStatus({ isActive, approvedAt }: PickupState): PickupStatus {
  if (approvedAt === null) return 'pending_approval';
  return isActive ? 'active' : 'inactive';
}

/** Why a person may not collect a child. For the record, never for the person. */
export type PickupRefusal =
  | 'NO_PERSON'
  | 'NOT_ON_LIST'
  | 'OTHER_CHILD'
  | 'CHILD_NOT_IN_CARE'
  | 'REMOVED'
  | 'PENDING_APPROVAL'
  | 'SWITCHED_OFF'
  | 'EXPIRED';

export interface PickupQuestion {
  readonly child: { readonly id: string; readonly inCare: boolean };
  /** Who was named: undefined is nobody, null is somebody the nursery does not know. */
  readonly entry:
    | (PickupState & { readonly childId: string; readonly validUntil: Date | null })
    | null
    | undefined;
  /** The calendar day at the branch. */
  readonly today: Date;
}

/** BR-01, the one rule the gate asks: why not, or null for a yes. */
export function refusalOf({ child, entry, today }: PickupQuestion): PickupRefusal | null {
  if (entry === undefined) return 'NO_PERSON';
  if (entry === null) return 'NOT_ON_LIST';
  if (entry.childId !== child.id) return 'OTHER_CHILD';
  if (!child.inCare) return 'CHILD_NOT_IN_CARE';
  if (entry.deletedAt !== null) return 'REMOVED';
  if (entry.approvedAt === null) return 'PENDING_APPROVAL';
  if (!entry.isActive) return 'SWITCHED_OFF';
  // The last day counts.
  if (entry.validUntil !== null && entry.validUntil < today) return 'EXPIRED';
  return null;
}
