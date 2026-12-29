/** What a nursery wants of its figures, and when it is warned (KF-S7-ANLY-006). */
import type { AnalyticsSettingsInput } from '@kf/contracts';

export type AnalyticsChanges = AnalyticsSettingsInput;

/** What is left out stays. */
export const analyticsData = (changes: AnalyticsChanges = {}) => ({
  occupancyTargetBp: changes.occupancy_target_bp,
  collectionTargetBp: changes.collection_target_bp,
  engagementTargetBp: changes.engagement_target_bp,
  alertOccupancyDropBp: changes.occupancy_drop_bp,
  alertOverdueDays: changes.overdue_days,
  alertOverdueCount: changes.overdue_count,
  alertIncidentHours: changes.incident_hours,
  alertsOff: changes.alerts_off && [...changes.alerts_off],
});
