/** Public surface of IdentityAccess (SAD §3.2 rule 1). */
export { IamModule } from './iam.module.ts';
export { ClassroomTeachers, type Teacher } from './application/classroom-teachers.ts';
export { GrantScopeResolver } from './application/grant-scope.resolver.ts';
export { SessionPrincipalResolver } from './application/session-principal.resolver.ts';
export { SessionService, type RevocationReason } from './application/session.service.ts';
