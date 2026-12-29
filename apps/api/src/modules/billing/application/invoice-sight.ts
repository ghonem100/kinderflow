/**
 * Who sees which invoice, and how much of it (RBAC §3; FL-02, FL-03). Every read of
 * invoices comes through here.
 */
import type { Prisma } from '../../../generated/prisma/client.ts';
import type { Access } from '../../../shared-kernel/auth/access.ts';
import { seesAmounts } from './fee-assignments.service.ts';

/** `status` for the reception, `family` for a guardian. */
export type InvoiceSight = 'full' | 'family' | 'status';

const NOBODY = '00000000-0000-0000-0000-000000000000';

export const ISSUED = { status: { not: 'DRAFT' } } as const satisfies Prisma.InvoiceWhereInput;
export const OPEN = {
  ...ISSUED,
  balanceMinor: { gt: 0 },
} as const satisfies Prisma.InvoiceWhereInput;

/** The caller's own link to a child. */
export const ownLink = (access: Access) =>
  ({
    guardian: { userId: access.parentUserId ?? NOBODY, deletedAt: null },
  }) satisfies Prisma.ChildGuardianWhereInput;

/** With every amount. */
export function fullScope(access: Access): Prisma.InvoiceWhereInput {
  if (access.tenant) return {};
  const branchIds = access.branchIds.filter((branchId) => seesAmounts(access, branchId));
  return { branchId: { in: branchIds } };
}

/**
 * A guardian keeps the invoices of a child who left: there may be something to pay. So this
 * does not go through `ChildAccess`.
 */
export const invoiceScope = (access: Access): Prisma.InvoiceWhereInput =>
  access.tenant
    ? {}
    : {
        OR: [
          fullScope(access),
          { ...ISSUED, branchId: { in: [...access.branchIds] } },
          { ...ISSUED, child: { deletedAt: null, guardians: { some: ownLink(access) } } },
        ],
      };

export function sightOf(
  access: Access,
  row: { readonly branchId: string; readonly child: { readonly guardians: readonly unknown[] } },
): InvoiceSight {
  if (seesAmounts(access, row.branchId)) return 'full';
  return row.child.guardians.length > 0 ? 'family' : 'status';
}
