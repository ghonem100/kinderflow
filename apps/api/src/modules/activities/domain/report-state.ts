/**
 * The way of a daily report (BR-13; KF-S4-RPT-001): drafted, reviewed, approved,
 * published. The trigger `daily_report_guard` holds the same rule.
 */
import type { ReportStatus } from '@kf/contracts';

import { AppError } from '../../../shared-kernel/errors/app-error.ts';

export const NEXT: Readonly<Record<ReportStatus, readonly ReportStatus[]>> = {
  EMPTY: ['DRAFTING'],
  DRAFTING: ['PENDING_REVIEW'],
  // Back when it is rejected.
  PENDING_REVIEW: ['APPROVED', 'DRAFTING'],
  APPROVED: ['PUBLISHED'],
  PUBLISHED: [],
};

export const isApproved = (status: ReportStatus): boolean =>
  status === 'APPROVED' || status === 'PUBLISHED';

/** FL-07. */
export function requireNotApproved(status: ReportStatus): void {
  if (isApproved(status)) throw new AppError('REPORT_ALREADY_APPROVED');
}

export function requireStep(from: ReportStatus, to: ReportStatus): void {
  if (!NEXT[from].includes(to)) throw new AppError('STATE_TRANSITION_INVALID');
}
