/** Which entries of the nursery's log a role may read (RBAC §6). */

/** Tables about money (Domain Part 3, rows 33 to 41). Their entries are the accountant's. */
export const FINANCIAL_ENTITIES: readonly string[] = [
  'fee_plans',
  'fee_components',
  'discount_rules',
  'fee_assignments',
  'invoices',
  'invoice_lines',
  'payments',
  'payment_allocations',
  'credit_notes',
];

export interface AuditSubset {
  /** Every entry of the nursery. */
  readonly all: boolean;
  /** The entries about money. */
  readonly financial: boolean;
  /** The entries of these branches that are not about money. */
  readonly branchIds: readonly string[];
}

/** Someone with two roles sees what either shows. A role that is not named sees nothing. */
export const subsetOf = (roles: readonly string[], branchIds: readonly string[]): AuditSubset => ({
  // Platform staff get here only under a grant, which gives them the trail of the nursery.
  all: roles.includes('OWNER') || roles.includes('SUPER_ADMIN'),
  financial: roles.includes('ACCOUNTANT'),
  branchIds: roles.includes('BRANCH_MANAGER') ? branchIds : [],
});
