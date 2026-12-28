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

/** The one rule the gate asks. Anything unclear is a no. */
export const mayCollect = (entry: PickupState): boolean =>
  entry.isActive && entry.approvedAt !== null && entry.deletedAt === null;
