/**
 * Who may take what along (KF-S7-ANLY-005 AC2; RBAC §6; DISC-049). The matrix decides who may
 * export at all, which is the OWNER alone today; this decides what is in the file, for
 * whoever it will be.
 */
import type { ExportKind } from '@kf/contracts';

export type AnyExportKind = ExportKind | 'audit_log';

const PEOPLE: readonly ExportKind[] = ['daily_reports', 'attendance', 'children', 'kpis'];
const MONEY: readonly ExportKind[] = ['invoices', 'payments'];
const KINDS: Readonly<Record<string, readonly ExportKind[]>> = {
  OWNER: [...PEOPLE, ...MONEY],
  BRANCH_MANAGER: PEOPLE,
  ACCOUNTANT: MONEY,
};

export const kindsOf = (roles: Iterable<string>): ReadonlySet<ExportKind> =>
  new Set([...roles].flatMap((role) => KINDS[role] ?? []));

/** The daily figures hold money too, which is the owner's and the accountant's (Design §06). */
export const seesMoney = (roles: ReadonlySet<string>): boolean =>
  roles.has('OWNER') || roles.has('ACCOUNTANT');

export type ShownStatus = 'pending' | 'ready' | 'failed' | 'expired';
const DAY_MS = 86_400_000;

/** The media sweep takes the file away a day after it was asked for. */
export const goneAt = (createdAt: Date): Date => new Date(createdAt.getTime() + DAY_MS);

export const shownStatus = (
  { status, createdAt }: { readonly status: string; readonly createdAt: Date },
  now: Date,
): ShownStatus =>
  status === 'ready' && goneAt(createdAt) <= now ? 'expired' : (status as ShownStatus);
