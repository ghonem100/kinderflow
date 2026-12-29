/** Whether a grant is open (KF-S7-PLAT-002). Nothing has to run for it to end. */
export type GrantStatus = 'active' | 'expired' | 'closed';

export const statusOf = (
  { closedAt, expiresAt }: { readonly closedAt: Date | null; readonly expiresAt: Date },
  now: Date,
): GrantStatus => {
  if (closedAt !== null) return 'closed';
  return expiresAt > now ? 'active' : 'expired';
};
