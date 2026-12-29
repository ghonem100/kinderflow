/**
 * The daily figures of one branch (KF-S7-ANLY-002; BRD §8.1). The columns of
 * `kpi_daily_snapshots`, without the ones that say when.
 */
import type { KpiDailySnapshot } from '../../../generated/prisma/client.ts';

export type Figures = Omit<
  KpiDailySnapshot,
  'id' | 'tenantId' | 'branchId' | 'date' | 'computedAt' | 'createdAt' | 'updatedAt'
>;

/** The figures that are not the same. */
export const differences = (stored: Figures, right: Figures): (keyof Figures)[] =>
  (Object.keys(right) as (keyof Figures)[]).filter((name) => stored[name] !== right[name]);
