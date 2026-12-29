import {
  Global,
  Module,
  type DynamicModule,
  type ModuleMetadata,
  type Provider,
  type Type,
} from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';

import { RateLimiter } from '../http/rate-limiter.ts';
import { TenantTraffic } from '../http/tenant-traffic.ts';
import { BreakGlass } from './break-glass.ts';
import { CallerAccess } from './caller-access.ts';
import { DenialRecorder, GUARD_PIPELINE } from './guards.ts';
import { CrossTenantTripwire } from './tripwire.ts';
import {
  NoPrincipalResolver,
  NoScopeResolver,
  PrincipalResolver,
  ScopeResolver,
} from './principal.ts';

export interface AuthModuleOptions {
  /** Defaults to `NoPrincipalResolver` (nobody authenticated). */
  readonly principalResolver?: Type<PrincipalResolver>;
  readonly scopeResolver?: Type<ScopeResolver>;
  /** When given, these modules export both resolvers. */
  readonly imports?: ModuleMetadata['imports'];
}

/**
 * Registers the guard pipeline globally. Nest runs `APP_GUARD` providers in
 * registration order, which is why the providers are spread from the single
 * ordered `GUARD_PIPELINE` list rather than listed by hand.
 */
@Global()
@Module({})
export class AuthModule {
  static forRoot(options: AuthModuleOptions = {}): DynamicModule {
    const guards: Provider[] = GUARD_PIPELINE.map((guard) => ({
      provide: APP_GUARD,
      useClass: guard,
    }));
    const { imports, principalResolver, scopeResolver } = options;
    // An imported module already provides its resolver, with what that needs.
    const provide = <T>(
      token: typeof PrincipalResolver | typeof ScopeResolver,
      type: Type<T>,
    ): Provider =>
      imports
        ? ({ provide: token, useExisting: type } as Provider)
        : ({ provide: token, useClass: type } as Provider);
    return {
      module: AuthModule,
      imports: imports ?? [],
      providers: [
        RateLimiter,
        TenantTraffic,
        BreakGlass,
        CallerAccess,
        CrossTenantTripwire,
        DenialRecorder,
        principalResolver
          ? provide(PrincipalResolver, principalResolver)
          : { provide: PrincipalResolver, useClass: NoPrincipalResolver },
        scopeResolver
          ? provide(ScopeResolver, scopeResolver)
          : { provide: ScopeResolver, useClass: NoScopeResolver },
        ...guards,
      ],
      exports: [TenantTraffic, CallerAccess, PrincipalResolver, ScopeResolver, CrossTenantTripwire],
    };
  }
}
