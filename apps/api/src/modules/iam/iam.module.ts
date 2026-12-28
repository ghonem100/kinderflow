import { Module } from '@nestjs/common';

import { ClassroomTeachers } from './application/classroom-teachers.ts';
import { GrantScopeResolver } from './application/grant-scope.resolver.ts';
import { LoginService } from './application/login.service.ts';
import { MeService } from './application/me.service.ts';
import { PasswordResetService } from './application/password-reset.service.ts';
import { PasswordService } from './application/password.service.ts';
import { SessionPrincipalResolver } from './application/session-principal.resolver.ts';
import { SessionService } from './application/session.service.ts';
import { TokenService } from './application/token.service.ts';
import { AccountRepository } from './infrastructure/account.repository.ts';
import { LoginAttempts } from './infrastructure/login-attempts.ts';
import { RolePermissions } from './infrastructure/role-permissions.ts';
import { SessionRegistry } from './infrastructure/session-registry.ts';
import { AuthController } from './presentation/auth.controller.ts';

@Module({
  controllers: [AuthController],
  providers: [
    AccountRepository,
    ClassroomTeachers,
    GrantScopeResolver,
    LoginAttempts,
    LoginService,
    MeService,
    PasswordResetService,
    PasswordService,
    RolePermissions,
    SessionPrincipalResolver,
    SessionRegistry,
    SessionService,
    TokenService,
  ],
  exports: [ClassroomTeachers, GrantScopeResolver, SessionPrincipalResolver, SessionService],
})
export class IamModule {}
