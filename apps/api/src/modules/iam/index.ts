/** Public surface of IdentityAccess (SAD §3.2 rule 1). */
export { BranchLeadsModule, IamModule } from './iam.module.ts';
export { BranchLeads, type BranchLead, type OfficeRole } from './application/branch-leads.ts';
export { ClassroomTeachers, type Teacher } from './application/classroom-teachers.ts';
export { FirstAccounts, type FirstAccount } from './application/first-accounts.ts';
export { GrantScopeResolver } from './application/grant-scope.resolver.ts';
export { StaffReach } from './application/staff-reach.ts';
export { UserNames } from './application/user-names.ts';
export { InvitationService, type IssuedInvitation } from './application/invitation.service.ts';
export { OwnerAccounts, type OwnerAccount } from './application/owner-accounts.ts';
export { ParentAccounts } from './application/parent-accounts.ts';
export { RoleGrants } from './application/role-grants.ts';
export { SecondFactorService } from './application/second-factor.service.ts';
export { SessionPrincipalResolver } from './application/session-principal.resolver.ts';
export { SessionService, type RevocationReason } from './application/session.service.ts';
