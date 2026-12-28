/** Public surface of IdentityAccess (SAD §3.2 rule 1). */
export { IamModule } from './iam.module.ts';
export { SessionPrincipalResolver } from './application/session-principal.resolver.ts';
export { SessionService, type RevocationReason } from './application/session.service.ts';
