/** Public surface of Children (SAD §3.2 rule 1). */
export { ChildrenModule, ChildrenWorkerModule } from './children.module.ts';
export { ChildAccess, type ChildRow } from './application/child-access.ts';
export { ClassroomChildren, type SeatedChild } from './application/classroom-children.ts';
export { PickupAuthorization, type PickupDecision } from './application/pickup-authorization.ts';
export { rosterChildView } from './presentation/views.ts';
