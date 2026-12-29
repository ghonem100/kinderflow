/** Public surface of Tenancy (SAD §3.2 rule 1). */
export { TenancyModule } from './tenancy.module.ts';
export { ClassroomService } from './application/classroom.service.ts';
export { FeatureFlags } from './application/feature-flags.service.ts';
export { FLAGS, flagOf, type FlagDefinition } from './domain/flags.ts';
export { Places, type Place } from './application/places.ts';
export { PlanService, type ActivePlan } from './application/plan.service.ts';
export { StorageQuota } from './application/storage-quota.ts';
export {
  TenantRegistry,
  type NewTenant,
  type Tenant,
} from './application/tenant-registry.service.ts';
export type { LimitKey, PlanLimits } from './domain/plan-limits.ts';
export { PlaceFacts } from './application/place-facts.ts';
