import { Module } from '@nestjs/common';

import { TenancyModule } from '../tenancy/index.ts';
import { BranchLeads } from './application/branch-leads.ts';
import { ClassroomTeachers } from './application/classroom-teachers.ts';
import { FailedSignIns } from './application/failed-sign-ins.ts';
import { FirstAccounts } from './application/first-accounts.ts';
import { GrantScopeResolver } from './application/grant-scope.resolver.ts';
import { InvitationService } from './application/invitation.service.ts';
import { LoginService } from './application/login.service.ts';
import { MeService } from './application/me.service.ts';
import { OwnerAccounts } from './application/owner-accounts.ts';
import { ParentAccounts } from './application/parent-accounts.ts';
import { PasswordResetService } from './application/password-reset.service.ts';
import { PasswordService } from './application/password.service.ts';
import { RoleGrants } from './application/role-grants.ts';
import { SecondFactorService } from './application/second-factor.service.ts';
import { SessionPrincipalResolver } from './application/session-principal.resolver.ts';
import { SessionService } from './application/session.service.ts';
import { TokenService } from './application/token.service.ts';
import { StaffReach } from './application/staff-reach.ts';
import { UserNames } from './application/user-names.ts';
import { UserService } from './application/user.service.ts';
import { AccountRepository } from './infrastructure/account.repository.ts';
import { LoginAttempts } from './infrastructure/login-attempts.ts';
import { RolePermissions } from './infrastructure/role-permissions.ts';
import { SessionRegistry } from './infrastructure/session-registry.ts';
import { UserRepository } from './infrastructure/user.repository.ts';
import { AuthController } from './presentation/auth.controller.ts';
import { RolesController } from './presentation/roles.controller.ts';
import { UsersController } from './presentation/users.controller.ts';

@Module({
  imports: [TenancyModule],
  controllers: [AuthController, UsersController, RolesController],
  providers: [
    AccountRepository,
    ClassroomTeachers,
    FailedSignIns,
    FirstAccounts,
    GrantScopeResolver,
    InvitationService,
    LoginAttempts,
    LoginService,
    MeService,
    OwnerAccounts,
    ParentAccounts,
    PasswordResetService,
    PasswordService,
    RoleGrants,
    RolePermissions,
    SecondFactorService,
    SessionPrincipalResolver,
    SessionRegistry,
    SessionService,
    StaffReach,
    TokenService,
    UserNames,
    UserRepository,
    UserService,
  ],
  exports: [
    ClassroomTeachers,
    FirstAccounts,
    InvitationService,
    OwnerAccounts,
    ParentAccounts,
    RoleGrants,
    GrantScopeResolver,
    SecondFactorService,
    SessionPrincipalResolver,
    SessionService,
    StaffReach,
    UserNames,
  ],
})
export class IamModule {}

/** For the notices of other modules, in the worker. Needs nothing but the database. */
@Module({
  providers: [BranchLeads, ClassroomTeachers],
  exports: [BranchLeads, ClassroomTeachers],
})
export class BranchLeadsModule {}
