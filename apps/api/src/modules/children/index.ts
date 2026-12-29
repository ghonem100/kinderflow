/** Public surface of Children (SAD §3.2 rule 1). */
export { ChildContactsModule, ChildrenModule, ChildrenWorkerModule } from './children.module.ts';
export { ChildAccess, type ChildRow } from './application/child-access.ts';
export { ChildContactList } from './application/child-contacts.ts';
export { PickupNames } from './application/pickup-names.ts';
export { ClassroomChildren, type SeatedChild } from './application/classroom-children.ts';
export { PhotoConsent } from './application/photo-consent.ts';
export { mayShowChild, mayShowClassroom } from './domain/photo-consent.ts';
export { ageInMonths, IN_CARE, isInCare, SEATED } from './domain/rules.ts';
export { GateLists, type GateChild, type GatePickup } from './application/gate-lists.ts';
export { PickupAuthorization, type PickupDecision } from './application/pickup-authorization.ts';
export { rosterChildView } from './presentation/views.ts';
export { CareFacts } from './application/care-facts.ts';
export { ChildService, type AdmissionForm } from './application/child.service.ts';
export {
  FamilyRecords,
  type KnownChild,
  type KnownGuardian,
} from './application/family-records.ts';
