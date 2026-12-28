/**
 * The permission check for a route whose code depends on the request, such as an upload:
 * a child's photo takes `child:update` and a document `document:create` (DISC-034). Such
 * a route is declared `authenticated` in the contract and must call this.
 */
import { Injectable } from '@nestjs/common';
import type { PermissionCode } from '@kf/contracts';
import type { Request } from 'express';

import { Access } from './access.ts';
import { DenialRecorder } from './guards.ts';
import { principalOf, ScopeResolver } from './principal.ts';

@Injectable()
export class CallerAccess {
  constructor(
    private readonly scopes: ScopeResolver,
    private readonly denials: DenialRecorder,
  ) {}

  /** What the caller reaches with this permission. 403 without it, like the guard. */
  async require(req: Request, permission: PermissionCode, operationId: string): Promise<Access> {
    const principal = principalOf(req);
    if (!principal.tenantId || !principal.permissions.has(permission))
      throw await this.denials.denied(req, { operationId }, 'PERMISSION_DENIED');
    return new Access(await this.scopes.scopes(principal, permission), principal.userId);
  }
}
