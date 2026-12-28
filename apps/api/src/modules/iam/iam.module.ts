import { Module } from '@nestjs/common';

import { PasswordService } from './application/password.service.ts';
import { SessionPrincipalResolver } from './application/session-principal.resolver.ts';
import { SessionService } from './application/session.service.ts';
import { TokenService } from './application/token.service.ts';
import { AccountRepository } from './infrastructure/account.repository.ts';
import { RolePermissions } from './infrastructure/role-permissions.ts';
import { SessionRegistry } from './infrastructure/session-registry.ts';
import { AuthController } from './presentation/auth.controller.ts';

@Module({
  controllers: [AuthController],
  providers: [
    AccountRepository,
    PasswordService,
    RolePermissions,
    SessionPrincipalResolver,
    SessionRegistry,
    SessionService,
    TokenService,
  ],
  exports: [SessionPrincipalResolver, SessionService],
})
export class IamModule {}
